import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetRateLimitForTests } from '../src/rate-limit';
import { baseEnv, dispatch } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetRateLimitForTests();
});

const paidSession = {
  id: 'cs_test_portal01',
  payment_status: 'paid',
  status: 'complete',
  customer: 'cus_test_portal',
  metadata: { app_id: 'com.latewatchdefense.intel', plan: 'monthly' },
};

describe('POST /api/storefront/billing-portal', () => {
  it('rejects GET and malformed session ids', async () => {
    const getResponse = await dispatch('/api/storefront/billing-portal');
    expect(getResponse.status).toBe(405);

    const bad = await dispatch('/api/storefront/billing-portal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sessionId: 'nope' }),
    });
    expect(bad.status).toBe(400);
    await expect(bad.json()).resolves.toMatchObject({ code: 'invalid_session_id' });
  });

  it('returns 503 when Stripe is not configured', async () => {
    const response = await dispatch('/api/storefront/billing-portal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ sessionId: 'cs_test_portal01' }),
    });
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ code: 'stripe_unconfigured' });
  });

  it('creates a portal session for a paid Intel customer', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('/checkout/sessions/')) {
        return new Response(JSON.stringify(paidSession), { status: 200 });
      }
      if (String(url).includes('/billing_portal/sessions')) {
        return new Response(JSON.stringify({ url: 'https://billing.stripe.com/p/session/test' }), {
          status: 200,
        });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await dispatch(
      '/api/storefront/billing-portal',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sessionId: 'cs_test_portal01' }),
      },
      baseEnv({ STRIPE_SECRET_KEY: 'sk_test_placeholder' }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      url: 'https://billing.stripe.com/p/session/test',
    });
  });

  it('refuses unpaid sessions and sessions without a customer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ ...paidSession, payment_status: 'unpaid', status: 'open' }),
            { status: 200 },
          ),
      ),
    );
    const unpaid = await dispatch(
      '/api/storefront/billing-portal',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sessionId: 'cs_test_portal01' }),
      },
      baseEnv({ STRIPE_SECRET_KEY: 'sk_test_placeholder' }),
    );
    expect(unpaid.status).toBe(409);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ ...paidSession, customer: null }), { status: 200 })),
    );
    const missingCustomer = await dispatch(
      '/api/storefront/billing-portal',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sessionId: 'cs_test_portal01' }),
      },
      baseEnv({ STRIPE_SECRET_KEY: 'sk_test_placeholder' }),
    );
    expect(missingCustomer.status).toBe(409);
    await expect(missingCustomer.json()).resolves.toMatchObject({ code: 'customer_missing' });
  });

  it('refuses a complete unpaid session and allows a zero-amount no_payment_required session', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({ ...paidSession, payment_status: 'unpaid', status: 'complete' }),
            { status: 200 },
          ),
      ),
    );
    const unpaidComplete = await dispatch(
      '/api/storefront/billing-portal',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sessionId: 'cs_test_portal01' }),
      },
      baseEnv({ STRIPE_SECRET_KEY: 'sk_test_placeholder' }),
    );
    expect(unpaidComplete.status).toBe(409);

    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('/checkout/sessions/')) {
        return new Response(
          JSON.stringify({
            ...paidSession,
            payment_status: 'no_payment_required',
            amount_total: 0,
          }),
          { status: 200 },
        );
      }
      if (String(url).includes('/billing_portal/sessions')) {
        return new Response(JSON.stringify({ url: 'https://billing.stripe.com/p/session/free' }), {
          status: 200,
        });
      }
      return new Response('not found', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const free = await dispatch(
      '/api/storefront/billing-portal',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sessionId: 'cs_test_portal01' }),
      },
      baseEnv({ STRIPE_SECRET_KEY: 'sk_test_placeholder' }),
    );
    expect(free.status).toBe(200);
  });
});
