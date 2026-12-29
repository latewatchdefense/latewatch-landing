import { siteOrigin } from "./config";
import { jsonResponse, wantsJson } from "./http";
import { consumeRateLimit, clientIp, PORTAL_RATE_LIMIT } from "./rate-limit";
import { checkoutPaymentAllowsAccess } from "./payment-access";
import { sessionCustomerId } from "./receipt";
import { readCheckoutSessionId } from "./session-id";
import type { StripeCheckoutClient, StripePortalClient, WorkerBindings } from "./types";

async function readSessionId(request: Request): Promise<string | null> {
  const contentType = request.headers.get("Content-Type") ?? "";
  if (contentType.toLowerCase().includes("application/json")) {
    try {
      const body = (await request.json()) as { sessionId?: unknown; session_id?: unknown };
      return readCheckoutSessionId(body.sessionId) ?? readCheckoutSessionId(body.session_id);
    } catch {
      return null;
    }
  }
  return readCheckoutSessionId(new URL(request.url).searchParams.get("session_id"));
}

export async function handleBillingPortal(
  request: Request,
  env: WorkerBindings,
  stripe: StripeCheckoutClient,
): Promise<Response> {
  const limited = consumeRateLimit(
    `portal:${clientIp(request)}`,
    PORTAL_RATE_LIMIT.limit,
    PORTAL_RATE_LIMIT.windowMs,
  );
  if (!limited.ok) {
    return jsonResponse({ error: "Too many billing requests", code: "rate_limited" }, 429);
  }

  const sessionId = await readSessionId(request);
  if (!sessionId) {
    return jsonResponse({ error: "Invalid Checkout Session id", code: "invalid_session_id" }, 400);
  }

  let session;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["invoice"] });
  } catch {
    return jsonResponse({ error: "Billing session not found", code: "session_not_found" }, 404);
  }

  if (!checkoutPaymentAllowsAccess(session)) {
    return jsonResponse({ error: "Payment is not complete", code: "payment_incomplete" }, 409);
  }

  const customer = sessionCustomerId(session);
  if (!customer) {
    return jsonResponse({ error: "No Stripe customer is attached to this order", code: "customer_missing" }, 409);
  }

  const portal = stripe as StripePortalClient;
  if (!portal.billingPortal?.sessions?.create) {
    return jsonResponse({ error: "Billing portal is unavailable", code: "portal_unconfigured" }, 503);
  }

  try {
    const created = await portal.billingPortal.sessions.create({
      customer,
      return_url: `${siteOrigin(env, request)}/billing/?session_id=${encodeURIComponent(sessionId)}`,
    });
    if (!created.url) {
      return jsonResponse({ error: "Unable to open billing portal", code: "portal_error" }, 502);
    }
    if (wantsJson(request) || request.headers.get("Accept")?.includes("application/json")) {
      return jsonResponse({ url: created.url });
    }
    return new Response(null, {
      status: 303,
      headers: { Location: created.url, "Cache-Control": "no-store" },
    });
  } catch {
    return jsonResponse({ error: "Unable to open billing portal", code: "portal_error" }, 502);
  }
}
