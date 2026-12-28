import { describe, expect, it } from 'vitest';
import { dispatch, expectSecurityHeaders } from './helpers';

describe('worker routing and headers', () => {
  it('returns JSON 404 for unknown paths', async () => {
    const response = await dispatch('/nope');
    expect(response.status).toBe(404);
    expectSecurityHeaders(response);
    await expect(response.json()).resolves.toMatchObject({ code: 'not_found' });
  });

  it('rejects GET on checkout', async () => {
    const response = await dispatch('/api/storefront/checkout');
    expect(response.status).toBe(405);
    expectSecurityHeaders(response);
  });

  it('rejects GET on the Stripe webhook', async () => {
    const response = await dispatch('/api/storefront/webhook');
    expect(response.status).toBe(405);
    expectSecurityHeaders(response);
  });

  it('handles CORS preflight for the storefront origin', async () => {
    const response = await dispatch('/api/storefront/checkout', {
      method: 'OPTIONS',
      headers: { Origin: 'https://apps.latewatchdefense.com' },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe(
      'https://apps.latewatchdefense.com',
    );
    expectSecurityHeaders(response);
  });
});
