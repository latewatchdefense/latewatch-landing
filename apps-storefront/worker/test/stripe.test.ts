import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  baseEnv,
  createMemoryD1,
  dispatch,
  expectSecurityHeaders,
  generateP256Pkcs8Pem,
  readJson,
} from './helpers';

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

  it('creates a Hosted Checkout session using the server-side price id', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = String(init?.body ?? '');
      expect(body).toContain('line_items%5B0%5D%5Bprice%5D=price_intel_monthly_test');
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

describe('POST /api/storefront/license/verify', () => {
  it('requires a session_id or license token', async () => {
    const response = await dispatch('/api/storefront/license/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: 'missing_license_lookup' });
  });

  it('returns structured 503 when D1 or the signing key is unbound', async () => {
    const response = await dispatch('/api/storefront/license/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: 'cs_test_123' }),
    });
    expect(response.status).toBe(503);
    expectSecurityHeaders(response);
    await expect(response.json()).resolves.toMatchObject({
      code: 'license_unconfigured',
      d1Bound: false,
      signingKeyBound: false,
    });
  });

  it('returns an ECDSA P-256 unlock token for a completed order', async () => {
    const pem = await generateP256Pkcs8Pem();
    const response = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: 'cs_test_paid' }),
      },
      baseEnv({
        LICENSE_SIGNING_KEY: pem,
        DB: createMemoryD1({
          id: 'ord_1',
          session_id: 'cs_test_paid',
          app_id: 'com.latewatchdefense.intel',
          plan: 'lifetime',
          status: 'paid',
          customer_email: null,
          license_token: null,
          expires_at: null,
          created_at: '2026-12-28T00:00:00.000Z',
          updated_at: '2026-12-28T00:00:00.000Z',
        }),
      }),
    );

    expect(response.status).toBe(200);
    const body = await readJson<{
      ok: boolean;
      unlock: {
        alg: string;
        curve: string;
        appId: string;
        plan: string;
        signature: string;
        issuedAt: string;
        expiresAt: string | null;
      };
    }>(response);
    expect(body.ok).toBe(true);
    expect(body.unlock).toMatchObject({
      alg: 'ECDSA_P256_SHA256',
      curve: 'P-256',
      appId: 'com.latewatchdefense.intel',
      plan: 'lifetime',
    });
    expect(body.unlock.signature).toBeTruthy();
    expect(body.unlock.expiresAt).toBeNull();
  });

  it('sets monthly and yearly unlock expiration from issuedAt', async () => {
    const pem = await generateP256Pkcs8Pem();
    const monthly = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: 'cs_test_monthly' }),
      },
      baseEnv({
        LICENSE_SIGNING_KEY: pem,
        DB: createMemoryD1({
          id: 'ord_monthly',
          session_id: 'cs_test_monthly',
          app_id: 'com.latewatchdefense.intel',
          plan: 'monthly',
          status: 'paid',
          customer_email: null,
          license_token: null,
          expires_at: null,
          created_at: '2026-12-28T00:00:00.000Z',
          updated_at: '2026-12-28T00:00:00.000Z',
        }),
      }),
    );
    const monthlyBody = await readJson<{ unlock: { issuedAt: string; expiresAt: string } }>(monthly);
    expect(Date.parse(monthlyBody.unlock.expiresAt) - Date.parse(monthlyBody.unlock.issuedAt)).toBe(
      30 * 24 * 60 * 60 * 1000,
    );

    const yearly = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: 'cs_test_yearly' }),
      },
      baseEnv({
        LICENSE_SIGNING_KEY: pem,
        DB: createMemoryD1({
          id: 'ord_yearly',
          session_id: 'cs_test_yearly',
          app_id: 'com.latewatchdefense.intel',
          plan: 'yearly',
          status: 'paid',
          customer_email: null,
          license_token: null,
          expires_at: null,
          created_at: '2026-12-28T00:00:00.000Z',
          updated_at: '2026-12-28T00:00:00.000Z',
        }),
      }),
    );
    const yearlyBody = await readJson<{ unlock: { issuedAt: string; expiresAt: string } }>(yearly);
    expect(Date.parse(yearlyBody.unlock.expiresAt) - Date.parse(yearlyBody.unlock.issuedAt)).toBe(
      365 * 24 * 60 * 60 * 1000,
    );
  });

  it('keeps a stored D1 expires_at when it is later than issuedAt', async () => {
    const pem = await generateP256Pkcs8Pem();
    const stored = '2028-01-15T00:00:00.000Z';
    const response = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: 'cs_test_stored_exp' }),
      },
      baseEnv({
        LICENSE_SIGNING_KEY: pem,
        DB: createMemoryD1({
          id: 'ord_stored',
          session_id: 'cs_test_stored_exp',
          app_id: 'com.latewatchdefense.intel',
          plan: 'monthly',
          status: 'paid',
          customer_email: null,
          license_token: null,
          expires_at: stored,
          created_at: '2026-12-28T00:00:00.000Z',
          updated_at: '2026-12-28T00:00:00.000Z',
        }),
      }),
    );
    const body = await readJson<{ unlock: { expiresAt: string } }>(response);
    expect(body.unlock.expiresAt).toBe(stored);
  });

  it('returns 404 when the order is missing', async () => {
    const pem = await generateP256Pkcs8Pem();
    const response = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: 'cs_missing' }),
      },
      baseEnv({
        LICENSE_SIGNING_KEY: pem,
        DB: createMemoryD1(null),
      }),
    );
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ code: 'order_not_found' });
  });
});
