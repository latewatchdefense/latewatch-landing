-- STRIPE-01 D1 schema for latewatch-stripe-orders.
-- Apply only after owner approval to provision the D1 database.

CREATE TABLE IF NOT EXISTS stripe_orders (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL UNIQUE,
  app_id TEXT NOT NULL,
  plan TEXT NOT NULL,
  status TEXT NOT NULL,
  customer_email TEXT,
  license_token TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stripe_orders_session_id ON stripe_orders (session_id);
CREATE INDEX IF NOT EXISTS idx_stripe_orders_app_id ON stripe_orders (app_id);
