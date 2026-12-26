-- Durable Stripe Hosted Checkout orders and webhook idempotency.
-- Apply with:
--   npx wrangler d1 migrations apply latewatch-stripe-orders --local
--   npx wrangler d1 migrations apply latewatch-stripe-orders --remote

CREATE TABLE IF NOT EXISTS stripe_orders (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT UNIQUE NOT NULL,
  lookup_token_hash TEXT UNIQUE NOT NULL,
  price_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  expected_amount INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN (
      'pending',
      'checkout_created',
      'paid',
      'async_failed',
      'expired',
      'amount_mismatch'
    )
  ),
  stripe_session_id TEXT UNIQUE,
  stripe_payment_intent_id TEXT,
  stripe_payment_status TEXT,
  last_stripe_event_created INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  fulfilled_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_stripe_orders_session_id
  ON stripe_orders (stripe_session_id);

CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  event_created INTEGER NOT NULL,
  session_id TEXT,
  processed_at TEXT NOT NULL
);
