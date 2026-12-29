import {
  INTEGRATION_IDENTIFIER,
  automaticTaxEnabled,
  invoiceCreationEnabled,
  parseAllowlist,
  siteOrigin,
  studyPackDirectCheckoutEnabled,
} from "./config";
import { generateLookupToken, nowIso, sha256Hex } from "./crypto";
import { jsonResponse, logError, redirectSeeOther, wantsJson } from "./http";
import type { OrderStore } from "./store/types";
import type {
  AllowlistedPrice,
  CheckoutSessionSnapshot,
  StripeCheckoutClient,
  StripeOrder,
  WorkerBindings,
} from "./types";

const MAX_BODY_BYTES = 8_192;

export async function handleCheckout(
  request: Request,
  env: WorkerBindings,
  store: OrderStore,
  stripe: StripeCheckoutClient,
): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  if (!studyPackDirectCheckoutEnabled(env)) {
    return jsonResponse(
      {
        error: "Direct Study Pack checkout is not available yet",
        code: "study_pack_direct_disabled",
      },
      503,
    );
  }

  let payload: CheckoutInput;
  try {
    payload = await parseCheckoutInput(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid request";
    return jsonResponse({ error: message }, 400);
  }

  const allowlist = parseAllowlist(env);
  const price = allowlist.get(payload.priceId);
  if (!price) {
    return jsonResponse({ error: "Unknown priceId" }, 400);
  }

  const existing = await store.getByIdempotencyKey(payload.idempotencyKey);
  if (existing?.status === "paid") {
    return paidConflict(existing);
  }

  if (existing?.stripeSessionId && existing.status === "checkout_created") {
    return reuseOpenSession(request, existing, stripe);
  }

  const createdAt = nowIso();
  let lookupToken = generateLookupToken();
  let lookupTokenHash = await sha256Hex(lookupToken);
  const orderId = existing?.id ?? crypto.randomUUID();

  let order: StripeOrder;
  if (existing) {
    if (existing.status !== "pending") {
      return jsonResponse(
        { error: "Checkout cannot be restarted for this idempotency key", orderId: existing.id, status: existing.status },
        409,
      );
    }
    order = existing;
    const recovered = await recoverSessionForOrder(stripe, order.id);
    if (recovered) {
      await syncLookupHashFromSession(store, order.id, recovered);
      if (recovered.status === "complete" || recovered.payment_status === "paid") {
        const latest = (await store.getById(order.id)) ?? order;
        return paidConflict(latest);
      }
      if (recovered.url && recovered.status === "open") {
        return finalizeCheckout(request, store, order, recovered);
      }
    }
    const rotated = await store.replaceLookupTokenHash(order.id, lookupTokenHash, createdAt);
    if (!rotated) {
      const latest = await store.getById(order.id);
      if (latest?.status === "paid") {
        return paidConflict(latest);
      }
      if (latest?.stripeSessionId) {
        return reuseOpenSession(request, latest, stripe);
      }
    }
    order = (await store.getById(order.id)) ?? order;
  } else {
    const inserted = await store.insertPending({
      id: orderId,
      idempotencyKey: payload.idempotencyKey,
      lookupTokenHash,
      priceId: price.priceId,
      productId: price.productId,
      quantity: payload.quantity,
      expectedAmount: price.unitAmount * payload.quantity,
      currency: price.currency,
      createdAt,
    });
    order = inserted.order;
    if (!inserted.created) {
      if (order.status === "paid") {
        return paidConflict(order);
      }
      if (order.stripeSessionId && order.status === "checkout_created") {
        return reuseOpenSession(request, order, stripe);
      }
    } else {
      lookupTokenHash = order.lookupTokenHash;
    }
  }

  const origin = siteOrigin(env, request);
  let session: CheckoutSessionSnapshot;
  try {
    session = await stripe.checkout.sessions.create(
      buildCheckoutParams({
        origin,
        lookupToken,
        order,
        price,
        quantity: payload.quantity,
        automaticTax: automaticTaxEnabled(env),
        invoiceCreation: invoiceCreationEnabled(env),
      }),
      { idempotencyKey: `checkout:${order.idempotencyKey}` },
    );
  } catch (error) {
    const recoveredAfterError = await recoverSessionForOrder(stripe, order.id);
    if (recoveredAfterError?.url) {
      await syncLookupHashFromSession(store, order.id, recoveredAfterError);
      return finalizeCheckout(request, store, order, recoveredAfterError);
    }
    logError("stripe checkout session create failed", {
      orderId: order.id,
      error: error instanceof Error ? error.message : "unknown",
    });
    return jsonResponse({ error: "Unable to create Checkout Session" }, 502);
  }

  await syncLookupHashFromSession(store, order.id, session);

  if (!session.url) {
    return jsonResponse({ error: "Stripe did not return a Checkout URL" }, 502);
  }

  return finalizeCheckout(request, store, order, session);
}

async function syncLookupHashFromSession(
  store: OrderStore,
  orderId: string,
  session: CheckoutSessionSnapshot,
): Promise<void> {
  const successUrl = session.success_url;
  if (!successUrl) {
    return;
  }
  try {
    const token = new URL(successUrl, "https://latewatchdefense.com").searchParams.get("token");
    if (!token) {
      return;
    }
    await store.replaceLookupTokenHash(orderId, await sha256Hex(token), nowIso());
  } catch {
    return;
  }
}

