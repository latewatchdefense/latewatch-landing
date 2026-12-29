import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_SANDBOX_PRICE_ID, INTEGRATION_IDENTIFIER } from "../src/config";
import { sha256Hex } from "../src/crypto";
import type { MemoryOrderStore } from "../src/store/memory";
import {
  checkoutEvent,
  checkoutRequest,
  createMockStripe,
  dispatch,
  extractTokenFromSuccessUrl,
  TEST_ORIGIN,
  testEnv,
  webhookRequest,
} from "./helpers";
import { createMemoryStore } from "./sqlite";

describe("stripe checkout worker", () => {
  let store: MemoryOrderStore;
  let mock: ReturnType<typeof createMockStripe>;

  beforeEach(() => {
    store = createMemoryStore().store;
    mock = createMockStripe();
  });

  it("creates a hosted checkout session, fulfills the webhook, and shows paid on return", async () => {
    const checkout = await dispatch(
      store,
      mock.stripe,
      checkoutRequest({ idempotencyKey: "idem-happy" }),
    );
    expect(checkout.status).toBe(303);
    const location = checkout.headers.get("Location");
    expect(location).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect(checkout.headers.get("Cache-Control")).toBe("no-store");

    expect(mock.createCalls).toHaveLength(1);
    const params = mock.createCalls[0]?.params ?? {};
    expect(params.ui_mode).toBe("hosted_page");
    expect(params.mode).toBe("payment");
    expect(params.integration_identifier).toBe(INTEGRATION_IDENTIFIER);
    expect(params).not.toHaveProperty("payment_method_types");
    expect(params.automatic_tax).toEqual({ enabled: false });
    expect(params.customer_creation).toBe("always");
    expect(params.allow_promotion_codes).toBe(true);
    expect(params).not.toHaveProperty("invoice_creation");
    expect(String(params.success_url)).toContain("/checkout/success/?session_id={CHECKOUT_SESSION_ID}");
    expect(mock.createCalls[0]?.idempotencyKey).toBe("checkout:idem-happy");

    const order = await store.getByIdempotencyKey("idem-happy");
    expect(order?.status).toBe("checkout_created");
    expect(order?.stripeSessionId).toBe("cs_test_1");
    expect(order?.lookupTokenHash).toHaveLength(64);

    const token = extractTokenFromSuccessUrl(String(params.success_url));
    expect(await sha256Hex(token)).toBe(order?.lookupTokenHash);
    expect(String(params.success_url)).toBe(
      `${TEST_ORIGIN}/checkout/success/?session_id={CHECKOUT_SESSION_ID}&token=${encodeURIComponent(token)}`,
    );

    const session = mock.sessions.get("cs_test_1");
    if (!session) throw new Error("missing session");
    session.payment_status = "paid";
    session.status = "complete";

    const webhook = await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_happy_1",
          type: "checkout.session.completed",
          created: 1_700_000_100,
          sessionId: "cs_test_1",
          orderId: order!.id,
        }),
      ),
    );
    expect(webhook.status).toBe(200);
    expect(await webhook.json()).toEqual({ received: true });

    const paid = await store.getById(order!.id);
    expect(paid?.status).toBe("paid");
    expect(paid?.fulfilledAt).toBeTruthy();

    const returned = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/checkout/return?token=${encodeURIComponent(token)}`),
    );
    expect(returned.status).toBe(200);
    expect(returned.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(returned.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(returned.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(returned.headers.get("Cache-Control")).toBe("no-store");
    const html = await returned.text();
    expect(html).toContain("Payment confirmed");
    expect(html).toContain("paid");
    expect(html).toContain("Late Watch Defense™");
    expect(html).not.toContain("Late Watch Defense®");

    const status = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/checkout/status?token=${encodeURIComponent(token)}`),
    );
    expect(status.status).toBe(200);
    expect(await status.json()).toMatchObject({ status: "paid", confirmed: true });
  });

  it("reuses an open Checkout Session for a retried idempotency key", async () => {
    const first = await dispatch(
      store,
      mock.stripe,
      checkoutRequest({ idempotencyKey: "idem-retry", acceptJson: true }),
    );
    expect(first.status).toBe(200);
    const firstBody = (await first.json()) as { url: string; orderId: string };

    const second = await dispatch(
      store,
      mock.stripe,
      checkoutRequest({ idempotencyKey: "idem-retry", acceptJson: true }),
    );
    expect(second.status).toBe(200);
    const secondBody = (await second.json()) as { url: string; orderId: string };
    expect(secondBody.orderId).toBe(firstBody.orderId);
    expect(secondBody.url).toBe(firstBody.url);
    expect(mock.createCalls).toHaveLength(1);
  });

  it("returns 409 when the same idempotency key is retried after payment", async () => {
    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-paid" }));
    const order = await store.getByIdempotencyKey("idem-paid");
    const session = mock.sessions.get("cs_test_1");
    if (!order || !session) throw new Error("missing order");
    session.payment_status = "paid";
    session.status = "complete";
    await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_paid_retry",
          type: "checkout.session.completed",
          created: 1_700_000_200,
          sessionId: session.id,
          orderId: order.id,
        }),
      ),
    );

    const retry = await dispatch(
      store,
      mock.stripe,
      checkoutRequest({ idempotencyKey: "idem-paid", acceptJson: true }),
    );
    expect(retry.status).toBe(409);
    expect(await retry.json()).toMatchObject({ status: "paid", orderId: order.id });
    expect(mock.createCalls).toHaveLength(1);
  });

  it("deduplicates a webhook event id without mutating state twice", async () => {
    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-dup" }));
    const order = await store.getByIdempotencyKey("idem-dup");
    const session = mock.sessions.get("cs_test_1");
    if (!order || !session) throw new Error("missing order");
    session.payment_status = "paid";
    session.status = "complete";

    const event = checkoutEvent({
      id: "evt_dup_1",
      type: "checkout.session.completed",
      created: 1_700_000_300,
      sessionId: session.id,
      orderId: order.id,
    });
    const first = await dispatch(store, mock.stripe, await webhookRequest(event));
    const paid = await store.getById(order.id);
    const second = await dispatch(store, mock.stripe, await webhookRequest(event));
    expect(first.status).toBe(200);
    expect(await second.json()).toEqual({ received: true, duplicate: true });
    const after = await store.getById(order.id);
    expect(after?.status).toBe("paid");
    expect(after?.updatedAt).toBe(paid?.updatedAt);
    expect(after?.fulfilledAt).toBe(paid?.fulfilledAt);
  });

  it("does not regress paid when an older expired or failed event arrives later", async () => {
    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-stale" }));
    const order = await store.getByIdempotencyKey("idem-stale");
    const session = mock.sessions.get("cs_test_1");
    if (!order || !session) throw new Error("missing order");
    session.payment_status = "paid";
    session.status = "complete";

    await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_paid_newer",
          type: "checkout.session.completed",
          created: 1_700_000_500,
          sessionId: session.id,
          orderId: order.id,
        }),
      ),
    );

    await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_expired_older",
          type: "checkout.session.expired",
          created: 1_700_000_400,
          sessionId: session.id,
          orderId: order.id,
        }),
      ),
    );
    await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_failed_older",
          type: "checkout.session.async_payment_failed",
          created: 1_700_000_450,
          sessionId: session.id,
          orderId: order.id,
        }),
      ),
    );

    const latest = await store.getById(order.id);
    expect(latest?.status).toBe("paid");
    expect(latest?.lastStripeEventCreated).toBe(1_700_000_500);
  });

  it("fulfills a webhook that arrives before checkout saves the session id", async () => {
    let releaseCreate: (() => void) | undefined;
    const createGate = new Promise<void>((resolve) => {
      releaseCreate = resolve;
    });
    const originalCreate = mock.stripe.checkout.sessions.create.bind(mock.stripe.checkout.sessions);
    mock.stripe.checkout.sessions.create = async (params, options) => {
      await createGate;
      return originalCreate(params, options);
    };

    const checkoutPromise = dispatch(
      store,
      mock.stripe,
      checkoutRequest({ idempotencyKey: "idem-race" }),
    );

    let pending = await store.getByIdempotencyKey("idem-race");
    for (let i = 0; i < 50 && !pending; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
      pending = await store.getByIdempotencyKey("idem-race");
    }
    expect(pending?.status).toBe("pending");
    expect(pending?.stripeSessionId).toBeNull();

    mock.sessions.set("cs_test_race", {
      id: "cs_test_race",
      url: "https://checkout.stripe.com/c/pay/cs_test_race",
      status: "complete",
      payment_status: "paid",
      currency: "usd",
      amount_total: 1900,
      amount_subtotal: 1900,
      client_reference_id: pending!.id,
      metadata: { order_id: pending!.id, price_id: DEFAULT_SANDBOX_PRICE_ID },
      payment_intent: "pi_test_race",
    });

    const webhook = await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_race_1",
          type: "checkout.session.completed",
          created: 1_700_000_600,
          sessionId: "cs_test_race",
          orderId: pending!.id,
        }),
      ),
    );
    expect(webhook.status).toBe(200);
    expect((await store.getById(pending!.id))?.status).toBe("paid");

    releaseCreate?.();
    const checkout = await checkoutPromise;
    expect(checkout.status).toBe(409);
    const latest = await store.getById(pending!.id);
    expect(latest?.status).toBe("paid");
    expect(latest?.status).not.toBe("checkout_created");
  });

  it("rejects invalid webhook signatures, unknown prices, missing tokens, mismatches, and unpaid completion", async () => {
    const unknown = await dispatch(
      store,
      mock.stripe,
      checkoutRequest({ priceId: "price_not_allowed", idempotencyKey: "idem-bad-price" }),
    );
    expect(unknown.status).toBe(400);

    const missingSig = await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_nosig",
          type: "checkout.session.completed",
          created: 1,
          sessionId: "cs_missing",
          orderId: "order_missing",
        }),
        { signature: null },
      ),
    );
    expect(missingSig.status).toBe(400);

    const badSig = await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_badsig",
          type: "checkout.session.completed",
          created: 1,
          sessionId: "cs_missing",
          orderId: "order_missing",
        }),
        { signature: "t=1,v1=deadbeef" },
      ),
    );
    expect(badSig.status).toBe(400);

    const missingToken = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/checkout/return`),
    );
    expect(missingToken.status).toBe(404);
    const badToken = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/checkout/status?token=not-a-real-token`),
    );
    expect(badToken.status).toBe(404);
    const sessionIdOnly = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/checkout/return?session_id=cs_test_1`),
    );
    expect(sessionIdOnly.status).toBe(404);

    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-mismatch" }));
    const mismatchOrder = await store.getByIdempotencyKey("idem-mismatch");
    const mismatchSession = mock.sessions.get("cs_test_1");
    if (!mismatchOrder || !mismatchSession) throw new Error("missing mismatch order");
    mismatchSession.payment_status = "paid";
    mismatchSession.status = "complete";
    mismatchSession.amount_total = 500;
    await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_mismatch",
          type: "checkout.session.completed",
          created: 1_700_000_700,
          sessionId: mismatchSession.id,
          orderId: mismatchOrder.id,
        }),
      ),
    );
    expect((await store.getById(mismatchOrder.id))?.status).toBe("amount_mismatch");
    expect((await store.getById(mismatchOrder.id))?.fulfilledAt).toBeNull();

    mock = createMockStripe();
    store = createMemoryStore().store;
    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-discount" }));
    const discountOrder = await store.getByIdempotencyKey("idem-discount");
    const discountSession = mock.sessions.get("cs_test_1");
    if (!discountOrder || !discountSession) throw new Error("missing discount order");
    discountSession.payment_status = "paid";
    discountSession.status = "complete";
    discountSession.amount_subtotal = 1900;
    discountSession.amount_total = 1500;
    discountSession.total_details = { amount_discount: 400 };
    await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_discount",
          type: "checkout.session.completed",
          created: 1_700_000_800,
          sessionId: discountSession.id,
          orderId: discountOrder.id,
        }),
      ),
    );
    expect((await store.getById(discountOrder.id))?.status).toBe("paid");

    mock = createMockStripe();
    store = createMemoryStore().store;
    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-unpaid" }));
    const unpaidOrder = await store.getByIdempotencyKey("idem-unpaid");
    const unpaidSession = mock.sessions.get("cs_test_1");
    if (!unpaidOrder || !unpaidSession) throw new Error("missing unpaid order");
    unpaidSession.payment_status = "unpaid";
    unpaidSession.status = "complete";
    await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_unpaid_completed",
          type: "checkout.session.completed",
          created: 1_700_000_800,
          sessionId: unpaidSession.id,
          orderId: unpaidOrder.id,
        }),
      ),
    );
    expect((await store.getById(unpaidOrder.id))?.status).toBe("checkout_created");

    unpaidSession.payment_status = "paid";
    await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_async_paid",
          type: "checkout.session.async_payment_succeeded",
          created: 1_700_000_900,
          sessionId: unpaidSession.id,
          orderId: unpaidOrder.id,
        }),
      ),
    );
    expect((await store.getById(unpaidOrder.id))?.status).toBe("paid");
  });

  it("accepts form-encoded checkout posts and JSON Accept responses", async () => {
    const response = await dispatch(
      store,
      mock.stripe,
      checkoutRequest({ form: true, acceptJson: true, idempotencyKey: "idem-form" }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "checkout_created" });
  });

  it("refuses checkout while direct Study Pack sales are disabled", async () => {
    const response = await dispatch(
      store,
      mock.stripe,
      checkoutRequest({ idempotencyKey: "idem-disabled" }),
      testEnv({ STUDY_PACK_DIRECT_CHECKOUT_ENABLED: "false" }),
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ code: "study_pack_direct_disabled" });
    expect(mock.createCalls).toHaveLength(0);
  });
});
