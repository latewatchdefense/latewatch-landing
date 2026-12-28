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

type SqlValue = string | number | null;

export type MemoryDatabase = {
  exec(sql: string): void;
  prepare(sql: string): {
    bind(...values: SqlValue[]): {
      first<T>(): T | null;
      run(): { changes: number };
    };
    first<T>(...values: SqlValue[]): T | null;
    run(...values: SqlValue[]): { changes: number };
  };
};

export class MemoryOrderStore implements OrderStore {
  constructor(private readonly db: MemoryDatabase) {}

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
      this.db
        .prepare(SQL.insertPending)
        .run(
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
        );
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
    const result = this.db.prepare(SQL.replaceLookupTokenHash).run(lookupTokenHash, updatedAt, orderId);
    return result.changes > 0;
  }

  async markCheckoutCreated(update: CheckoutCreatedUpdate): Promise<CasResult> {
    const result = this.db
      .prepare(SQL.markCheckoutCreated)
      .run(update.stripeSessionId, update.updatedAt, update.orderId);
    return {
      applied: result.changes > 0,
      order: await this.getById(update.orderId),
    };
  }

  async markPaid(update: PaidTransition): Promise<CasResult> {
    const result = this.db.prepare(SQL.markPaid).run(
      update.stripeSessionId,
      update.stripePaymentIntentId,
      update.stripePaymentStatus,
      update.eventCreated,
      update.updatedAt,
      update.updatedAt,
      update.orderId,
      update.eventCreated,
    );
    return {
      applied: result.changes > 0,
      order: await this.getById(update.orderId),
    };
  }

  async markFailure(update: FailureTransition): Promise<CasResult> {
    const result = this.db.prepare(SQL.markFailure).run(
      update.status,
      update.stripePaymentStatus,
      update.eventCreated,
      update.updatedAt,
      update.orderId,
      update.eventCreated,
    );
    return {
      applied: result.changes > 0,
      order: await this.getById(update.orderId),
    };
  }

  async markAmountMismatch(update: AmountMismatchTransition): Promise<CasResult> {
    const result = this.db.prepare(SQL.markAmountMismatch).run(
      update.stripeSessionId,
      update.stripePaymentIntentId,
      update.stripePaymentStatus,
      update.eventCreated,
      update.updatedAt,
      update.orderId,
      update.eventCreated,
    );
    return {
      applied: result.changes > 0,
      order: await this.getById(update.orderId),
    };
  }

  async hasWebhookEvent(eventId: string): Promise<boolean> {
    const row = this.db.prepare(SQL.hasWebhookEvent).first<{ event_id: string }>(eventId);
    return Boolean(row);
  }

  async recordWebhookEvent(event: WebhookEventRecord): Promise<boolean> {
    const result = this.db
      .prepare(SQL.recordWebhookEvent)
      .run(event.eventId, event.eventType, event.eventCreated, event.sessionId, event.processedAt);
    return result.changes > 0;
  }

  private async first(sql: string, value: string): Promise<StripeOrder | null> {
    const row = this.db.prepare(sql).first<OrderRow>(value);
    return row ? mapOrderRow(row) : null;
  }
}
