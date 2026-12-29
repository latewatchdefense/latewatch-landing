import { sha256Hex } from "./crypto";
import { ensurePaidOrderFromSession, issueDownloadLink } from "./download";
import { htmlResponse, jsonResponse } from "./http";
import { renderNotFoundPage, renderStatusPage } from "./pages";
import type { OrderStore } from "./store/types";
import type { StripeCheckoutClient, StripeOrder, WorkerBindings } from "./types";

export async function handleCheckoutReturn(
  request: Request,
  env: WorkerBindings,
  store: OrderStore,
  kind: "return" | "cancel",
  stripe?: StripeCheckoutClient,
): Promise<Response> {
  let order = await lookupOrderByToken(request, store);
  if (!order) {
    return htmlResponse(renderNotFoundPage(), 404);
  }
  if (stripe && order.stripeSessionId && order.status !== "paid") {
    try {
      const session = await stripe.checkout.sessions.retrieve(order.stripeSessionId);
      order = (await ensurePaidOrderFromSession({ env, store, session })) ?? order;
    } catch {
      // Keep the stored status if Stripe cannot be reached.
    }
  }
  const download =
    order.status === "paid" && order.stripeSessionId
      ? await issueDownloadLink({ env, request, sessionId: order.stripeSessionId })
      : null;
  return htmlResponse(renderStatusPage({ kind, order, downloadUrl: download?.url ?? null }));
}

export async function handleCheckoutStatus(request: Request, store: OrderStore): Promise<Response> {
  const order = await lookupOrderByToken(request, store);
  if (!order) {
    return jsonResponse({ error: "Not found" }, 404);
  }
  return jsonResponse({
    orderId: order.id,
    status: order.status,
    confirmed: order.status === "paid",
    priceId: order.priceId,
    quantity: order.quantity,
    currency: order.currency,
    expectedAmount: order.expectedAmount,
  });
}

async function lookupOrderByToken(request: Request, store: OrderStore): Promise<StripeOrder | null> {
  const token = new URL(request.url).searchParams.get("token")?.trim() ?? "";
  if (!token) {
    return null;
  }
  const hash = await sha256Hex(token);
  return store.getByLookupTokenHash(hash);
}
