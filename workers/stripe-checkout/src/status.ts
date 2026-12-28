import { sha256Hex } from "./crypto";
import { htmlResponse, jsonResponse } from "./http";
import { renderNotFoundPage, renderStatusPage } from "./pages";
import type { OrderStore } from "./store/types";
import type { StripeOrder } from "./types";

export async function handleCheckoutReturn(
  request: Request,
  store: OrderStore,
  kind: "return" | "cancel",
): Promise<Response> {
  const order = await lookupOrderByToken(request, store);
  if (!order) {
    return htmlResponse(renderNotFoundPage(), 404);
  }
  return htmlResponse(renderStatusPage({ kind, order }));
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
