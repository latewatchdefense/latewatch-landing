-- D1 migration for latewatch-apps-storefront (binding: DB).
-- Apply only after owner approval to provision the D1 database.
--   npx wrangler d1 migrations apply latewatch-apps-storefront-orders --local
--   npx wrangler d1 migrations apply latewatch-apps-storefront-orders --remote

CREATE TABLE IF NOT EXISTS stripe_orders (
  id TEXT PRIMARY KEY,
  checkout_session_id TEXT NOT NULL UNIQUE,
  stripe_event_id TEXT,
  payment_intent_id TEXT,
  subscription_id TEXT,
  customer_id TEXT,
  customer_email_hash TEXT,
  app_id TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('monthly', 'yearly', 'lifetime')),
  price_id TEXT,
  amount_total INTEGER,
  currency TEXT,
  livemode INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (
    status IN ('active', 'past_due', 'canceled', 'refunded', 'revoked')
  ),
  license_key TEXT UNIQUE,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stripe_orders_checkout_session_id
  ON stripe_orders (checkout_session_id);
CREATE INDEX IF NOT EXISTS idx_stripe_orders_license_key
  ON stripe_orders (license_key);
CREATE INDEX IF NOT EXISTS idx_stripe_orders_subscription_id
  ON stripe_orders (subscription_id);
CREATE INDEX IF NOT EXISTS idx_stripe_orders_payment_intent_id
  ON stripe_orders (payment_intent_id);
CREATE INDEX IF NOT EXISTS idx_stripe_orders_customer_id
  ON stripe_orders (customer_id);
CREATE INDEX IF NOT EXISTS idx_stripe_orders_app_id
  ON stripe_orders (app_id);

CREATE TABLE IF NOT EXISTS stripe_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TEXT NOT NULL
);
