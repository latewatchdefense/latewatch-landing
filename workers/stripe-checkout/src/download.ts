import { automaticTaxEnabled, parseAllowlist, siteOrigin } from "./config";
import { nowIso } from "./crypto";
import { jsonResponse } from "./http";
import { consumeRateLimit, clientIp, RECEIPT_RATE_LIMIT } from "./rate-limit";
import { checkoutPaymentAllowsAccess } from "./payment-access";
import { readCheckoutSessionId } from "./session-id";
import type { OrderStore } from "./store/types";
import type { CheckoutSessionSnapshot, StripeCheckoutClient, StripeOrder, WorkerBindings } from "./types";

export const STUDY_PACK_OBJECT_KEY = "study-pack/late-watch-security-fundamentals-study-pack.pdf";
export const STUDY_PACK_DOWNLOAD_NAME = "late-watch-security-fundamentals-study-pack.pdf";
export const DOWNLOAD_TTL_SECONDS = 24 * 60 * 60;

export type StudyPackObject = {
  body: ReadableStream | ArrayBuffer | Uint8Array | string;
  size?: number;
  httpEtag?: string;
};

export type StudyPackStore = {
  get(key: string): Promise<StudyPackObject | null>;
};

export function downloadSigningSecret(env: WorkerBindings): string {
  return (env.DOWNLOAD_SIGNING_SECRET || env.STRIPE_WEBHOOK_SECRET || "").trim();
}

