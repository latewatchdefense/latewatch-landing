import { SQL } from "./sql";
import {
  mapOrderRow,
  type AmountMismatchTransition,
  type CasResult,
  type CheckoutCreatedUpdate,
  type FailureTransition,
  type NewPendingOrder,
  type OrderRow,
  type OrderStore,
  type PaidTransition,
  type WebhookEventRecord,
} from "./types";
import type { StripeOrder } from "../types";

export class D1OrderStore implements OrderStore {
  constructor(private readonly db: D1Database) {}

  async getById(id: string): Promise<StripeOrder | null> {
    return this.first(SQL.getById, id);
  }

  async getByIdempotencyKey(key: string): Promise<StripeOrder | null> {
    return this.first(SQL.getByIdempotencyKey, key);
  }

  async getByLookupTokenHash(hash: string): Promise<StripeOrder | null> {
    return this.first(SQL.getByLookupTokenHash, hash);
  }

  async getByStripeSessionId(sessionId: string): Promise<StripeOrder | null> {
    return this.first(SQL.getByStripeSessionId, sessionId);
  }

  async insertPending(order: NewPendingOrder): Promise<{ order: StripeOrder; created: boolean }> {
    try {
      await this.db
        .prepare(SQL.insertPending)
        .bind(
          order.id,
          order.idempotencyKey,
          order.lookupTokenHash,
          order.priceId,
          order.productId,
          order.quantity,
          order.expectedAmount,
          order.currency,
          order.createdAt,
          order.createdAt,
        )
        .run();
      const created = await this.getById(order.id);
      if (!created) {
        throw new Error("Failed to persist pending order");
      }
      return { order: created, created: true };
    } catch (error) {
      const existing = await this.getByIdempotencyKey(order.idempotencyKey);
      if (existing) {
        return { order: existing, created: false };
      }
      throw error;
    }
  }

  async replaceLookupTokenHash(
    orderId: string,
    lookupTokenHash: string,
    updatedAt: string,
  ): Promise<boolean> {
    const result = await this.db
      .prepare(SQL.replaceLookupTokenHash)
      .bind(lookupTokenHash, updatedAt, orderId)
      .run();
    return (result.meta.changes ?? 0) > 0;
  }

  async markCheckoutCreated(update: CheckoutCreatedUpdate): Promise<CasResult> {
    const result = await this.db
      .prepare(SQL.markCheckoutCreated)
      .bind(update.stripeSessionId, update.updatedAt, update.orderId)
      .run();
    return {
      applied: (result.meta.changes ?? 0) > 0,
      order: await this.getById(update.orderId),
    };
  }

  async markPaid(update: PaidTransition): Promise<CasResult> {
    const result = await this.db
      .prepare(SQL.markPaid)
      .bind(
        update.stripeSessionId,
        update.stripePaymentIntentId,
        update.stripePaymentStatus,
        update.eventCreated,
        update.updatedAt,
        update.updatedAt,
        update.orderId,
        update.eventCreated,
      )
      .run();
    return {
      applied: (result.meta.changes ?? 0) > 0,
      order: await this.getById(update.orderId),
    };
  }

  async markFailure(update: FailureTransition): Promise<CasResult> {
    const result = await this.db
      .prepare(SQL.markFailure)
      .bind(
        update.status,
        update.stripePaymentStatus,
        update.eventCreated,
        update.updatedAt,
        update.orderId,
        update.eventCreated,
      )
      .run();
    return {
      applied: (result.meta.changes ?? 0) > 0,
      order: await this.getById(update.orderId),
    };
  }

  async markAmountMismatch(update: AmountMismatchTransition): Promise<CasResult> {
    const result = await this.db
      .prepare(SQL.markAmountMismatch)
      .bind(
        update.stripeSessionId,
        update.stripePaymentIntentId,
        update.stripePaymentStatus,
        update.eventCreated,
        update.updatedAt,
        update.orderId,
        update.eventCreated,
      )
      .run();
    return {
      applied: (result.meta.changes ?? 0) > 0,
      order: await this.getById(update.orderId),
    };
  }

  async hasWebhookEvent(eventId: string): Promise<boolean> {
    const row = await this.db.prepare(SQL.hasWebhookEvent).bind(eventId).first<{ event_id: string }>();
    return Boolean(row);
  }

  async recordWebhookEvent(event: WebhookEventRecord): Promise<boolean> {
    const result = await this.db
      .prepare(SQL.recordWebhookEvent)
      .bind(event.eventId, event.eventType, event.eventCreated, event.sessionId, event.processedAt)
      .run();
    return (result.meta.changes ?? 0) > 0;
  }

  private async first(sql: string, value: string): Promise<StripeOrder | null> {
    const row = await this.db.prepare(sql).bind(value).first<OrderRow>();
    return row ? mapOrderRow(row) : null;
  }
}
