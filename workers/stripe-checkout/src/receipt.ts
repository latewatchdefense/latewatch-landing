import { parseAllowlist } from "./config";
import { checkoutPaymentAllowsAccess } from "./payment-access";
import { ensurePaidOrderFromSession, issueDownloadLink } from "./download";
import { jsonResponse } from "./http";
import { consumeRateLimit, clientIp, RECEIPT_RATE_LIMIT } from "./rate-limit";
import { readCheckoutSessionId } from "./session-id";
import type { OrderStore } from "./store/types";
import type { CheckoutSessionSnapshot, StripeCheckoutClient, WorkerBindings } from "./types";

const STRIPE_INVOICE_HOSTS = new Set(["invoice.stripe.com", "pay.stripe.com"]);

export type ReceiptView = {
  orderNumber: string;
  item: string;
  plan: string;
  amountPaid: string;
  amountCents: number;
  amountDiscount: string | null;
  amountDiscountCents: number;
  currency: string;
  date: string;
  emailMasked: string | null;
  sessionId: string;
  invoiceUrl: string | null;
  invoicePdfUrl: string | null;
  canManageBilling: boolean;
  downloadUrl: string | null;
  downloadExpiresAt: string | null;
};

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) {
    return null;
  }
  const trimmed = email.trim();
  const at = trimmed.indexOf("@");
  if (at <= 0 || at === trimmed.length - 1) {
    return null;
  }
  return `${trimmed.slice(0, 1)}***@${trimmed.slice(at + 1)}`;
}

export function formatMoney(amountCents: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: currency.toUpperCase(),
    }).format(amountCents / 100);
  } catch {
    return `${(amountCents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

export function safeStripeInvoiceUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !STRIPE_INVOICE_HOSTS.has(url.hostname)) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

function customerId(session: CheckoutSessionSnapshot): string | null {
  if (typeof session.customer === "string" && session.customer.trim() !== "") {
    return session.customer;
  }
  if (session.customer && typeof session.customer === "object" && session.customer.id) {
    return session.customer.id;
  }
  return null;
}

function invoiceObject(session: CheckoutSessionSnapshot): {
  hosted_invoice_url?: string | null;
  invoice_pdf?: string | null;
} | null {
  if (!session.invoice || typeof session.invoice === "string") {
    return null;
  }
  return session.invoice;
}

export function buildReceiptView(options: {
  session: CheckoutSessionSnapshot;
  itemName: string;
  orderNumber?: string | null;
}): ReceiptView {
  const invoice = invoiceObject(options.session);
  const amountCents = options.session.amount_total ?? 0;
  const amountDiscountCents = options.session.total_details?.amount_discount ?? 0;
  const currency = options.session.currency ?? "usd";
  const created = options.session.created ?? Math.floor(Date.now() / 1000);
  const email = options.session.customer_details?.email ?? options.session.customer_email ?? null;
  return {
    orderNumber: options.orderNumber || options.session.client_reference_id || options.session.id,
    item: options.itemName,
    plan: "one-time",
    amountPaid: formatMoney(amountCents, currency),
    amountCents,
    amountDiscount: amountDiscountCents > 0 ? formatMoney(amountDiscountCents, currency) : null,
    amountDiscountCents,
    currency,
    date: new Date(created * 1000).toISOString(),
    emailMasked: maskEmail(email),
    sessionId: options.session.id,
    invoiceUrl: safeStripeInvoiceUrl(invoice?.hosted_invoice_url),
    invoicePdfUrl: safeStripeInvoiceUrl(invoice?.invoice_pdf),
    canManageBilling: Boolean(customerId(options.session)),
    downloadUrl: null,
    downloadExpiresAt: null,
  };
}

export function renderReceiptHtml(receipt: ReceiptView): string {
  const invoiceLinks = [
    receipt.invoiceUrl ? `<p><a href="${escapeHtml(receipt.invoiceUrl)}">View Stripe invoice</a></p>` : "",
    receipt.invoicePdfUrl
      ? `<p><a href="${escapeHtml(receipt.invoicePdfUrl)}">Download invoice PDF</a></p>`
      : "",
  ].join("");
  return `<article class="receipt">
  <h1>Thank you for your order</h1>
  <p>Order number <strong>${escapeHtml(receipt.orderNumber)}</strong></p>
  <p>${escapeHtml(receipt.item)}</p>
  <p>Amount paid <strong>${escapeHtml(receipt.amountPaid)}</strong></p>
  ${receipt.amountDiscount ? `<p>Discount ${escapeHtml(receipt.amountDiscount)}</p>` : ""}
  ${receipt.downloadUrl ? `<p><a href="${escapeHtml(receipt.downloadUrl)}">Download Study Pack PDF</a></p>` : ""}
  <p>Date ${escapeHtml(receipt.date)}</p>
  <p>Email ${escapeHtml(receipt.emailMasked ?? "Not provided")}</p>
  ${invoiceLinks}
</article>`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function handleReceipt(
  request: Request,
  env: WorkerBindings,
  store: OrderStore,
  stripe: StripeCheckoutClient,
): Promise<Response> {
  const limited = consumeRateLimit(
    `receipt:${clientIp(request)}`,
    RECEIPT_RATE_LIMIT.limit,
    RECEIPT_RATE_LIMIT.windowMs,
  );
  if (!limited.ok) {
    return jsonResponse({ error: "Too many receipt requests", code: "rate_limited" }, 429);
  }

  const sessionId = readCheckoutSessionId(new URL(request.url).searchParams.get("session_id"));
  if (!sessionId) {
    return jsonResponse({ error: "Invalid Checkout Session id", code: "invalid_session_id" }, 400);
  }

  let session: CheckoutSessionSnapshot;
  try {
    session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ["invoice"] });
  } catch {
    return jsonResponse({ error: "Receipt not found", code: "receipt_not_found" }, 404);
  }

  const allowlist = parseAllowlist(env);
  const priceId = session.metadata?.price_id ?? "";
  const price = allowlist.get(priceId);
  let order = await store.getByStripeSessionId(sessionId);
  if (!price && !order) {
    return jsonResponse({ error: "Receipt not found", code: "receipt_not_found" }, 404);
  }

  if (!checkoutPaymentAllowsAccess(session)) {
    return jsonResponse({ error: "Payment is not complete", code: "payment_incomplete" }, 409);
  }

  order = (await ensurePaidOrderFromSession({ env, store, session })) ?? order;
  const receipt = buildReceiptView({
    session,
    itemName: price?.name ?? "Late Watch Defense™ Study Pack",
    orderNumber: order?.id ?? session.client_reference_id,
  });
  if (order?.status === "paid") {
    const download = await issueDownloadLink({ env, request, sessionId });
    receipt.downloadUrl = download?.url ?? null;
    receipt.downloadExpiresAt = download?.expiresAt ?? null;
  }
  return jsonResponse({ receipt });
}

export function sessionCustomerId(session: CheckoutSessionSnapshot): string | null {
  return customerId(session);
}
