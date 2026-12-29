import { jsonResponse } from './headers';
import { getOrderByCheckoutSessionId } from './orders';
import { consumeRateLimit, clientIp, RECEIPT_RATE_LIMIT } from './rate-limit';
import { readCheckoutSessionId } from './session-id';
import { stripeKeyMatchesMode, stripeMode } from './stripe';
import type { StorefrontEnv } from './env';

const INTEL_APP_ID = 'com.latewatchdefense.intel';
const STRIPE_INVOICE_HOSTS = new Set(['invoice.stripe.com', 'pay.stripe.com']);

export interface ReceiptView {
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
  licenseKey: string | null;
  invoiceUrl: string | null;
  invoicePdfUrl: string | null;
  canManageBilling: boolean;
}

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const trimmed = email.trim();
  const at = trimmed.indexOf('@');
  if (at <= 0 || at === trimmed.length - 1) return null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  const visible = local.slice(0, 1);
  return `${visible}***@${domain}`;
}

export function formatMoney(amountCents: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency.toUpperCase(),
    }).format(amountCents / 100);
  } catch {
    return `${(amountCents / 100).toFixed(2)} ${currency.toUpperCase()}`;
  }
}

export function safeStripeInvoiceUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    if (!STRIPE_INVOICE_HOSTS.has(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function planLabel(plan: string): string {
  if (plan === 'monthly') return 'Monthly subscription';
  if (plan === 'yearly') return 'Yearly subscription';
  if (plan === 'lifetime') return 'Lifetime unlock';
  return plan;
}

export function itemName(plan: string): string {
  return `Late Watch Intel™ Pro · ${planLabel(plan)}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function nestedId(value: unknown): string | null {
  if (typeof value === 'string' && value.trim() !== '') return value;
  const record = asRecord(value);
  return record ? asString(record.id) : null;
}

export function buildReceiptView(options: {
  session: Record<string, unknown>;
  licenseKey?: string | null;
  orderNumber?: string | null;
}): ReceiptView | null {
  const sessionId = asString(options.session.id);
  if (!sessionId) return null;

  const metadata = asRecord(options.session.metadata) ?? {};
  const plan = asString(metadata.plan) ?? 'unknown';
  const amountCents = asNumber(options.session.amount_total) ?? 0;
  const totalDetails = asRecord(options.session.total_details);
  const amountDiscountCents = asNumber(totalDetails?.amount_discount) ?? 0;
  const currency = asString(options.session.currency) ?? 'usd';
  const created = asNumber(options.session.created);
  const customerDetails = asRecord(options.session.customer_details);
  const email =
    asString(customerDetails?.email) ?? asString(options.session.customer_email) ?? null;
  const invoice = asRecord(options.session.invoice);
  const invoiceUrl = safeStripeInvoiceUrl(invoice?.hosted_invoice_url);
  const invoicePdfUrl = safeStripeInvoiceUrl(invoice?.invoice_pdf);
  const customerId = nestedId(options.session.customer);

  return {
    orderNumber: options.orderNumber || sessionId,
    item: itemName(plan),
    plan,
    amountPaid: formatMoney(amountCents, currency),
    amountCents,
    amountDiscount: amountDiscountCents > 0 ? formatMoney(amountDiscountCents, currency) : null,
    amountDiscountCents,
    currency,
    date: created ? new Date(created * 1000).toISOString() : new Date().toISOString(),
    emailMasked: maskEmail(email),
    sessionId,
    licenseKey: options.licenseKey ?? null,
    invoiceUrl,
    invoicePdfUrl,
    canManageBilling: Boolean(customerId),
  };
}

export function renderReceiptHtml(receipt: ReceiptView): string {
  const invoiceLinks = [
    receipt.invoiceUrl
      ? `<p><a href="${escapeHtml(receipt.invoiceUrl)}">View Stripe invoice</a></p>`
      : '',
    receipt.invoicePdfUrl
      ? `<p><a href="${escapeHtml(receipt.invoicePdfUrl)}">Download invoice PDF</a></p>`
      : '',
  ].join('');

  return `<article class="receipt">
  <h1>Thank you for your order</h1>
  <p>Order number <strong>${escapeHtml(receipt.orderNumber)}</strong></p>
  <p>${escapeHtml(receipt.item)}</p>
  <p>Amount paid <strong>${escapeHtml(receipt.amountPaid)}</strong></p>
  ${receipt.amountDiscount ? `<p>Discount ${escapeHtml(receipt.amountDiscount)}</p>` : ''}
  <p>Date ${escapeHtml(receipt.date)}</p>
  <p>Email ${escapeHtml(receipt.emailMasked ?? 'Not provided')}</p>
  ${invoiceLinks}
</article>`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function retrieveCheckoutSession(
  secretKey: string,
  sessionId: string,
): Promise<Record<string, unknown>> {
  const url = new URL(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`);
  url.searchParams.append('expand[]', 'invoice');
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${secretKey}` },
  });
  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    const error = asRecord(payload.error);
    throw new Error(asString(error?.message) || 'Unable to retrieve Checkout Session');
  }
  return payload;
}

export async function handleReceipt(request: Request, env: StorefrontEnv): Promise<Response> {
  const limited = consumeRateLimit(
    `receipt:${clientIp(request)}`,
    RECEIPT_RATE_LIMIT.limit,
    RECEIPT_RATE_LIMIT.windowMs,
  );
  if (!limited.ok) {
    return jsonResponse(
      { error: 'Too many receipt requests', code: 'rate_limited' },
      429,
      { 'Retry-After': String(limited.retryAfterSec) },
    );
  }

  const sessionId = readCheckoutSessionId(new URL(request.url).searchParams.get('session_id'));
  if (!sessionId) {
    return jsonResponse({ error: 'Invalid Checkout Session id', code: 'invalid_session_id' }, 400);
  }

  const secret = env.STRIPE_SECRET_KEY?.trim();
  if (!secret) {
    return jsonResponse({ error: 'Stripe is not provisioned yet', code: 'stripe_unconfigured' }, 503);
  }
  const mode = stripeMode(env);
  if (!stripeKeyMatchesMode(secret, mode)) {
    return jsonResponse({ error: 'Stripe secret does not match STRIPE_MODE', code: 'stripe_mode_mismatch' }, 503);
  }

  let session: Record<string, unknown>;
  try {
    session = await retrieveCheckoutSession(secret, sessionId);
  } catch {
    return jsonResponse({ error: 'Receipt not found', code: 'receipt_not_found' }, 404);
  }

  const metadata = asRecord(session.metadata) ?? {};
  if (asString(metadata.app_id) !== INTEL_APP_ID) {
    return jsonResponse({ error: 'Receipt not found', code: 'receipt_not_found' }, 404);
  }

  const paymentStatus = asString(session.payment_status);
  const status = asString(session.status);
  if (paymentStatus !== 'paid' && status !== 'complete') {
    return jsonResponse({ error: 'Payment is not complete', code: 'payment_incomplete' }, 409);
  }

  const order = env.DB ? await getOrderByCheckoutSessionId(env.DB, sessionId) : null;
  const receipt = buildReceiptView({
    session,
    licenseKey: order?.license_key ?? null,
    orderNumber: order?.id ?? sessionId,
  });
  if (!receipt) {
    return jsonResponse({ error: 'Receipt not found', code: 'receipt_not_found' }, 404);
  }

  return jsonResponse({ receipt });
}
