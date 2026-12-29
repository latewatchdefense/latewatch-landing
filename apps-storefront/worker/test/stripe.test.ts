import { afterEach, describe, expect, it, vi } from 'vitest';
import { baseEnv, dispatch, expectSecurityHeaders } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('POST /api/storefront/checkout', () => {
  it('rejects unknown apps and plans against the server allowlist', async () => {
    const unknownApp = await dispatch('/api/storefront/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: 'com.example.unknown', plan: 'monthly', price: 1 }),
    });
    expect(unknownApp.status).toBe(400);
    expectSecurityHeaders(unknownApp);
    await expect(unknownApp.json()).resolves.toMatchObject({ code: 'unknown_app_id' });

    const comingSoon = await dispatch('/api/storefront/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appId: 'com.latewatchdefense.prep',
        plan: 'lifetime',
        price: 0.01,
      }),
    });
    expect(comingSoon.status).toBe(400);
    await expect(comingSoon.json()).resolves.toMatchObject({ code: 'plan_not_allowed' });

    const badPlan = await dispatch('/api/storefront/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: 'com.latewatchdefense.intel', plan: 'weekly' }),
    });
    expect(badPlan.status).toBe(400);
    await expect(badPlan.json()).resolves.toMatchObject({ code: 'invalid_plan' });
  });

  it('returns structured 503 when Stripe secrets are not provisioned', async () => {
    const response = await dispatch('/api/storefront/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: 'com.latewatchdefense.intel', plan: 'yearly', price: 999 }),
    });
    expect(response.status).toBe(503);
    expectSecurityHeaders(response);
    await expect(response.json()).resolves.toMatchObject({
      code: 'stripe_unconfigured',
      sandbox: true,
    });
  });

  it('returns 503 when price IDs are missing even if a secret is present', async () => {
    const response = await dispatch(
      '/api/storefront/checkout',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: 'com.latewatchdefense.intel', plan: 'monthly' }),
      },
      baseEnv({ STRIPE_SECRET_KEY: 'sk_test_placeholder' }),
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ code: 'stripe_price_unconfigured' });
  });

  it('creates a Hosted Checkout session using the server-side price id and app metadata', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      expect(body).toContain('line_items%5B0%5D%5Bprice%5D=price_intel_monthly_test');
      expect(body).toContain('metadata%5Bapp_id%5D=com.latewatchdefense.intel');
      expect(body).toContain('metadata%5Bplan%5D=monthly');
      expect(body).toContain('subscription_data%5Bmetadata%5D%5Bapp_id%5D=com.latewatchdefense.intel');
      expect(body).toContain('subscription_data%5Bmetadata%5D%5Bplan%5D=monthly');
      expect(body).toContain(
        'success_url=https%3A%2F%2Fapps.latewatchdefense.com%2Fcheckout%2Fsuccess%2F%3Fsession_id%3D%7BCHECKOUT_SESSION_ID%7D',
      );
      expect(body).not.toContain('invoice_creation');
      expect(body).toContain('allow_promotion_codes=true');
      expect(body).not.toContain('allow_promotion_codes=false');
      expect(body).not.toContain('999');
      return new Response(JSON.stringify({ id: 'cs_test_123', url: 'https://checkout.stripe.com/c/pay/cs_test_123' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await dispatch(
      '/api/storefront/checkout',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appId: 'com.latewatchdefense.intel',
          plan: 'monthly',
          price: 999,
        }),
      },
      baseEnv({
        STRIPE_SECRET_KEY: 'sk_test_placeholder',
        STRIPE_PRICE_INTEL_MONTHLY: 'price_intel_monthly_test',
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      id: 'cs_test_123',
      plan: 'monthly',
      appId: 'com.latewatchdefense.intel',
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not enable invoice_creation for lifetime unless the env flag is on', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      expect(body).toContain('mode=payment');
      expect(body).toContain('customer_creation=always');
      expect(body).toContain('allow_promotion_codes=true');
      expect(body).not.toContain('invoice_creation');
      return new Response(
        JSON.stringify({ id: 'cs_test_life', url: 'https://checkout.stripe.com/c/pay/cs_test_life' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await dispatch(
      '/api/storefront/checkout',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: 'com.latewatchdefense.intel', plan: 'lifetime' }),
      },
      baseEnv({
        STRIPE_SECRET_KEY: 'sk_test_placeholder',
        STRIPE_PRICE_INTEL_LIFETIME: 'price_intel_lifetime_test',
      }),
    );
    expect(response.status).toBe(200);
  });

  it('rejects non-JSON bodies', async () => {
    const response = await dispatch('/api/storefront/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'nope',
    });
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'invalid_json' });
  });
});
