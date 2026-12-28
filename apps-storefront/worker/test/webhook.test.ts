import { describe, expect, it } from 'vitest';
import {
  TEST_WEBHOOK_SECRET,
  baseEnv,
  checkoutCompletedEvent,
  createMemoryD1,
  dispatch,
  expectSecurityHeaders,
  readJson,
  sampleOrder,
  signedWebhookRequest,
} from './helpers';

function webhookEnv(db = createMemoryD1()) {
  return {
    env: baseEnv({
      DB: db,
      STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    }),
    db,
  };
}

describe('POST /api/storefront/webhook', () => {
  it('accepts a valid Stripe HMAC-SHA256 signature', async () => {
    const { env, db } = webhookEnv();
    const response = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(checkoutCompletedEvent()),
      env,
    );
    expect(response.status).toBe(200);
    expectSecurityHeaders(response);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({ received: true });
    expect(db.state.orders).toHaveLength(1);
    expect(db.state.orders[0]?.status).toBe('active');
    expect(db.state.orders[0]?.license_key).toMatch(/^LWD-INTEL-[A-F0-9]{32}$/);
    expect(db.state.orders[0]?.customer_email_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(db.state.orders[0])).not.toContain('Buyer@Example.com');
    expect(JSON.stringify(db.state.orders[0])).not.toContain('buyer@example.com');
  });

  it('rejects missing, invalid, and expired signatures with HTTP 400', async () => {
    const { env } = webhookEnv();
    const event = checkoutCompletedEvent();

    const missing = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(event, { signature: null }),
      env,
    );
    expect(missing.status).toBe(400);
    await expect(missing.json()).resolves.toMatchObject({ code: 'invalid_signature' });

    const invalid = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(event, { signature: 't=1,v1=deadbeef' }),
      env,
    );
    expect(invalid.status).toBe(400);
    await expect(invalid.json()).resolves.toMatchObject({ code: 'invalid_signature' });

    const expired = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(event, { timestamp: Math.floor(Date.now() / 1000) - 301 }),
      env,
    );
    expect(expired.status).toBe(400);
    await expect(expired.json()).resolves.toMatchObject({ code: 'invalid_signature' });
  });

  it('does not activate checkout.session.completed unless payment is settled', async () => {
    const { env, db } = webhookEnv();
    const response = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(
        checkoutCompletedEvent({
          data: { object: { payment_status: 'unpaid' } },
        }),
      ),
      env,
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ received: true });
    expect(db.state.orders).toHaveLength(0);
  });

  it('activates async payments and keeps duplicate deliveries idempotent', async () => {
    const { env, db } = webhookEnv();
    const unpaid = checkoutCompletedEvent({
      id: 'evt_checkout_unpaid',
      data: { object: { payment_status: 'unpaid' } },
    });
    await dispatch('/api/storefront/webhook', await signedWebhookRequest(unpaid), env);

    const paid = checkoutCompletedEvent({
      id: 'evt_async_paid',
      type: 'checkout.session.async_payment_succeeded',
    });
    const first = await dispatch('/api/storefront/webhook', await signedWebhookRequest(paid), env);
    expect(first.status).toBe(200);
    expect(db.state.orders).toHaveLength(1);
    const licenseKey = db.state.orders[0]?.license_key;
    expect(licenseKey).toMatch(/^LWD-INTEL-[A-F0-9]{32}$/);

    const duplicate = await dispatch('/api/storefront/webhook', await signedWebhookRequest(paid), env);
    expect(duplicate.status).toBe(200);
    await expect(duplicate.json()).resolves.toEqual({ received: true });
    expect(db.state.orders).toHaveLength(1);
    expect(db.state.orders[0]?.license_key).toBe(licenseKey);

    const replayCompleted = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(
        checkoutCompletedEvent({
          id: 'evt_checkout_completed_replay',
        }),
      ),
      env,
    );
    expect(replayCompleted.status).toBe(200);
    expect(db.state.orders).toHaveLength(1);
    expect(db.state.orders[0]?.license_key).toBe(licenseKey);
  });

  it('updates recurring expiry on invoice.paid and cancels on subscription deletion', async () => {
    const { env, db } = webhookEnv();
    await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(checkoutCompletedEvent()),
      env,
    );

    const periodEnd = 1798761600;
    const invoice = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest({
        id: 'evt_invoice_paid_1',
        type: 'invoice.paid',
        livemode: false,
        data: {
          object: {
            id: 'in_test_1',
            object: 'invoice',
            subscription: 'sub_test_webhook_1',
            customer: 'cus_test_webhook_1',
            period_end: periodEnd,
          },
        },
      }),
      env,
    );
    expect(invoice.status).toBe(200);
    expect(db.state.orders[0]?.status).toBe('active');
    expect(db.state.orders[0]?.expires_at).toBe(new Date(periodEnd * 1000).toISOString());

    const deleted = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest({
        id: 'evt_sub_deleted_1',
        type: 'customer.subscription.deleted',
        data: {
          object: {
            id: 'sub_test_webhook_1',
            object: 'subscription',
            status: 'canceled',
            customer: 'cus_test_webhook_1',
          },
        },
      }),
      env,
    );
    expect(deleted.status).toBe(200);
    expect(db.state.orders[0]?.status).toBe('canceled');
  });

  it('marks refunded and revoked licenses from charge events', async () => {
    const refundDb = createMemoryD1();
    const refundEnv = webhookEnv(refundDb).env;
    await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(checkoutCompletedEvent()),
      refundEnv,
    );
    const refunded = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest({
        id: 'evt_charge_refunded_1',
        type: 'charge.refunded',
        data: {
          object: {
            id: 'ch_test_1',
            object: 'charge',
            payment_intent: 'pi_test_webhook_1',
            customer: 'cus_test_webhook_1',
            refunded: true,
          },
        },
      }),
      refundEnv,
    );
    expect(refunded.status).toBe(200);
    expect(refundDb.state.orders[0]?.status).toBe('refunded');

    const disputeDb = createMemoryD1();
    const disputeEnv = webhookEnv(disputeDb).env;
    await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(checkoutCompletedEvent()),
      disputeEnv,
    );
    const disputed = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest({
        id: 'evt_dispute_1',
        type: 'charge.dispute.created',
        data: {
          object: {
            id: 'dp_test_1',
            object: 'dispute',
            payment_intent: 'pi_test_webhook_1',
            charge: 'ch_test_1',
          },
        },
      }),
      disputeEnv,
    );
    expect(disputed.status).toBe(200);
    expect(disputeDb.state.orders[0]?.status).toBe('revoked');
  });

  it('retries an out-of-order refund until checkout.session.completed creates the order', async () => {
    const { env, db } = webhookEnv();
    const refundEvent = {
      id: 'evt_charge_refunded_early',
      type: 'charge.refunded',
      livemode: false,
      data: {
        object: {
          id: 'ch_test_early',
          object: 'charge',
          payment_intent: 'pi_test_webhook_1',
          customer: 'cus_test_webhook_1',
          refunded: true,
        },
      },
    };

    const early = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(refundEvent),
      env,
    );
    expect(early.status).toBe(500);
    await expect(early.json()).resolves.toMatchObject({ code: 'webhook_error' });
    expect(db.state.orders).toHaveLength(0);
    expect(db.state.events).toHaveLength(0);

    const completed = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(checkoutCompletedEvent()),
      env,
    );
    expect(completed.status).toBe(200);
    expect(db.state.orders).toHaveLength(1);
    expect(db.state.orders[0]?.status).toBe('active');

    const retried = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(refundEvent),
      env,
    );
    expect(retried.status).toBe(200);
    expect(db.state.orders[0]?.status).toBe('refunded');
    expect(db.state.orders[0]?.status).not.toBe('active');
    expect(db.state.events.some((event) => event.event_id === 'evt_charge_refunded_early')).toBe(true);

    const duplicate = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(refundEvent),
      env,
    );
    expect(duplicate.status).toBe(200);
    expect(db.state.orders[0]?.status).toBe('refunded');
  });

  it('never revokes a lifetime license when a separate subscription for the same customer is refunded', async () => {
    const db = createMemoryD1([
      sampleOrder({
        id: 'cs_test_lifetime',
        checkout_session_id: 'cs_test_lifetime',
        payment_intent_id: 'pi_test_lifetime',
        subscription_id: null,
        customer_id: 'cus_shared',
        plan: 'lifetime',
        license_key: 'LWD-INTEL-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        status: 'active',
      }),
      sampleOrder({
        id: 'cs_test_yearly',
        checkout_session_id: 'cs_test_yearly',
        payment_intent_id: 'pi_test_yearly',
        subscription_id: 'sub_test_yearly',
        customer_id: 'cus_shared',
        plan: 'yearly',
        license_key: 'LWD-INTEL-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
        expires_at: '2027-12-28T00:00:00.000Z',
        status: 'active',
      }),
    ]);
    const env = webhookEnv(db).env;

    const refunded = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest({
        id: 'evt_refund_yearly_only',
        type: 'charge.refunded',
        livemode: false,
        data: {
          object: {
            id: 'ch_test_yearly',
            object: 'charge',
            payment_intent: 'pi_test_yearly',
            customer: 'cus_shared',
            refunded: true,
          },
        },
      }),
      env,
    );
    expect(refunded.status).toBe(200);
    expect(db.state.orders.find((row) => row.plan === 'yearly')?.status).toBe('refunded');
    expect(db.state.orders.find((row) => row.plan === 'lifetime')?.status).toBe('active');

    const canceled = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest({
        id: 'evt_cancel_yearly_only',
        type: 'customer.subscription.deleted',
        livemode: false,
        data: {
          object: {
            id: 'sub_test_yearly',
            object: 'subscription',
            status: 'canceled',
            customer: 'cus_shared',
          },
        },
      }),
      env,
    );
    expect(canceled.status).toBe(200);
    expect(db.state.orders.find((row) => row.plan === 'yearly')?.status).toBe('canceled');
    expect(db.state.orders.find((row) => row.plan === 'lifetime')?.status).toBe('active');
  });

  it('updates expiry from Stripe 2025-03-31.basil invoice.parent.subscription_details.subscription', async () => {
    const { env, db } = webhookEnv();
    await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(checkoutCompletedEvent()),
      env,
    );

    const periodEnd = 1798761600;
    const invoice = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest({
        id: 'evt_invoice_paid_basil',
        type: 'invoice.paid',
        livemode: false,
        data: {
          object: {
            id: 'in_test_basil',
            object: 'invoice',
            customer: 'cus_test_webhook_1',
            period_end: periodEnd,
            parent: {
              type: 'subscription_details',
              subscription_details: {
                subscription: 'sub_test_webhook_1',
              },
            },
          },
        },
      }),
      env,
    );
    expect(invoice.status).toBe(200);
    expect(db.state.orders[0]?.status).toBe('active');
    expect(db.state.orders[0]?.expires_at).toBe(new Date(periodEnd * 1000).toISOString());
    expect(db.state.orders[0]?.subscription_id).toBe('sub_test_webhook_1');
  });

  it('rejects livemode mismatches without writing to D1', async () => {
    const testDb = createMemoryD1();
    const liveEnv = baseEnv({
      DB: testDb,
      STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
      STRIPE_MODE: 'live',
    });
    const testEventOnLive = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(checkoutCompletedEvent({ livemode: false })),
      liveEnv,
    );
    expect(testEventOnLive.status).toBe(400);
    await expect(testEventOnLive.json()).resolves.toMatchObject({ code: 'livemode_mismatch' });
    expect(testDb.state.orders).toHaveLength(0);
    expect(testDb.state.events).toHaveLength(0);

    const liveDb = createMemoryD1();
    const testEnv = baseEnv({
      DB: liveDb,
      STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
      STRIPE_MODE: 'test',
    });
    const liveEventOnTest = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest(
        checkoutCompletedEvent({
          livemode: true,
          data: { object: { livemode: true } },
        }),
      ),
      testEnv,
    );
    expect(liveEventOnTest.status).toBe(400);
    await expect(liveEventOnTest.json()).resolves.toMatchObject({ code: 'livemode_mismatch' });
    expect(liveDb.state.orders).toHaveLength(0);
    expect(liveDb.state.events).toHaveLength(0);
  });

  it('returns 200 for verified but unhandled events', async () => {
    const { env, db } = webhookEnv();
    const response = await dispatch(
      '/api/storefront/webhook',
      await signedWebhookRequest({
        id: 'evt_unhandled_1',
        type: 'ping',
        data: { object: { id: 'obj_1' } },
      }),
      env,
    );
    expect(response.status).toBe(200);
    await expect(readJson(response)).resolves.toEqual({ received: true });
    expect(db.state.orders).toHaveLength(0);
    expect(db.state.events).toHaveLength(1);
  });
});
