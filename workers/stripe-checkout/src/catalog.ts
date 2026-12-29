import { parseAllowlist } from "./config";
import { jsonResponse } from "./http";
import type { WorkerBindings } from "./types";

export function handleCatalog(env: WorkerBindings): Response {
  const allowlist = parseAllowlist(env);
  const products = [...allowlist.values()].map((price) => ({
    priceId: price.priceId,
    productId: price.productId,
    name: price.name,
    amountCents: price.unitAmount,
    currency: price.currency,
    formattedPrice: new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: price.currency.toUpperCase(),
    }).format(price.unitAmount / 100),
  }));
  return jsonResponse({ products });
}
