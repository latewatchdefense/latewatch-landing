import Stripe from "stripe";
import { handleRequest } from "../src/app";
import { DEFAULT_SANDBOX_PRICE_ID, STRIPE_API_VERSION } from "../src/config";
import type { OrderStore } from "../src/store/types";
import type {
  CheckoutSessionSnapshot,
  StripeCheckoutClient,
  WorkerBindings,
} from "../src/types";

export const TEST_WEBHOOK_SECRET = "whsec_test_latewatch_checkout";
export const TEST_SECRET_KEY = "rk_test_latewatch_checkout";
export const TEST_ORIGIN = "https://latewatchdefense.com";

export function testEnv(overrides: Partial<WorkerBindings> = {}): WorkerBindings {
  return {
    DB: {} as D1Database,
    STRIPE_SECRET_KEY: TEST_SECRET_KEY,
    STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    STRIPE_MODE: "test",
    STRIPE_AUTOMATIC_TAX_ENABLED: "false",
    SITE_ORIGIN: TEST_ORIGIN,
    STRIPE_INVOICE_CREATION_ENABLED: "false",
    STUDY_PACK_DIRECT_CHECKOUT_ENABLED: "true",
    ...overrides,
  };
}

export type MockStripe = StripeCheckoutClient & {
  checkout: {
    sessions: {
      create: ReturnType<typeof viFn>;
      retrieve: ReturnType<typeof viFn>;
      list: ReturnType<typeof viFn>;
    };
  };
};

function viFn() {
  return async () => undefined;
}

export function createMockStripe(): {
  stripe: StripeCheckoutClient;
  sessions: Map<string, CheckoutSessionSnapshot>;
  createCalls: Array<{ params: Record<string, unknown>; idempotencyKey?: string }>;
} {
  const sessions = new Map<string, CheckoutSessionSnapshot>();
  const createCalls: Array<{ params: Record<string, unknown>; idempotencyKey?: string }> = [];
  const verifier = new Stripe(TEST_SECRET_KEY, {
    apiVersion: STRIPE_API_VERSION,
    httpClient: Stripe.createFetchHttpClient(),
  });

  const stripe: StripeCheckoutClient = {
    checkout: {
      sessions: {
        async create(params, options) {
          createCalls.push(
            options?.idempotencyKey
              ? { params, idempotencyKey: options.idempotencyKey }
              : { params },
          );
          const existing = [...sessions.values()].find(
            (session) => session.client_reference_id === params.client_reference_id,
          );
          if (existing && options?.idempotencyKey) {
            return existing;
          }
          const id = `cs_test_${sessions.size + 1}`;
          const session: CheckoutSessionSnapshot = {
            id,
            url: `https://checkout.stripe.com/c/pay/${id}`,
            success_url: typeof params.success_url === "string" ? params.success_url : null,
            status: "open",
            payment_status: "unpaid",
            currency: "usd",
            amount_total: 1900,
            amount_subtotal: 1900,
            client_reference_id: String(params.client_reference_id ?? ""),
            metadata: (params.metadata as Record<string, string>) ?? null,
            payment_intent: `pi_test_${sessions.size + 1}`,
          };
          sessions.set(id, session);
          return session;
        },
        async retrieve(id, _params) {
          const session = sessions.get(id);
          if (!session) {
            throw new Error(`Unknown session ${id}`);
          }
          return session;
        },
        async list() {
          return { data: [...sessions.values()], has_more: false };
        },
      },
    },
    webhooks: {
      constructEventAsync: (payload, header, secret, tolerance, cryptoProvider) =>
        verifier.webhooks.constructEventAsync(
          payload,
          header,
          secret,
          tolerance,
          cryptoProvider as never,
        ) as Promise<import("../src/types").StripeWebhookEvent>,
    },
    billingPortal: {
      sessions: {
        async create() {
          return { url: "https://billing.stripe.com/p/session/test" };
        },
      },
    },
  };

  return { stripe, sessions, createCalls };
}

export async function signPayload(
  payload: string,
  secret = TEST_WEBHOOK_SECRET,
  timestamp = Math.floor(Date.now() / 1000),
): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${payload}`));
  const hex = [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `t=${timestamp},v1=${hex}`;
}

export async function dispatch(
  store: OrderStore,
  stripe: StripeCheckoutClient,
  request: Request,
  env: WorkerBindings = testEnv(),
  packs?: { get(key: string): Promise<{ body: string; size?: number } | null> },
): Promise<Response> {
  return handleRequest(request, env, packs ? { store, stripe, packs } : { store, stripe });
}

export function checkoutRequest(options: {
  priceId?: string;
  quantity?: number;
  idempotencyKey?: string;
  json?: boolean;
  form?: boolean;
  acceptJson?: boolean;
} = {}): Request {
  const headers = new Headers();
  if (options.acceptJson) {
    headers.set("Accept", "application/json");
  }
  if (options.idempotencyKey) {
    headers.set("Idempotency-Key", options.idempotencyKey);
  }

  if (options.form) {
    headers.set("Content-Type", "application/x-www-form-urlencoded");
    const body = new URLSearchParams({
      price_id: options.priceId ?? DEFAULT_SANDBOX_PRICE_ID,
      quantity: String(options.quantity ?? 1),
    });
    if (options.idempotencyKey) {
      body.set("idempotencyKey", options.idempotencyKey);
    }
    return new Request(`${TEST_ORIGIN}/api/checkout`, { method: "POST", headers, body });
  }

  headers.set("Content-Type", "application/json");
  return new Request(`${TEST_ORIGIN}/api/checkout`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      priceId: options.priceId ?? DEFAULT_SANDBOX_PRICE_ID,
      quantity: options.quantity ?? 1,
      idempotencyKey: options.idempotencyKey,
    }),
  });
}

export async function webhookRequest(
  event: Record<string, unknown>,
  options: { secret?: string; signature?: string | null } = {},
): Promise<Request> {
  const payload = JSON.stringify(event);
  const headers = new Headers({ "Content-Type": "application/json" });
  if (options.signature !== null) {
    headers.set(
      "Stripe-Signature",
      options.signature ?? (await signPayload(payload, options.secret ?? TEST_WEBHOOK_SECRET)),
    );
  }
  return new Request(`${TEST_ORIGIN}/api/stripe-webhook`, {
    method: "POST",
    headers,
    body: payload,
  });
}

export function checkoutEvent(options: {
  id: string;
  type: string;
  created: number;
  sessionId: string;
  orderId: string;
}): Record<string, unknown> {
  return {
    id: options.id,
    object: "event",
    type: options.type,
    created: options.created,
    data: {
      object: {
        id: options.sessionId,
        object: "checkout.session",
        client_reference_id: options.orderId,
        metadata: { order_id: options.orderId },
      },
    },
  };
}

export function extractTokenFromSuccessUrl(successUrl: string): string {
  const token = new URL(successUrl).searchParams.get("token");
  if (!token) {
    throw new Error("success_url is missing token");
  }
  return token;
}
