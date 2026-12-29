import { escapeHtml } from "./http";
import type { OrderStatus, StripeOrder } from "./types";

const STATUS_COPY: Record<OrderStatus, { title: string; detail: string }> = {
  paid: {
    title: "Payment confirmed",
    detail: "Stripe confirmed this payment. Late Watch Defense™ has recorded the order as paid.",
  },
  pending: {
    title: "Payment still confirming",
    detail: "Checkout started, and payment confirmation is still arriving from Stripe.",
  },
  checkout_created: {
    title: "Payment still confirming",
    detail: "Checkout is open or recently completed. Confirmation arrives from the Stripe webhook.",
  },
  async_failed: {
    title: "Payment failed",
    detail: "Stripe reported that this payment did not complete.",
  },
  expired: {
    title: "Checkout expired",
    detail: "This Checkout Session expired before payment completed.",
  },
  amount_mismatch: {
    title: "Order flagged for review",
    detail: "The Stripe amount or currency did not match this order. Fulfillment is on hold.",
  },
};

export function renderStatusPage(options: {
  kind: "return" | "cancel";
  order: StripeOrder;
  downloadUrl?: string | null;
}): string {
  const copy = STATUS_COPY[options.order.status];
  const heading = options.kind === "cancel" && options.order.status !== "paid" ? "Checkout canceled" : copy.title;
  const detail =
    options.kind === "cancel" && options.order.status !== "paid"
      ? `${copy.detail} You can start checkout again from the product page when you are ready.`
      : copy.detail;
  const download = options.downloadUrl
    ? `<p><a href="${escapeHtml(options.downloadUrl)}">Download Study Pack PDF</a></p>`
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(heading)} — Late Watch Defense™</title>
    <style>
      :root { color-scheme: dark; }
      body {
        margin: 0;
        min-height: 100vh;
        font-family: Inter, Segoe UI, Helvetica, Arial, sans-serif;
        background: #06122a;
        color: #f7f9ff;
        display: grid;
        place-items: center;
      }
      main {
        width: min(40rem, calc(100% - 2rem));
        background: #0b1b3b;
        border: 1px solid rgba(247, 249, 255, 0.16);
        padding: 2rem;
      }
      p { line-height: 1.5; color: #a9b4cc; }
      strong { color: #f7f9ff; }
      .status { color: #ff9f1c; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
    </style>
  </head>
  <body>
    <main>
      <p class="status">${escapeHtml(options.order.status)}</p>
      <h1>${escapeHtml(heading)}</h1>
      <p>${escapeHtml(detail)}</p>
      <p>Order <strong>${escapeHtml(options.order.id)}</strong></p>
      ${download}
    </main>
  </body>
</html>`;
}

export function renderNotFoundPage(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Order not found — Late Watch Defense™</title>
  </head>
  <body>
    <main>
      <h1>Order not found</h1>
      <p>This checkout link is missing or invalid.</p>
    </main>
  </body>
</html>`;
}
