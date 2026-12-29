import type { AllowlistedPrice, PriceAllowlist, WorkerBindings } from "./types";

export const STRIPE_API_VERSION = "2026-12-16.endive" as const;
export const INTEGRATION_IDENTIFIER = "latewatch_hosted_checkout_kmpqvxzt";
export const DEFAULT_SANDBOX_PRICE_ID = "price_1Ur2jdH5s4hs2UvcZ5VsAnk4";
export const DEFAULT_SANDBOX_PRODUCT_ID = "prod_VsoMcnMEnETev4";
export const DEFAULT_SITE_ORIGIN = "https://latewatchdefense.com";

export const DEFAULT_SANDBOX_ALLOWLIST: PriceAllowlist = {
  [DEFAULT_SANDBOX_PRICE_ID]: {
    productId: DEFAULT_SANDBOX_PRODUCT_ID,
    name: "Late Watch Defense™ — CompTIA Security+ Study Pack",
    unitAmount: 1900,
    currency: "usd",
  },
};

export function isLiveMode(env: Pick<WorkerBindings, "STRIPE_MODE">): boolean {
  return (env.STRIPE_MODE ?? "test").trim().toLowerCase() === "live";
}

export function invoiceCreationEnabled(
  env: Pick<WorkerBindings, "STRIPE_INVOICE_CREATION_ENABLED">,
): boolean {
  return (env.STRIPE_INVOICE_CREATION_ENABLED ?? "false").trim().toLowerCase() === "true";
}

export function studyPackDirectCheckoutEnabled(
  env: Pick<WorkerBindings, "STUDY_PACK_DIRECT_CHECKOUT_ENABLED">,
): boolean {
  return (env.STUDY_PACK_DIRECT_CHECKOUT_ENABLED ?? "false").trim().toLowerCase() === "true";
}

export function automaticTaxEnabled(
  env: Pick<WorkerBindings, "STRIPE_AUTOMATIC_TAX_ENABLED">,
): boolean {
  return (env.STRIPE_AUTOMATIC_TAX_ENABLED ?? "false").trim().toLowerCase() === "true";
}

export function siteOrigin(env: Pick<WorkerBindings, "SITE_ORIGIN">, request: Request): string {
  const configured = env.SITE_ORIGIN?.trim();
  if (configured) {
    return configured.replace(/\/$/, "");
  }
  return new URL(request.url).origin;
}

export function parseAllowlist(env: WorkerBindings): Map<string, AllowlistedPrice> {
  const raw = env.STRIPE_ALLOWED_PRICES_JSON?.trim();
  let parsed: PriceAllowlist | undefined;

  if (raw) {
    parsed = parseAllowlistJson(raw);
  } else if (!isLiveMode(env)) {
    parsed = DEFAULT_SANDBOX_ALLOWLIST;
  }

  const allowlist = new Map<string, AllowlistedPrice>();
  if (!parsed) {
    return allowlist;
  }

  for (const [priceId, entry] of Object.entries(parsed)) {
    if (!isAllowlistEntry(priceId, entry)) {
      continue;
    }
    allowlist.set(priceId, {
      priceId,
      productId: entry.productId,
      name: entry.name,
      unitAmount: entry.unitAmount,
      currency: entry.currency.toLowerCase(),
    });
  }
  return allowlist;
}

export function assertSandboxSecret(env: WorkerBindings): void {
  if (isLiveMode(env)) {
    return;
  }
  const key = env.STRIPE_SECRET_KEY ?? "";
  if (key.includes("_live_")) {
    throw new Error("Live Stripe keys are disabled while STRIPE_MODE is not live");
  }
}

function parseAllowlistJson(raw: string): PriceAllowlist {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("STRIPE_ALLOWED_PRICES_JSON is not valid JSON");
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("STRIPE_ALLOWED_PRICES_JSON must be a JSON object");
  }
  return value as PriceAllowlist;
}

function isAllowlistEntry(
  priceId: string,
  entry: PriceAllowlist[string] | undefined,
): entry is PriceAllowlist[string] {
  return Boolean(
    priceId &&
      entry &&
      typeof entry.productId === "string" &&
      typeof entry.name === "string" &&
      typeof entry.unitAmount === "number" &&
      Number.isInteger(entry.unitAmount) &&
      entry.unitAmount > 0 &&
      typeof entry.currency === "string" &&
      entry.currency.length === 3,
  );
}
