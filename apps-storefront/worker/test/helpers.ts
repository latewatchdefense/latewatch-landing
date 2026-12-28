import type { StorefrontEnv } from '../src/env';
import type { StripeOrderRow } from '../src/orders';
import { signStripePayload } from '../src/crypto';
import worker from '../src/index';

export const ORIGIN = 'https://apps.latewatchdefense.com';
export const TEST_WEBHOOK_SECRET = 'whsec_test_storefront_webhook';
export const TEST_LICENSE_SECRET = 'license_signing_test_secret';
export const INTEL_APP_ID = 'com.latewatchdefense.intel';
export const TEST_LICENSE_KEY = 'LWD-INTEL-0123456789ABCDEF0123456789ABCDEF';

export interface StoredObject {
  body: Uint8Array;
  contentType?: string;
}

export function createMemoryR2(initial: Record<string, StoredObject | string> = {}): R2Bucket {
  const store = new Map<string, StoredObject>();
  for (const [key, value] of Object.entries(initial)) {
    if (typeof value === 'string') {
      store.set(key, { body: new TextEncoder().encode(value), contentType: 'application/json' });
    } else {
      store.set(key, value);
    }
  }

  const bucket = {
    async get(key: string) {
      const found = store.get(key);
      if (!found) return null;
      const bytes = found.body;
      return {
        key,
        size: bytes.byteLength,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        async json() {
          return JSON.parse(new TextDecoder().decode(bytes));
        },
        async text() {
          return new TextDecoder().decode(bytes);
        },
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      };
    },
  };

  return bucket as unknown as R2Bucket;
}

export interface MemoryD1State {
  orders: StripeOrderRow[];
  events: Array<{ event_id: string; event_type: string; processed_at: string }>;
}

export function sampleOrder(overrides: Partial<StripeOrderRow> = {}): StripeOrderRow {
  return {
    id: 'cs_test_paid',
    checkout_session_id: 'cs_test_paid',
    stripe_event_id: 'evt_test_paid',
    payment_intent_id: 'pi_test_paid',
    subscription_id: 'sub_test_paid',
    customer_id: 'cus_test_paid',
    customer_email_hash: null,
    app_id: INTEL_APP_ID,
    plan: 'lifetime',
    price_id: 'price_intel_lifetime_test',
    amount_total: 4999,
    currency: 'usd',
    livemode: 0,
    status: 'active',
    license_key: TEST_LICENSE_KEY,
    expires_at: null,
    created_at: '2026-12-28T00:00:00.000Z',
    updated_at: '2026-12-28T00:00:00.000Z',
    ...overrides,
  };
}

