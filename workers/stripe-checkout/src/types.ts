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
  total_details?: {
    amount_discount?: number | null;
    amount_shipping?: number | null;
    amount_tax?: number | null;
  } | null;
  client_reference_id: string | null;
  metadata: Record<string, string> | null;
  payment_intent: string | { id: string } | null;
  created?: number | null;
  customer?: string | { id: string } | null;
  customer_email?: string | null;
  customer_details?: { email?: string | null } | null;
  invoice?:
    | string
    | {
        hosted_invoice_url?: string | null;
        invoice_pdf?: string | null;
      }
    | null;
  mode?: string | null;
};

export type StripeCheckoutClient = {
  checkout: {
    sessions: {
      create: (
        params: Record<string, unknown>,
        options?: { idempotencyKey?: string },
      ) => Promise<CheckoutSessionSnapshot>;
      retrieve: (
        id: string,
        params?: { expand?: string[] },
      ) => Promise<CheckoutSessionSnapshot>;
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
  billingPortal?: {
    sessions: {
      create: (params: { customer: string; return_url: string }) => Promise<{ url: string | null }>;
    };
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
  STRIPE_INVOICE_CREATION_ENABLED?: string;
  STUDY_PACK_DIRECT_CHECKOUT_ENABLED?: string;
  DOWNLOAD_SIGNING_SECRET?: string;
  STUDY_PACK?: {
    get(key: string): Promise<{
      body: ReadableStream | ArrayBuffer | Uint8Array | string;
      size?: number;
    } | null>;
  };
};

export type StripePortalClient = StripeCheckoutClient & {
  billingPortal: {
    sessions: {
      create: (params: { customer: string; return_url: string }) => Promise<{ url: string | null }>;
    };
  };
};

export function asWorkerBindings(env: Env): WorkerBindings {
  return env;
}