export async function hmacHex(secret: string, value: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createDownloadGrant(options: {
  secret: string;
  sessionId: string;
  nowSeconds?: number;
}): Promise<{ exp: number; sig: string }> {
  const exp = (options.nowSeconds ?? Math.floor(Date.now() / 1000)) + DOWNLOAD_TTL_SECONDS;
  const sig = await hmacHex(options.secret, `${options.sessionId}.${exp}`);
  return { exp, sig };
}

export async function verifyDownloadGrant(options: {
  secret: string;
  sessionId: string;
  exp: string;
  sig: string;
  nowSeconds?: number;
}): Promise<boolean> {
  const exp = Number(options.exp);
  if (!Number.isInteger(exp) || exp <= (options.nowSeconds ?? Math.floor(Date.now() / 1000))) {
    return false;
  }
  const expected = await hmacHex(options.secret, `${options.sessionId}.${exp}`);
  if (expected.length !== options.sig.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ options.sig.charCodeAt(i);
  }
  return diff === 0;
}

export function downloadUrl(origin: string, sessionId: string, exp: number, sig: string): string {
  const url = new URL("/api/checkout/download", origin);
  url.searchParams.set("session_id", sessionId);
  url.searchParams.set("exp", String(exp));
  url.searchParams.set("sig", sig);
  return url.toString();
}

function paymentIntentIdOf(value: CheckoutSessionSnapshot["payment_intent"]): string | null {
  if (!value) {
    return null;
  }
  return typeof value === "string" ? value : value.id;
}

export function sessionAmountMatches(
  env: WorkerBindings,
  session: CheckoutSessionSnapshot,
  order: StripeOrder,
): boolean {
  const currencyMatches = (session.currency ?? "").toLowerCase() === order.currency.toLowerCase();
  const discount = session.total_details?.amount_discount ?? 0;
  const amountMatches = automaticTaxEnabled(env)
    ? session.amount_subtotal === order.expectedAmount
    : discount > 0
      ? session.amount_subtotal === order.expectedAmount &&
        session.amount_total === (session.amount_subtotal ?? 0) - discount
      : session.amount_total === order.expectedAmount;
  return currencyMatches && amountMatches;
}

export async function ensurePaidOrderFromSession(options: {
  env: WorkerBindings;
  store: OrderStore;
  session: CheckoutSessionSnapshot;
}): Promise<StripeOrder | null> {
  const order =
    (await options.store.getByStripeSessionId(options.session.id)) ??
    (options.session.client_reference_id
      ? await options.store.getById(options.session.client_reference_id)
      : null) ??
    (options.session.metadata?.order_id
      ? await options.store.getById(options.session.metadata.order_id)
      : null);

  if (!order) {
    return null;
  }
  if (order.status === "paid") {
    return order;
  }
  if (!checkoutPaymentAllowsAccess(options.session)) {
    return order;
  }
  if (!sessionAmountMatches(options.env, options.session, order)) {
    await options.store.markAmountMismatch({
      orderId: order.id,
      eventCreated: Math.floor(Date.now() / 1000),
      stripeSessionId: options.session.id,
      stripePaymentIntentId: paymentIntentIdOf(options.session.payment_intent),
      stripePaymentStatus: options.session.payment_status,
      updatedAt: nowIso(),
    });
    return (await options.store.getById(order.id)) ?? order;
  }

  await options.store.markPaid({
    orderId: order.id,
    eventCreated: Math.floor(Date.now() / 1000),
    stripeSessionId: options.session.id,
    stripePaymentIntentId: paymentIntentIdOf(options.session.payment_intent),
    stripePaymentStatus: options.session.payment_status ?? "paid",
    updatedAt: nowIso(),
  });
  return (await options.store.getById(order.id)) ?? order;
}

export async function issueDownloadLink(options: {
  env: WorkerBindings;
  request: Request;
  sessionId: string;
}): Promise<{ url: string; expiresAt: string } | null> {
  const secret = downloadSigningSecret(options.env);
  if (!secret) {
    return null;
  }
  const grant = await createDownloadGrant({ secret, sessionId: options.sessionId });
  return {
    url: downloadUrl(siteOrigin(options.env, options.request), options.sessionId, grant.exp, grant.sig),
    expiresAt: new Date(grant.exp * 1000).toISOString(),
  };
}

export async function handleDownload(
  request: Request,
  env: WorkerBindings,
  store: OrderStore,
  stripe: StripeCheckoutClient,
  packs?: StudyPackStore,
): Promise<Response> {
  const limited = consumeRateLimit(
    `download:${clientIp(request)}`,
    RECEIPT_RATE_LIMIT.limit,
    RECEIPT_RATE_LIMIT.windowMs,
  );
  if (!limited.ok) {
    return jsonResponse({ error: "Too many download requests", code: "rate_limited" }, 429);
  }

  const url = new URL(request.url);
  const sessionId = readCheckoutSessionId(url.searchParams.get("session_id"));
  const exp = url.searchParams.get("exp") ?? "";
  const sig = url.searchParams.get("sig") ?? "";
  if (!sessionId || !exp || !sig) {
    return jsonResponse({ error: "Invalid download link", code: "invalid_download_link" }, 400);
  }

  const secret = downloadSigningSecret(env);
  if (!secret || !(await verifyDownloadGrant({ secret, sessionId, exp, sig }))) {
    return jsonResponse({ error: "Download link is invalid or expired", code: "download_expired" }, 403);
  }

  let session: CheckoutSessionSnapshot;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId);
  } catch {
    return jsonResponse({ error: "Download not found", code: "download_not_found" }, 404);
  }

  const allowlist = parseAllowlist(env);
  const priceId = session.metadata?.price_id ?? "";
  if (!allowlist.get(priceId) && !(await store.getByStripeSessionId(sessionId))) {
    return jsonResponse({ error: "Download not found", code: "download_not_found" }, 404);
  }

  const order = await ensurePaidOrderFromSession({ env, store, session });
  if (!order || order.status !== "paid") {
    return jsonResponse({ error: "Payment is not complete", code: "payment_incomplete" }, 409);
  }

  const packStore = packs ?? env.STUDY_PACK;
  if (!packStore) {
    return jsonResponse({ error: "Study Pack file is not configured", code: "study_pack_unconfigured" }, 503);
  }
  const object = await packStore.get(STUDY_PACK_OBJECT_KEY);
  if (!object) {
    return jsonResponse({ error: "Study Pack file is not available", code: "study_pack_missing" }, 503);
  }

  const headers = new Headers({
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${STUDY_PACK_DOWNLOAD_NAME}"`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (typeof object.size === "number") {
    headers.set("Content-Length", String(object.size));
  }
  return new Response(object.body as BodyInit, { status: 200, headers });
}
