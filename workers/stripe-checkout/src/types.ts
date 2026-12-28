export const ORDER_STATUSES = [
  "pending",
  "checkout_created",
  "paid",
  "async_failed",
  "expired",
  "amount_mismatch",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type StripeOrder = {
  id: string;
  idempotencyKey: string;
  lookupTokenHash: string;
  priceId: string;
  productId: string;
  quantity: number;
  expectedAmount: number;
  currency: string;
  status: OrderStatus;
  stripeSessionId: string | null;
  stripePaymentIntentId: string | null;
  stripePaymentStatus: string | null;
  lastStripeEventCreated: number;
  createdAt: string;
  updatedAt: string;
  fulfilledAt: string | null;
};

export type AllowlistedPrice = {
  priceId: string;
  productId: string;
  name: string;
  unitAmount: number;
  currency: string;
};

export type PriceAllowlist = Record<string, Omit<AllowlistedPrice, "priceId">>;

export type CheckoutSessionSnapshot = {
  id: string;
  url: string | null;
  success_url?: string | null;
  status: string | null;
  payment_status: string | null;
  currency: string | null;
  amount_total: number | null;
  amount_subtotal: number | null;
  client_reference_id: string | null;
  metadata: Record<string, string> | null;
  payment_intent: string | { id: string } | null;
};

export type StripeCheckoutClient = {
  checkout: {
    sessions: {
      create: (
        params: Record<string, unknown>,
        options?: { idempotencyKey?: string },
      ) => Promise<CheckoutSessionSnapshot>;
      retrieve: (id: string) => Promise<CheckoutSessionSnapshot>;
      list: (params?: {
        limit?: number;
        starting_after?: string;
      }) => Promise<{ data: CheckoutSessionSnapshot[]; has_more: boolean }>;
    };
  };
  webhooks: {
    constructEventAsync: (
      payload: string,
      header: string,
      secret: string,
      tolerance?: number,
      cryptoProvider?: unknown,
    ) => Promise<StripeWebhookEvent>;
  };
};

export type StripeWebhookEvent = {
  id: string;
  type: string;
  created: number;
  data: {
    object: {
      id?: string;
      object?: string;
      client_reference_id?: string | null;
      metadata?: Record<string, string> | null;
    };
  };
};

export type WorkerBindings = {
  DB: D1Database;
  STRIPE_SECRET_KEY: string;
  STRIPE_WEBHOOK_SECRET: string;
  STRIPE_MODE?: string;
  STRIPE_ALLOWED_PRICES_JSON?: string;
  STRIPE_AUTOMATIC_TAX_ENABLED?: string;
  SITE_ORIGIN?: string;
};

export function asWorkerBindings(env: Env): WorkerBindings {
  return env;
}