export function createMemoryD1(
  seed: StripeOrderRow | StripeOrderRow[] | null = null,
): D1Database & { state: MemoryD1State } {
  const state: MemoryD1State = {
    orders: seed ? (Array.isArray(seed) ? [...seed] : [seed]) : [],
    events: [],
  };

  function findOrder(sql: string, value: unknown): StripeOrderRow | null {
    if (sql.includes('checkout_session_id = ?')) {
      return state.orders.find((row) => row.checkout_session_id === value) ?? null;
    }
    if (sql.includes('license_key = ?')) {
      return state.orders.find((row) => row.license_key === value) ?? null;
    }
    if (sql.includes('subscription_id = ?')) {
      return state.orders.find((row) => row.subscription_id === value) ?? null;
    }
    if (sql.includes('payment_intent_id = ?')) {
      return state.orders.find((row) => row.payment_intent_id === value) ?? null;
    }
    if (sql.includes('customer_id = ?')) {
      const matches = state.orders.filter((row) => row.customer_id === value);
      return matches.at(-1) ?? null;
    }
    if (sql.includes('WHERE id = ?')) {
      return state.orders.find((row) => row.id === value) ?? null;
    }
    return null;
  }

  const db = {
    state,
    prepare(sql: string) {
      let bound: unknown[] = [];
      const statement = {
        bind(...values: unknown[]) {
          bound = values;
          return statement;
        },
        async first<T>() {
          if (sql.includes('FROM stripe_webhook_events')) {
            return (state.events.find((row) => row.event_id === bound[0]) ?? null) as T | null;
          }
          return findOrder(sql, bound[0]) as T | null;
        },
        async run() {
          if (sql.includes('INSERT OR IGNORE INTO stripe_webhook_events')) {
            const eventId = String(bound[0]);
            if (!state.events.some((row) => row.event_id === eventId)) {
              state.events.push({
                event_id: eventId,
                event_type: String(bound[1]),
                processed_at: String(bound[2]),
              });
            }
            return { success: true };
          }
          if (sql.includes('INSERT INTO stripe_orders')) {
            const row: StripeOrderRow = {
              id: String(bound[0]),
              checkout_session_id: String(bound[1]),
              stripe_event_id: (bound[2] as string | null) ?? null,
              payment_intent_id: (bound[3] as string | null) ?? null,
              subscription_id: (bound[4] as string | null) ?? null,
              customer_id: (bound[5] as string | null) ?? null,
              customer_email_hash: (bound[6] as string | null) ?? null,
              app_id: String(bound[7]),
              plan: String(bound[8]),
              price_id: (bound[9] as string | null) ?? null,
              amount_total: (bound[10] as number | null) ?? null,
              currency: (bound[11] as string | null) ?? null,
              livemode: Number(bound[12] ?? 0),
              status: String(bound[13]),
              license_key: (bound[14] as string | null) ?? null,
              expires_at: (bound[15] as string | null) ?? null,
              created_at: String(bound[16]),
              updated_at: String(bound[17]),
            };
            if (state.orders.some((existing) => existing.checkout_session_id === row.checkout_session_id)) {
              throw new Error('UNIQUE constraint failed: stripe_orders.checkout_session_id');
            }
            state.orders.push(row);
            return { success: true };
          }
          if (sql.includes('UPDATE stripe_orders')) {
            const id = String(bound[13]);
            const index = state.orders.findIndex((row) => row.id === id);
            if (index >= 0) {
              state.orders[index] = {
                ...state.orders[index],
                stripe_event_id: (bound[0] as string | null) ?? null,
                payment_intent_id: (bound[1] as string | null) ?? null,
                subscription_id: (bound[2] as string | null) ?? null,
                customer_id: (bound[3] as string | null) ?? null,
                customer_email_hash: (bound[4] as string | null) ?? null,
                price_id: (bound[5] as string | null) ?? null,
                amount_total: (bound[6] as number | null) ?? null,
                currency: (bound[7] as string | null) ?? null,
                livemode: Number(bound[8] ?? 0),
                status: String(bound[9]),
                license_key: (bound[10] as string | null) ?? null,
                expires_at: (bound[11] as string | null) ?? null,
                updated_at: String(bound[12]),
              };
            }
            return { success: true };
          }
          return { success: true };
        },
        async all() {
          return { results: state.orders };
        },
      };
      return statement;
    },
  };

  return db as unknown as D1Database & { state: MemoryD1State };
}

export function baseEnv(overrides: Partial<StorefrontEnv> = {}): StorefrontEnv {
  return {
    STRIPE_MODE: 'test',
    STOREFRONT_ORIGIN: ORIGIN,
    APKS: createMemoryR2(),
    ...overrides,
  };
}

export async function dispatch(
  path: string,
  init: RequestInit = {},
  env: StorefrontEnv = baseEnv(),
): Promise<Response> {
  const request = new Request(`https://apps.latewatchdefense.com${path}`, init);
  return worker.fetch(request, env);
}

export function expectSecurityHeaders(response: Response): void {
  if (response.headers.get('X-Content-Type-Options') !== 'nosniff') {
    throw new Error('missing nosniff');
  }
  if (response.headers.get('X-Frame-Options') !== 'DENY') {
    throw new Error('missing DENY');
  }
  if (response.headers.get('Referrer-Policy') !== 'strict-origin-when-cross-origin') {
    throw new Error('missing referrer policy');
  }
}

export async function readJson<T>(response: Response): Promise<T> {
  return (await response.json()) as T;
}

export async function signedWebhookRequest(
  event: unknown,
  options: { secret?: string; timestamp?: number; signature?: string | null } = {},
): Promise<RequestInit> {
  const payload = JSON.stringify(event);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.signature !== null) {
    headers['Stripe-Signature'] =
      options.signature ??
      (await signStripePayload(
        payload,
        options.secret ?? TEST_WEBHOOK_SECRET,
        options.timestamp ?? Math.floor(Date.now() / 1000),
      ));
  }
  return {
    method: 'POST',
    headers,
    body: payload,
  };
}

export function checkoutCompletedEvent(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const objectOverrides = (overrides.data as { object?: Record<string, unknown> } | undefined)?.object ?? {};
  return {
    id: 'evt_checkout_completed_1',
    type: 'checkout.session.completed',
    livemode: false,
    ...overrides,
    data: {
      object: {
        id: 'cs_test_webhook_1',
        object: 'checkout.session',
        payment_status: 'paid',
        payment_intent: 'pi_test_webhook_1',
        subscription: 'sub_test_webhook_1',
        customer: 'cus_test_webhook_1',
        customer_details: { email: 'Buyer@Example.com' },
        amount_total: 1999,
        currency: 'usd',
        livemode: false,
        client_reference_id: INTEL_APP_ID,
        metadata: {
          app_id: INTEL_APP_ID,
          plan: 'yearly',
          price_id: 'price_intel_yearly_test',
        },
        ...objectOverrides,
      },
    },
  };
}
