import { describe, expect, it } from 'vitest';
import {
  TEST_WEBHOOK_SECRET,
  baseEnv,
  checkoutCompletedEvent,
  createMemoryD1,
  dispatch,
  expectSecurityHeaders,
  readJson,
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
