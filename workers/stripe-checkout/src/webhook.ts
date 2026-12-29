import { automaticTaxEnabled } from "./config";
import { nowIso } from "./crypto";
import { jsonResponse, logError, logWarn } from "./http";
import { webhookCryptoProvider } from "./stripe-client";
import type { OrderStore } from "./store/types";
import type {
  CheckoutSessionSnapshot,
  StripeCheckoutClient,
  StripeOrder,
  StripeWebhookEvent,
  WorkerBindings,
} from "./types";

const HANDLED_EVENTS = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
]);

export async function handleStripeWebhook(
  request: Request,
  env: WorkerBindings,
  store: OrderStore,
  stripe: StripeCheckoutClient,
): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const signature = request.headers.get("Stripe-Signature");
  const rawBody = await request.text();
  if (!signature) {
    return jsonResponse({ error: "Invalid signature" }, 400);
  }

  let event: StripeWebhookEvent;
  try {
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      signature,
      env.STRIPE_WEBHOOK_SECRET,
      undefined,
      webhookCryptoProvider(),
    );
  } catch {
    return jsonResponse({ error: "Invalid signature" }, 400);
  }

  if (await store.hasWebhookEvent(event.id)) {
    return jsonResponse({ received: true, duplicate: true });
  }

  try {
    if (HANDLED_EVENTS.has(event.type)) {
      await processCheckoutEvent(event, env, store, stripe);
    }
    await store.recordWebhookEvent({
      eventId: event.id,
      eventType: event.type,
      eventCreated: event.created,
      sessionId: event.data.object.id ?? null,
      processedAt: nowIso(),
    });
  } catch (error) {
    logError("stripe webhook handling failed", {
      eventId: event.id,
      eventType: event.type,
      error: error instanceof Error ? error.message : "unknown",
    });
    return jsonResponse({ error: "Webhook handling failed" }, 500);
  }

  return jsonResponse({ received: true });
}

async function processCheckoutEvent(
  event: StripeWebhookEvent,
  env: WorkerBindings,
  store: OrderStore,
  stripe: StripeCheckoutClient,
): Promise<void> {
  const sessionId = event.data.object.id;
  if (!sessionId) {
    return;
  }

  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    await fulfillPaidSession(event, env, store, stripe, sessionId);
    return;
  }

  const order = await locateOrder(store, event, sessionId);
  if (!order) {
    logWarn("stripe webhook order not found", { eventId: event.id, sessionId });
    return;
  }

  const status = event.type === "checkout.session.expired" ? "expired" : "async_failed";
  await store.markFailure({
    orderId: order.id,
    eventCreated: event.created,
    status,
    stripePaymentStatus: event.type === "checkout.session.async_payment_failed" ? "unpaid" : null,
    updatedAt: nowIso(),
  });
}

async function fulfillPaidSession(
  event: StripeWebhookEvent,
  env: WorkerBindings,
  store: OrderStore,
  stripe: StripeCheckoutClient,
  sessionId: string,
): Promise<void> {
  const fresh = await stripe.checkout.sessions.retrieve(sessionId);
  const order = await locateOrder(store, event, sessionId, fresh);
  if (!order) {
    logWarn("stripe webhook order not found", { eventId: event.id, sessionId });
    return;
  }

  if (fresh.payment_status !== "paid") {
    return;
  }

  const paymentIntentId = paymentIntentIdOf(fresh.payment_intent);
  const currencyMatches =
    (fresh.currency ?? "").toLowerCase() === order.currency.toLowerCase();
  const discount = fresh.total_details?.amount_discount ?? 0;
  const amountMatches = automaticTaxEnabled(env)
    ? fresh.amount_subtotal === order.expectedAmount
    : discount > 0
      ? fresh.amount_subtotal === order.expectedAmount &&
        fresh.amount_total === (fresh.amount_subtotal ?? 0) - discount
      : fresh.amount_total === order.expectedAmount;

  if (!currencyMatches || !amountMatches) {
    logWarn("stripe checkout amount or currency mismatch", {
      orderId: order.id,
      sessionId: fresh.id,
      expectedAmount: order.expectedAmount,
      amountTotal: fresh.amount_total,
      amountSubtotal: fresh.amount_subtotal,
    });
    await store.markAmountMismatch({
      orderId: order.id,
      eventCreated: event.created,
      stripeSessionId: fresh.id,
      stripePaymentIntentId: paymentIntentId,
      stripePaymentStatus: fresh.payment_status,
      updatedAt: nowIso(),
    });
    return;
  }

  await store.markPaid({
    orderId: order.id,
    eventCreated: event.created,
    stripeSessionId: fresh.id,
    stripePaymentIntentId: paymentIntentId,
    stripePaymentStatus: fresh.payment_status,
    updatedAt: nowIso(),
  });
}

async function locateOrder(
  store: OrderStore,
  event: StripeWebhookEvent,
  sessionId: string,
  fresh?: CheckoutSessionSnapshot,
): Promise<StripeOrder | null> {
  const object = event.data.object;
  const orderId =
    fresh?.client_reference_id ||
    fresh?.metadata?.order_id ||
    object.client_reference_id ||
    object.metadata?.order_id ||
    null;
  if (orderId) {
    const byId = await store.getById(orderId);
    if (byId) {
      return byId;
    }
  }
  return store.getByStripeSessionId(sessionId);
}

function paymentIntentIdOf(value: CheckoutSessionSnapshot["payment_intent"]): string | null {
  if (!value) {
    return null;
  }
  return typeof value === "string" ? value : value.id;
}
