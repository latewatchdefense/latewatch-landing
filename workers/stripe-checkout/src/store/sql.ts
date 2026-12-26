import { ORDER_COLUMNS } from "./types";

export const SQL = {
  getById: `SELECT ${ORDER_COLUMNS} FROM stripe_orders WHERE id = ?`,
  getByIdempotencyKey: `SELECT ${ORDER_COLUMNS} FROM stripe_orders WHERE idempotency_key = ?`,
  getByLookupTokenHash: `SELECT ${ORDER_COLUMNS} FROM stripe_orders WHERE lookup_token_hash = ?`,
  getByStripeSessionId: `SELECT ${ORDER_COLUMNS} FROM stripe_orders WHERE stripe_session_id = ?`,
  insertPending: `
    INSERT INTO stripe_orders (
      id, idempotency_key, lookup_token_hash, price_id, product_id, quantity,
      expected_amount, currency, status, last_stripe_event_created, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?)
  `,
  replaceLookupTokenHash: `
    UPDATE stripe_orders
    SET lookup_token_hash = ?, updated_at = ?
    WHERE id = ? AND status IN ('pending', 'checkout_created')
  `,
  markCheckoutCreated: `
    UPDATE stripe_orders
    SET status = 'checkout_created',
        stripe_session_id = ?,
        updated_at = ?
    WHERE id = ? AND status = 'pending'
  `,
  markPaid: `
    UPDATE stripe_orders
    SET status = 'paid',
        stripe_session_id = COALESCE(stripe_session_id, ?),
        stripe_payment_intent_id = ?,
        stripe_payment_status = ?,
        last_stripe_event_created = ?,
        updated_at = ?,
        fulfilled_at = ?
    WHERE id = ?
      AND status IN ('pending', 'checkout_created', 'async_failed', 'expired')
      AND last_stripe_event_created <= ?
  `,
  markFailure: `
    UPDATE stripe_orders
    SET status = ?,
        stripe_payment_status = COALESCE(?, stripe_payment_status),
        last_stripe_event_created = ?,
        updated_at = ?
    WHERE id = ?
      AND status IN ('pending', 'checkout_created')
      AND last_stripe_event_created <= ?
  `,
  markAmountMismatch: `
    UPDATE stripe_orders
    SET status = 'amount_mismatch',
        stripe_session_id = COALESCE(stripe_session_id, ?),
        stripe_payment_intent_id = ?,
        stripe_payment_status = ?,
        last_stripe_event_created = ?,
        updated_at = ?
    WHERE id = ?
      AND status IN ('pending', 'checkout_created', 'async_failed', 'expired')
      AND last_stripe_event_created <= ?
  `,
  hasWebhookEvent: `SELECT event_id FROM stripe_webhook_events WHERE event_id = ?`,
  recordWebhookEvent: `
    INSERT OR IGNORE INTO stripe_webhook_events (
      event_id, event_type, event_created, session_id, processed_at
    ) VALUES (?, ?, ?, ?, ?)
  `,
} as const;
