import type { OrderStatus, StripeOrder } from "../types";

export type NewPendingOrder = {
  id: string;
  idempotencyKey: string;
  lookupTokenHash: string;
  priceId: string;
  productId: string;
  quantity: number;
  expectedAmount: number;
  currency: string;
  createdAt: string;
};

export type CheckoutCreatedUpdate = {
  orderId: string;
  stripeSessionId: string;
  updatedAt: string;
};

export type PaidTransition = {
  orderId: string;
  eventCreated: number;
  stripeSessionId: string;
  stripePaymentIntentId: string | null;
  stripePaymentStatus: string;
  updatedAt: string;
};

export type FailureTransition = {
  orderId: string;
  eventCreated: number;
  status: Extract<OrderStatus, "async_failed" | "expired">;
  stripePaymentStatus: string | null;
  updatedAt: string;
};

export type AmountMismatchTransition = {
  orderId: string;
  eventCreated: number;
  stripeSessionId: string;
  stripePaymentIntentId: string | null;
  stripePaymentStatus: string | null;
  updatedAt: string;
};

export type WebhookEventRecord = {
  eventId: string;
  eventType: string;
  eventCreated: number;
  sessionId: string | null;
  processedAt: string;
};

export type CasResult = {
  applied: boolean;
  order: StripeOrder | null;
};

export interface OrderStore {
  getById(id: string): Promise<StripeOrder | null>;
  getByIdempotencyKey(key: string): Promise<StripeOrder | null>;
  getByLookupTokenHash(hash: string): Promise<StripeOrder | null>;
  getByStripeSessionId(sessionId: string): Promise<StripeOrder | null>;
  insertPending(order: NewPendingOrder): Promise<{ order: StripeOrder; created: boolean }>;
  replaceLookupTokenHash(orderId: string, lookupTokenHash: string, updatedAt: string): Promise<boolean>;
  markCheckoutCreated(update: CheckoutCreatedUpdate): Promise<CasResult>;
  markPaid(update: PaidTransition): Promise<CasResult>;
  markFailure(update: FailureTransition): Promise<CasResult>;
  markAmountMismatch(update: AmountMismatchTransition): Promise<CasResult>;
  hasWebhookEvent(eventId: string): Promise<boolean>;
  recordWebhookEvent(event: WebhookEventRecord): Promise<boolean>;
}

export const ORDER_COLUMNS = `
  id,
  idempotency_key,
  lookup_token_hash,
  price_id,
  product_id,
  quantity,
  expected_amount,
  currency,
  status,
  stripe_session_id,
  stripe_payment_intent_id,
  stripe_payment_status,
  last_stripe_event_created,
  created_at,
  updated_at,
  fulfilled_at
`;

export type OrderRow = {
  id: string;
  idempotency_key: string;
  lookup_token_hash: string;
  price_id: string;
  product_id: string;
  quantity: number;
  expected_amount: number;
  currency: string;
  status: OrderStatus;
  stripe_session_id: string | null;
  stripe_payment_intent_id: string | null;
  stripe_payment_status: string | null;
  last_stripe_event_created: number;
  created_at: string;
  updated_at: string;
  fulfilled_at: string | null;
};

export function mapOrderRow(row: OrderRow): StripeOrder {
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    lookupTokenHash: row.lookup_token_hash,
    priceId: row.price_id,
    productId: row.product_id,
    quantity: row.quantity,
    expectedAmount: row.expected_amount,
    currency: row.currency,
    status: row.status,
    stripeSessionId: row.stripe_session_id,
    stripePaymentIntentId: row.stripe_payment_intent_id,
    stripePaymentStatus: row.stripe_payment_status,
    lastStripeEventCreated: row.last_stripe_event_created,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    fulfilledAt: row.fulfilled_at,
  };
}
