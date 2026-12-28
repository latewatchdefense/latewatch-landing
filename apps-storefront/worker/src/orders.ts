import type { CheckoutPlan } from './stripe';

export const ORDER_STATUSES = ['active', 'past_due', 'canceled', 'refunded', 'revoked'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export interface StripeOrderRow {
  id: string;
  checkout_session_id: string;
  stripe_event_id: string | null;
  payment_intent_id: string | null;
  subscription_id: string | null;
  customer_id: string | null;
  customer_email_hash: string | null;
  app_id: string;
  plan: string;
  price_id: string | null;
  amount_total: number | null;
  currency: string | null;
  livemode: number;
  status: string;
  license_key: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

const ORDER_COLUMNS = `id, checkout_session_id, stripe_event_id, payment_intent_id, subscription_id,
  customer_id, customer_email_hash, app_id, plan, price_id, amount_total, currency, livemode,
  status, license_key, expires_at, created_at, updated_at`;

export function isOrderStatus(value: string): value is OrderStatus {
  return (ORDER_STATUSES as readonly string[]).includes(value);
}

export async function hasWebhookEvent(db: D1Database, eventId: string): Promise<boolean> {
  const row = await db
    .prepare('SELECT event_id FROM stripe_webhook_events WHERE event_id = ?')
    .bind(eventId)
    .first<{ event_id: string }>();
  return Boolean(row?.event_id);
}

export async function recordWebhookEvent(
  db: D1Database,
  eventId: string,
  eventType: string,
  processedAt: string,
): Promise<void> {
  await db
    .prepare(
      'INSERT OR IGNORE INTO stripe_webhook_events (event_id, event_type, processed_at) VALUES (?, ?, ?)',
    )
    .bind(eventId, eventType, processedAt)
    .run();
}

export async function getOrderByCheckoutSessionId(
  db: D1Database,
  checkoutSessionId: string,
): Promise<StripeOrderRow | null> {
  return (
    (await db
      .prepare(`SELECT ${ORDER_COLUMNS} FROM stripe_orders WHERE checkout_session_id = ?`)
      .bind(checkoutSessionId)
      .first<StripeOrderRow>()) ?? null
  );
}

export async function getOrderByLicenseKey(
  db: D1Database,
  licenseKey: string,
): Promise<StripeOrderRow | null> {
  return (
    (await db
      .prepare(`SELECT ${ORDER_COLUMNS} FROM stripe_orders WHERE license_key = ?`)
      .bind(licenseKey)
      .first<StripeOrderRow>()) ?? null
  );
}

export async function getOrderBySubscriptionId(
  db: D1Database,
  subscriptionId: string,
): Promise<StripeOrderRow | null> {
  return (
    (await db
      .prepare(`SELECT ${ORDER_COLUMNS} FROM stripe_orders WHERE subscription_id = ?`)
      .bind(subscriptionId)
      .first<StripeOrderRow>()) ?? null
  );
}

export async function getOrderByPaymentIntentId(
  db: D1Database,
  paymentIntentId: string,
): Promise<StripeOrderRow | null> {
  return (
    (await db
      .prepare(`SELECT ${ORDER_COLUMNS} FROM stripe_orders WHERE payment_intent_id = ?`)
      .bind(paymentIntentId)
      .first<StripeOrderRow>()) ?? null
  );
}

export async function getOrderByCustomerId(
  db: D1Database,
  customerId: string,
): Promise<StripeOrderRow | null> {
  return (
    (await db
      .prepare(
        `SELECT ${ORDER_COLUMNS} FROM stripe_orders WHERE customer_id = ? ORDER BY updated_at DESC`,
      )
      .bind(customerId)
      .first<StripeOrderRow>()) ?? null
  );
}

export async function insertOrder(db: D1Database, row: StripeOrderRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO stripe_orders (
        id, checkout_session_id, stripe_event_id, payment_intent_id, subscription_id,
        customer_id, customer_email_hash, app_id, plan, price_id, amount_total, currency,
        livemode, status, license_key, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      row.id,
      row.checkout_session_id,
      row.stripe_event_id,
      row.payment_intent_id,
      row.subscription_id,
      row.customer_id,
      row.customer_email_hash,
      row.app_id,
      row.plan,
      row.price_id,
      row.amount_total,
      row.currency,
      row.livemode,
      row.status,
      row.license_key,
      row.expires_at,
      row.created_at,
      row.updated_at,
    )
    .run();
}

export async function updateOrder(
  db: D1Database,
  id: string,
  patch: Partial<
    Pick<
      StripeOrderRow,
      | 'stripe_event_id'
      | 'payment_intent_id'
      | 'subscription_id'
      | 'customer_id'
      | 'customer_email_hash'
      | 'price_id'
      | 'amount_total'
      | 'currency'
      | 'livemode'
      | 'status'
      | 'license_key'
      | 'expires_at'
      | 'updated_at'
    >
  >,
): Promise<void> {
  const current = await db
    .prepare(`SELECT ${ORDER_COLUMNS} FROM stripe_orders WHERE id = ?`)
    .bind(id)
    .first<StripeOrderRow>();
  if (!current) return;

  const next: StripeOrderRow = {
    ...current,
    ...patch,
    updated_at: patch.updated_at ?? current.updated_at,
  };

  await db
    .prepare(
      `UPDATE stripe_orders SET
        stripe_event_id = ?, payment_intent_id = ?, subscription_id = ?, customer_id = ?,
        customer_email_hash = ?, price_id = ?, amount_total = ?, currency = ?, livemode = ?,
        status = ?, license_key = ?, expires_at = ?, updated_at = ?
      WHERE id = ?`,
    )
    .bind(
      next.stripe_event_id,
      next.payment_intent_id,
      next.subscription_id,
      next.customer_id,
      next.customer_email_hash,
      next.price_id,
      next.amount_total,
      next.currency,
      next.livemode,
      next.status,
      next.license_key,
      next.expires_at,
      next.updated_at,
      id,
    )
    .run();
}

export function isCheckoutPlanValue(value: string): value is CheckoutPlan {
  return value === 'monthly' || value === 'yearly' || value === 'lifetime';
}
