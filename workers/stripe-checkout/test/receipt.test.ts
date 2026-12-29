import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SANDBOX_PRICE_ID } from "../src/config";
import { checkoutPaymentAllowsAccess } from "../src/payment-access";
import { buildReceiptView, maskEmail, renderReceiptHtml } from "../src/receipt";
import { isCheckoutSessionId } from "../src/session-id";
import { resetRateLimitForTests } from "../src/rate-limit";
import type { MemoryOrderStore } from "../src/store/memory";
import {
  checkoutRequest,
  createMockStripe,
  dispatch,
  TEST_ORIGIN,
} from "./helpers";
import { createMemoryStore } from "./sqlite";

describe("Checkout Session id validation", () => {
  it("accepts Stripe Checkout Session ids and rejects other values", () => {
    expect(isCheckoutSessionId("cs_test_1")).toBe(true);
    expect(isCheckoutSessionId("cs_live_abc123XYZ")).toBe(true);
    expect(isCheckoutSessionId("not-a-session")).toBe(false);
    expect(isCheckoutSessionId("cs_test_abc/secret")).toBe(false);
    expect(isCheckoutSessionId(`cs_test_${"a".repeat(80)}`)).toBe(false);
  });
});

describe("receipt rendering", () => {
  it("masks email and omits the raw address from HTML", () => {
    expect(maskEmail("Buyer@Example.com")).toBe("B***@Example.com");
    const view = buildReceiptView({
      session: {
        id: "cs_test_1",
        url: null,
        status: "complete",
        payment_status: "paid",
        currency: "usd",
        amount_total: 1500,
        amount_subtotal: 1900,
        client_reference_id: "order_1",
        metadata: { price_id: DEFAULT_SANDBOX_PRICE_ID },
        payment_intent: "pi_test_1",
        created: 1766880000,
        customer: "cus_test_1",
        customer_details: { email: "Buyer@Example.com" },
        invoice: {
          hosted_invoice_url: "https://invoice.stripe.com/i/acct_test/inv_test",
          invoice_pdf: "https://pay.stripe.com/invoice/acct_test/pdf",
        },
        total_details: { amount_discount: 400 },
      },
      itemName: "Late Watch Defense™ — CompTIA Security+ Study Pack",
      orderNumber: "order_1",
    });
    const html = renderReceiptHtml(view);
    expect(html).toContain("$15.00");
    expect(html).toContain("Discount $4.00");
    expect(view.downloadUrl).toBeNull();
    expect(html).toContain("B***@Example.com");
    expect(html).not.toContain("Buyer@Example.com");
    expect(html).toContain("https://invoice.stripe.com/i/acct_test/inv_test");
  });
});

describe("checkout payment access", () => {
  it("allows paid sessions and zero-amount no_payment_required sessions only", () => {
    expect(checkoutPaymentAllowsAccess({ payment_status: "paid", amount_total: 1900 })).toBe(true);
    expect(checkoutPaymentAllowsAccess({ payment_status: "no_payment_required", amount_total: 0 })).toBe(true);
    expect(checkoutPaymentAllowsAccess({ payment_status: "no_payment_required", amount_total: 1900 })).toBe(false);
    expect(checkoutPaymentAllowsAccess({ payment_status: "unpaid", amount_total: 1900 })).toBe(false);
  });
});

describe("receipt and portal endpoints", () => {
  let store: MemoryOrderStore;
  let mock: ReturnType<typeof createMockStripe>;

  beforeEach(() => {
    store = createMemoryStore().store;
    mock = createMockStripe();
    resetRateLimitForTests();
  });

  it("rejects malformed session ids on the receipt endpoint", async () => {
    const response = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/checkout/receipt?session_id=bad`),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: "invalid_session_id" });
  });

  it("returns a sanitized receipt after payment", async () => {
    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-receipt" }));
    const session = mock.sessions.get("cs_test_1");
    if (!session) throw new Error("missing session");
    session.status = "complete";
    session.payment_status = "paid";
    session.customer = "cus_test_1";
    session.customer_details = { email: "Buyer@Example.com" };
    session.created = 1766880000;
    session.invoice = {
      hosted_invoice_url: "https://invoice.stripe.com/i/acct_test/inv_test",
      invoice_pdf: "https://pay.stripe.com/invoice/acct_test/pdf",
    };

    const response = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/checkout/receipt?session_id=cs_test_1`),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { receipt: { emailMasked: string; amountPaid: string } };
    expect(body.receipt.emailMasked).toBe("B***@Example.com");
    expect(body.receipt.amountPaid).toBe("$19.00");
    expect(JSON.stringify(body)).not.toContain("Buyer@Example.com");
  });

  it("guards the billing portal endpoint", async () => {
    const getResponse = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/billing-portal`),
    );
    expect(getResponse.status).toBe(405);

    const bad = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/billing-portal`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ sessionId: "nope" }),
      }),
    );
    expect(bad.status).toBe(400);

    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-portal" }));
    const unpaid = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/billing-portal`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ sessionId: "cs_test_1" }),
      }),
    );
    expect(unpaid.status).toBe(409);
  });

  it("rejects a complete unpaid receipt and portal session", async () => {
    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-complete-unpaid" }));
    const session = mock.sessions.get("cs_test_1");
    if (!session) throw new Error("missing session");
    session.status = "complete";
    session.payment_status = "unpaid";
    session.customer = "cus_test_1";

    const receipt = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/checkout/receipt?session_id=cs_test_1`),
    );
    expect(receipt.status).toBe(409);

    const portal = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/billing-portal`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ sessionId: "cs_test_1" }),
      }),
    );
    expect(portal.status).toBe(409);
  });

  it("allows receipt and portal access for a zero-amount no_payment_required session", async () => {
    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-free" }));
    const session = mock.sessions.get("cs_test_1");
    if (!session) throw new Error("missing session");
    session.status = "complete";
    session.payment_status = "no_payment_required";
    session.amount_total = 0;
    session.customer = "cus_test_1";
    session.customer_details = { email: "Buyer@Example.com" };

    const receipt = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/checkout/receipt?session_id=cs_test_1`),
    );
    expect(receipt.status).toBe(200);

    const portal = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/billing-portal`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ sessionId: "cs_test_1" }),
      }),
    );
    expect(portal.status).not.toBe(409);
  });
});
