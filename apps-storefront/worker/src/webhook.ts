import type { StorefrontEnv } from './env';
import { jsonResponse } from './headers';
import {
  generateLicenseKey,
  hashCustomerEmail,
  nowIso,
  verifyStripeSignature,
} from './crypto';
import {
  getOrderByCheckoutSessionId,
  getOrderByPaymentIntentId,
  getOrderBySubscriptionId,
  hasWebhookEvent,
  insertOrder,
  isCheckoutPlanValue,
  recordWebhookEvent,
  updateOrder,
  type OrderStatus,
  type StripeOrderRow,
} from './orders';
import { isKnownAppId } from './releases';
import { stripeMode, type CheckoutPlan } from './stripe';

class OrderNotReadyError extends Error {
  constructor(eventType: string) {
    super(`stripe webhook order not ready for ${eventType}`);
    this.name = 'OrderNotReadyError';
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

interface StripeEvent {
  id?: string;
  type?: string;
  livemode?: boolean;
  data?: { object?: Record<string, unknown> };
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function nestedId(value: unknown): string | null {
  if (typeof value === 'string' && value.trim() !== '') return value;
  const record = asRecord(value);
  return record ? asString(record.id) : null;
}

function metadataOf(object: Record<string, unknown>): Record<string, string> {
  const metadata = asRecord(object.metadata);
  if (!metadata) return {};
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(metadata)) {
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

function unixToIso(value: unknown): string | null {
  const seconds = asNumber(value);
  if (seconds === null) return null;
  return new Date(seconds * 1000).toISOString();
}

function fallbackExpiry(plan: CheckoutPlan, fromIso: string): string | null {
  if (plan === 'lifetime') return null;
  const start = Date.parse(fromIso);
  const days = plan === 'yearly' ? 365 : 30;
  return new Date(start + days * DAY_MS).toISOString();
}

function periodEndFromObject(object: Record<string, unknown>): string | null {
  const direct = unixToIso(object.current_period_end);
  if (direct) return direct;

  const items = asRecord(object.items);
  const data = items && Array.isArray(items.data) ? items.data : null;
  if (data && data.length > 0) {
    const first = asRecord(data[0]);
    const itemEnd = first ? unixToIso(first.current_period_end) : null;
    if (itemEnd) return itemEnd;
  }

  const lines = asRecord(object.lines);
  const lineData = lines && Array.isArray(lines.data) ? lines.data : null;
  if (lineData && lineData.length > 0) {
    const first = asRecord(lineData[0]);
    const period = first ? asRecord(first.period) : null;
    const lineEnd = period ? unixToIso(period.end) : null;
    if (lineEnd) return lineEnd;
  }

  return unixToIso(object.period_end);
}

function resolveAppAndPlan(object: Record<string, unknown>): { appId: string; plan: CheckoutPlan } | null {
  const metadata = metadataOf(object);
  const appId =
    metadata.app_id ||
    metadata.appId ||
    asString(object.client_reference_id) ||
    '';
  const planRaw = metadata.plan || '';
  if (!isKnownAppId(appId) || !isCheckoutPlanValue(planRaw)) {
    return null;
  }
  return { appId, plan: planRaw };
}

function customerEmailFrom(object: Record<string, unknown>): string | null {
  const details = asRecord(object.customer_details);
  return (
    asString(details?.email) ||
    asString(object.customer_email) ||
    asString(object.receipt_email) ||
    null
  );
}

function paymentIntentFrom(object: Record<string, unknown>): string | null {
  return nestedId(object.payment_intent) || nestedId(object.payment_intent_id);
}

function checkoutSessionIdFrom(object: Record<string, unknown>): string | null {
  const metadata = metadataOf(object);
  const candidates = [
    asString(object.checkout_session),
    metadata.checkout_session_id ?? null,
    asString(object.id)?.startsWith('cs_') ? asString(object.id) : null,
  ];
  return candidates.find((value): value is string => Boolean(value)) ?? null;
}

function subscriptionIdFrom(object: Record<string, unknown>): string | null {
  const nested = nestedId(object.subscription);
  if (nested) return nested;

  const parent = asRecord(object.parent);
  const subscriptionDetails = parent ? asRecord(parent.subscription_details) : null;
  const basilSubscription = subscriptionDetails ? nestedId(subscriptionDetails.subscription) : null;
  if (basilSubscription) return basilSubscription;

  if (asString(object.object) === 'subscription') return asString(object.id);
  const id = asString(object.id);
  return id?.startsWith('sub_') ? id : null;
}

async function locateOrder(
  db: D1Database,
  object: Record<string, unknown>,
): Promise<StripeOrderRow | null> {
  const sessionId = checkoutSessionIdFrom(object);
  if (sessionId) {
    const bySession = await getOrderByCheckoutSessionId(db, sessionId);
    if (bySession) return bySession;
  }

  const subscriptionId = subscriptionIdFrom(object);
  if (subscriptionId) {
    const bySub = await getOrderBySubscriptionId(db, subscriptionId);
    if (bySub) return bySub;
  }

  const paymentIntentId = paymentIntentFrom(object);
  if (paymentIntentId) {
    const byPi = await getOrderByPaymentIntentId(db, paymentIntentId);
    if (byPi) return byPi;
  }

  return null;
}

async function activateCheckoutSession(
  db: D1Database,
  event: StripeEvent,
  object: Record<string, unknown>,
): Promise<void> {
  const sessionId = asString(object.id);
  if (!sessionId) return;

  const paymentStatus = asString(object.payment_status);
  if (paymentStatus !== 'paid' && paymentStatus !== 'no_payment_required') {
    return;
  }

  const resolved = resolveAppAndPlan(object);
  if (!resolved) {
    console.error(
      JSON.stringify({
        message: 'stripe webhook missing app_id or plan metadata',
        eventId: event.id ?? null,
        eventType: event.type ?? null,
      }),
    );
    return;
  }

  const now = nowIso();
  const existing = await getOrderByCheckoutSessionId(db, sessionId);
  const emailHash = await hashCustomerEmail(customerEmailFrom(object));
  const expiresAt =
    resolved.plan === 'lifetime'
      ? null
      : periodEndFromObject(object) ?? fallbackExpiry(resolved.plan, now);
  const livemode = asBoolean(object.livemode) || asBoolean(event.livemode) ? 1 : 0;
  const metadata = metadataOf(object);

  if (existing) {
    await updateOrder(db, existing.id, {
      stripe_event_id: event.id ?? existing.stripe_event_id,
      payment_intent_id: paymentIntentFrom(object) ?? existing.payment_intent_id,
      subscription_id: nestedId(object.subscription) ?? existing.subscription_id,
      customer_id: nestedId(object.customer) ?? existing.customer_id,
      customer_email_hash: emailHash ?? existing.customer_email_hash,
      price_id: metadata.price_id ?? existing.price_id,
      amount_total: asNumber(object.amount_total) ?? existing.amount_total,
      currency: asString(object.currency) ?? existing.currency,
      livemode,
      status: existing.status === 'refunded' || existing.status === 'revoked' ? existing.status : 'active',
      license_key: existing.license_key ?? generateLicenseKey(resolved.appId),
      expires_at: resolved.plan === 'lifetime' ? null : expiresAt ?? existing.expires_at,
      updated_at: now,
    });
    return;
  }

  const licenseKey = generateLicenseKey(resolved.appId);
  await insertOrder(db, {
    id: sessionId,
    checkout_session_id: sessionId,
    stripe_event_id: event.id ?? null,
    payment_intent_id: paymentIntentFrom(object),
    subscription_id: nestedId(object.subscription),
    customer_id: nestedId(object.customer),
    customer_email_hash: emailHash,
    app_id: resolved.appId,
    plan: resolved.plan,
    price_id: metadata.price_id ?? null,
    amount_total: asNumber(object.amount_total),
    currency: asString(object.currency),
    livemode,
    status: 'active',
    license_key: licenseKey,
    expires_at: expiresAt,
    created_at: now,
    updated_at: now,
  });
}

async function refreshSubscriptionOrder(
  db: D1Database,
  event: StripeEvent,
  object: Record<string, unknown>,
  nextStatus: OrderStatus | null,
): Promise<void> {
  const order = await locateOrder(db, object);
  if (!order) {
    throw new OrderNotReadyError(event.type ?? 'subscription');
  }
  if (order.plan === 'lifetime') return;
  if (order.status === 'refunded' || order.status === 'revoked') return;

  const stripeStatus = asString(object.status);
  let status: OrderStatus = nextStatus ?? (order.status as OrderStatus);
  if (!nextStatus && stripeStatus) {
    if (stripeStatus === 'active' || stripeStatus === 'trialing') status = 'active';
    else if (stripeStatus === 'past_due' || stripeStatus === 'unpaid') status = 'past_due';
    else if (stripeStatus === 'canceled' || stripeStatus === 'incomplete_expired') status = 'canceled';
  }

  const expiresAt = periodEndFromObject(object) ?? order.expires_at;
  await updateOrder(db, order.id, {
    stripe_event_id: event.id ?? order.stripe_event_id,
    subscription_id: subscriptionIdFrom(object) ?? order.subscription_id,
    customer_id: nestedId(object.customer) ?? order.customer_id,
    status,
    expires_at: expiresAt,
    updated_at: nowIso(),
  });
}

async function transitionOrderStatus(
  db: D1Database,
  event: StripeEvent,
  object: Record<string, unknown>,
  status: OrderStatus,
): Promise<void> {
  const order = await locateOrder(db, object);
  if (!order) {
    throw new OrderNotReadyError(event.type ?? 'order_transition');
  }
  await updateOrder(db, order.id, {
    stripe_event_id: event.id ?? order.stripe_event_id,
    payment_intent_id: paymentIntentFrom(object) ?? order.payment_intent_id,
    status,
    updated_at: nowIso(),
  });
}

async function processEvent(db: D1Database, event: StripeEvent): Promise<void> {
  const object = asRecord(event.data?.object) ?? {};
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      await activateCheckoutSession(db, event, object);
      return;
    case 'invoice.paid':
      await refreshSubscriptionOrder(db, event, object, 'active');
      return;
    case 'customer.subscription.updated':
      await refreshSubscriptionOrder(db, event, object, null);
      return;
    case 'customer.subscription.deleted':
      await transitionOrderStatus(db, event, object, 'canceled');
      return;
    case 'charge.refunded':
      await transitionOrderStatus(db, event, object, 'refunded');
      return;
    case 'charge.dispute.created':
      await transitionOrderStatus(db, event, object, 'revoked');
      return;
    default:
      return;
  }
}

export async function handleStripeWebhook(request: Request, env: StorefrontEnv): Promise<Response> {
  const secret = env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return jsonResponse(
      { error: 'Stripe webhook is not provisioned yet', code: 'webhook_unconfigured' },
      503,
    );
  }
  if (!env.DB) {
    return jsonResponse(
      { error: 'License storage is not provisioned yet', code: 'd1_unbound' },
      503,
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get('Stripe-Signature');
  const verified = await verifyStripeSignature({
    payload: rawBody,
    header: signature,
    secret,
  });
  if (!verified) {
    return jsonResponse({ error: 'Invalid signature', code: 'invalid_signature' }, 400);
  }

  let event: StripeEvent;
  try {
    event = JSON.parse(rawBody) as StripeEvent;
  } catch {
    return jsonResponse({ error: 'Invalid webhook payload', code: 'invalid_payload' }, 400);
  }

  if (!event.id || !event.type) {
    return jsonResponse({ error: 'Invalid webhook payload', code: 'invalid_payload' }, 400);
  }

  const expectedLive = stripeMode(env) === 'live';
  if (Boolean(event.livemode) !== expectedLive) {
    return jsonResponse(
      { error: 'Stripe event livemode does not match STRIPE_MODE', code: 'livemode_mismatch' },
      400,
    );
  }

  if (await hasWebhookEvent(env.DB, event.id)) {
    return jsonResponse({ received: true });
  }

  try {
    await processEvent(env.DB, event);
    await recordWebhookEvent(env.DB, event.id, event.type, nowIso());
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'stripe webhook handling failed',
        eventId: event.id,
        eventType: event.type,
        error: error instanceof Error ? error.message : 'unknown',
      }),
    );
    return jsonResponse({ error: 'Webhook handling failed', code: 'webhook_error' }, 500);
  }

  return jsonResponse({ received: true });
}