async function finalizeCheckout(
  request: Request,
  store: OrderStore,
  order: StripeOrder,
  session: CheckoutSessionSnapshot,
): Promise<Response> {
  const cas = await store.markCheckoutCreated({
    orderId: order.id,
    stripeSessionId: session.id,
    updatedAt: nowIso(),
  });
  const latest = cas.order ?? order;

  if (latest.status === "paid") {
    return paidConflict(latest);
  }

  if (!session.url) {
    return jsonResponse({ error: "Stripe did not return a Checkout URL" }, 502);
  }

  if (wantsJson(request)) {
    return jsonResponse({
      url: session.url,
      orderId: latest.id,
      status: latest.status,
    });
  }

  return redirectSeeOther(session.url);
}

async function reuseOpenSession(
  request: Request,
  order: StripeOrder,
  stripe: StripeCheckoutClient,
): Promise<Response> {
  if (!order.stripeSessionId) {
    return jsonResponse({ error: "Checkout Session is missing" }, 409);
  }
  const session = await stripe.checkout.sessions.retrieve(order.stripeSessionId);
  if (session.status === "complete" || session.payment_status === "paid") {
    return paidConflict(order);
  }
  if (!session.url || session.status !== "open") {
    return jsonResponse(
      { error: "Existing Checkout Session is no longer open", orderId: order.id, status: order.status },
      409,
    );
  }
  if (wantsJson(request)) {
    return jsonResponse({ url: session.url, orderId: order.id, status: order.status });
  }
  return redirectSeeOther(session.url);
}

function paidConflict(order: StripeOrder): Response {
  return jsonResponse(
    {
      error: "Order already paid",
      orderId: order.id,
      status: order.status,
    },
    409,
  );
}

function buildCheckoutParams(input: {
  origin: string;
  lookupToken: string;
  order: StripeOrder;
  price: AllowlistedPrice;
  quantity: number;
  automaticTax: boolean;
  invoiceCreation: boolean;
}): Record<string, unknown> {
  const token = encodeURIComponent(input.lookupToken);
  const params: Record<string, unknown> = {
    ui_mode: "hosted_page",
    mode: "payment",
    line_items: [{ price: input.price.priceId, quantity: input.quantity }],
    success_url: `${input.origin}/checkout/success/?session_id={CHECKOUT_SESSION_ID}&token=${token}`,
    cancel_url: `${input.origin}/checkout/study-pack/?canceled=1`,
    client_reference_id: input.order.id,
    metadata: { order_id: input.order.id, price_id: input.price.priceId },
    automatic_tax: { enabled: input.automaticTax },
    customer_creation: "always",
    allow_promotion_codes: true,
    integration_identifier: INTEGRATION_IDENTIFIER,
  };
  if (input.invoiceCreation) {
    params.invoice_creation = { enabled: true };
  }
  return params;
}

async function recoverSessionForOrder(
  stripe: StripeCheckoutClient,
  orderId: string,
): Promise<CheckoutSessionSnapshot | null> {
  let startingAfter: string | undefined;
  for (let page = 0; page < 5; page += 1) {
    const listed = await stripe.checkout.sessions.list({
      limit: 100,
      ...(startingAfter ? { starting_after: startingAfter } : {}),
    });
    const match = listed.data.find(
      (session) =>
        session.client_reference_id === orderId || session.metadata?.order_id === orderId,
    );
    if (match) {
      return match;
    }
    if (!listed.has_more || listed.data.length === 0) {
      return null;
    }
    startingAfter = listed.data[listed.data.length - 1]?.id;
  }
  return null;
}

type CheckoutInput = {
  priceId: string;
  quantity: number;
  idempotencyKey: string;
};

async function parseCheckoutInput(request: Request): Promise<CheckoutInput> {
  const contentType = request.headers.get("Content-Type") ?? "";
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) {
    throw new Error("Request body is too large");
  }

  let priceId = "";
  let quantityRaw: unknown;
  let bodyKey = "";

  if (contentType.includes("application/json") || raw.trim().startsWith("{")) {
    let parsed: unknown;
    try {
      parsed = raw ? JSON.parse(raw) : {};
    } catch {
      throw new Error("Invalid JSON body");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("JSON body must be an object");
    }
    const body = parsed as Record<string, unknown>;
    priceId = stringField(body.priceId) || stringField(body.price_id);
    quantityRaw = body.quantity;
    bodyKey = stringField(body.idempotencyKey) || stringField(body.idempotency_key);
  } else if (
    contentType.includes("application/x-www-form-urlencoded") ||
    contentType === "" ||
    raw.includes("=")
  ) {
    const form = new URLSearchParams(raw);
    priceId = form.get("priceId") || form.get("price_id") || "";
    quantityRaw = form.get("quantity") ?? undefined;
    bodyKey = form.get("idempotencyKey") || form.get("idempotency_key") || "";
  } else {
    throw new Error("Unsupported content type");
  }

  if (!priceId) {
    throw new Error("priceId is required");
  }

  const quantity = parseQuantity(quantityRaw);
  const headerKey = request.headers.get("Idempotency-Key")?.trim() ?? "";
  const idempotencyKey = bodyKey || headerKey || crypto.randomUUID();
  if (idempotencyKey.length > 255) {
    throw new Error("idempotencyKey is too long");
  }

  return { priceId, quantity, idempotencyKey };
}

function parseQuantity(value: unknown): number {
  if (value === undefined || value === null || value === "") {
    return 1;
  }
  const quantity = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
    throw new Error("quantity must be an integer from 1 to 10");
  }
  return quantity;
}

function stringField(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
