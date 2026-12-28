import { describe, expect, it } from 'vitest';
import {
  INTEL_APP_ID,
  TEST_LICENSE_KEY,
  TEST_LICENSE_SECRET,
  baseEnv,
  createMemoryD1,
  dispatch,
  expectSecurityHeaders,
  readJson,
  sampleOrder,
} from './helpers';

describe('POST /api/storefront/license/verify', () => {
  it('requires appId plus licenseKey or checkoutSessionId', async () => {
    const missingApp = await dispatch('/api/storefront/license/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: TEST_LICENSE_KEY }),
    });
    expect(missingApp.status).toBe(400);
    await expect(missingApp.json()).resolves.toMatchObject({
      valid: false,
      code: 'invalid_app_id',
    });

    const missingLookup = await dispatch('/api/storefront/license/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: INTEL_APP_ID }),
    });
    expect(missingLookup.status).toBe(400);
    await expect(missingLookup.json()).resolves.toMatchObject({
      valid: false,
      code: 'missing_license_lookup',
    });
  });

  it('returns structured 503 when D1 is unbound', async () => {
    const response = await dispatch('/api/storefront/license/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: INTEL_APP_ID, checkoutSessionId: 'cs_test_123' }),
    });
    expect(response.status).toBe(503);
    expectSecurityHeaders(response);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toMatchObject({
      valid: false,
      code: 'license_unconfigured',
      d1Bound: false,
    });
  });

  it('returns valid true and the exact success schema for an active webhook-verified row', async () => {
    const response = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: INTEL_APP_ID, licenseKey: TEST_LICENSE_KEY }),
      },
      baseEnv({
        LICENSE_SIGNING_SECRET: TEST_LICENSE_SECRET,
        DB: createMemoryD1(sampleOrder()),
      }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = await readJson<{
      valid: boolean;
      status: string;
      appId: string;
      plan: string;
      licenseKey: string;
      checkoutSessionId: string;
      expiresAt: string | null;
      issuedAt: string;
      entitlement: {
        alg: string;
        issuedAt: string;
        expiresAt: string | null;
        plan: string;
        appId: string;
        licenseKey: string;
        status: string;
        payload: string;
        signature: string;
      } | null;
    }>(response);

    expect(body).toMatchObject({
      valid: true,
      status: 'active',
      appId: INTEL_APP_ID,
      plan: 'lifetime',
      licenseKey: TEST_LICENSE_KEY,
      checkoutSessionId: 'cs_test_paid',
      expiresAt: null,
    });
    expect(body.issuedAt).toBeTruthy();
    expect(body.entitlement).toMatchObject({
      alg: 'HMAC-SHA256',
      appId: INTEL_APP_ID,
      plan: 'lifetime',
      licenseKey: TEST_LICENSE_KEY,
      status: 'active',
      expiresAt: null,
    });
    expect(body.entitlement?.payload).toBeTruthy();
    expect(body.entitlement?.signature).toBeTruthy();
  });

  it('returns the same active license when looking up a settled checkoutSessionId', async () => {
    const response = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: INTEL_APP_ID, checkoutSessionId: 'cs_test_paid' }),
      },
      baseEnv({
        LICENSE_SIGNING_SECRET: TEST_LICENSE_SECRET,
        DB: createMemoryD1(sampleOrder()),
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      valid: true,
      licenseKey: TEST_LICENSE_KEY,
    });
  });

  it('does not mint a license for an unverified or unknown checkoutSessionId', async () => {
    const db = createMemoryD1(null);
    const response = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: INTEL_APP_ID, checkoutSessionId: 'cs_test_unknown' }),
      },
      baseEnv({
        LICENSE_SIGNING_SECRET: TEST_LICENSE_SECRET,
        DB: db,
      }),
    );
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({
      valid: false,
      status: 'pending',
      code: 'license_pending',
      appId: INTEL_APP_ID,
      checkoutSessionId: 'cs_test_unknown',
    });
    expect(db.state.orders).toHaveLength(0);
  });

  it('rejects refunded and revoked licenses', async () => {
    const refunded = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: INTEL_APP_ID, licenseKey: TEST_LICENSE_KEY }),
      },
      baseEnv({
        DB: createMemoryD1(sampleOrder({ status: 'refunded' })),
      }),
    );
    expect(refunded.status).toBe(403);
    await expect(refunded.json()).resolves.toMatchObject({
      valid: false,
      status: 'refunded',
      code: 'license_inactive',
    });

    const revoked = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appId: INTEL_APP_ID,
          checkoutSessionId: 'cs_test_paid',
        }),
      },
      baseEnv({
        DB: createMemoryD1(sampleOrder({ status: 'revoked' })),
      }),
    );
    expect(revoked.status).toBe(403);
    await expect(revoked.json()).resolves.toMatchObject({
      valid: false,
      status: 'revoked',
      code: 'license_inactive',
    });
  });

  it('rejects expired active rows and unknown license keys', async () => {
    const expired = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appId: INTEL_APP_ID, licenseKey: TEST_LICENSE_KEY }),
      },
      baseEnv({
        DB: createMemoryD1(
          sampleOrder({
            plan: 'monthly',
            expires_at: '2020-01-01T00:00:00.000Z',
          }),
        ),
      }),
    );
    expect(expired.status).toBe(403);
    await expect(expired.json()).resolves.toMatchObject({
      valid: false,
      status: 'expired',
      code: 'license_expired',
    });

    const missing = await dispatch(
      '/api/storefront/license/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appId: INTEL_APP_ID,
          licenseKey: 'LWD-INTEL-FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF',
        }),
      },
      baseEnv({ DB: createMemoryD1(null) }),
    );
    expect(missing.status).toBe(404);
    await expect(missing.json()).resolves.toMatchObject({
      valid: false,
      status: 'not_found',
      code: 'license_not_found',
    });
  });
});
