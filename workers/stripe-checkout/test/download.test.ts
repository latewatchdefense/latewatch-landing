import { beforeEach, describe, expect, it } from "vitest";
import {
  DOWNLOAD_TTL_SECONDS,
  STUDY_PACK_OBJECT_KEY,
  createDownloadGrant,
  verifyDownloadGrant,
} from "../src/download";
import type { MemoryOrderStore } from "../src/store/memory";
import {
  checkoutRequest,
  createMockStripe,
  dispatch,
  TEST_ORIGIN,
  TEST_WEBHOOK_SECRET,
  webhookRequest,
  checkoutEvent,
} from "./helpers";
import { createMemoryStore } from "./sqlite";

function memoryPacks(body = "%PDF-study-pack") {
  return {
    async get(key: string) {
      if (key !== STUDY_PACK_OBJECT_KEY) return null;
      return { body, size: body.length };
    },
  };
}

describe("Study Pack download grants", () => {
  it("accepts a fresh signature and rejects an expired one", async () => {
    const grant = await createDownloadGrant({
      secret: TEST_WEBHOOK_SECRET,
      sessionId: "cs_test_1",
      nowSeconds: 1_700_000_000,
    });
    expect(grant.exp).toBe(1_700_000_000 + DOWNLOAD_TTL_SECONDS);
    await expect(
      verifyDownloadGrant({
        secret: TEST_WEBHOOK_SECRET,
        sessionId: "cs_test_1",
        exp: String(grant.exp),
        sig: grant.sig,
        nowSeconds: 1_700_000_000,
      }),
    ).resolves.toBe(true);
    await expect(
      verifyDownloadGrant({
        secret: TEST_WEBHOOK_SECRET,
        sessionId: "cs_test_1",
        exp: String(grant.exp),
        sig: grant.sig,
        nowSeconds: grant.exp + 1,
      }),
    ).resolves.toBe(false);
  });
});

describe("Study Pack fulfillment and download", () => {
  let store: MemoryOrderStore;
  let mock: ReturnType<typeof createMockStripe>;

  beforeEach(() => {
    store = createMemoryStore().store;
    mock = createMockStripe();
  });

  it("fulfills from the receipt when the webhook is late, then serves the PDF", async () => {
    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-late" }));
    const session = mock.sessions.get("cs_test_1");
    if (!session) throw new Error("missing session");
    session.status = "complete";
    session.payment_status = "paid";

    const receipt = await dispatch(
      store,
      mock.stripe,
      new Request(`${TEST_ORIGIN}/api/checkout/receipt?session_id=cs_test_1`),
      undefined,
      memoryPacks(),
    );
    expect(receipt.status).toBe(200);
    const body = (await receipt.json()) as { receipt: { downloadUrl: string } };
    expect(body.receipt.downloadUrl).toContain("/api/checkout/download?");
    expect((await store.getByStripeSessionId("cs_test_1"))?.status).toBe("paid");

    const download = await dispatch(
      store,
      mock.stripe,
      new Request(body.receipt.downloadUrl),
      undefined,
      memoryPacks(),
    );
    expect(download.status).toBe(200);
    expect(download.headers.get("Content-Type")).toBe("application/pdf");
    expect(await download.text()).toBe("%PDF-study-pack");
  });

  it("rejects an expired download link", async () => {
    await dispatch(store, mock.stripe, checkoutRequest({ idempotencyKey: "idem-exp" }));
    const session = mock.sessions.get("cs_test_1");
    if (!session) throw new Error("missing session");
    session.status = "complete";
    session.payment_status = "paid";
    await dispatch(
      store,
      mock.stripe,
      await webhookRequest(
        checkoutEvent({
          id: "evt_paid_download",
          type: "checkout.session.completed",
          created: 1_700_000_900,
          sessionId: session.id,
          orderId: session.client_reference_id ?? "",
        }),
      ),
    );

    const expired = await dispatch(
      store,
      mock.stripe,
      new Request(
        `${TEST_ORIGIN}/api/checkout/download?session_id=cs_test_1&exp=1&sig=deadbeef`,
      ),
      undefined,
      memoryPacks(),
    );
    expect(expired.status).toBe(403);
  });
});
