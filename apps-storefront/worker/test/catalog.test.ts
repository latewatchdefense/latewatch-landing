import { afterEach, describe, expect, it, vi } from 'vitest';
import { baseEnv, dispatch } from './helpers';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GET /api/storefront/catalog', () => {
  it('returns 503 when Stripe prices are not configured', async () => {
    const response = await dispatch('/api/storefront/catalog');
    expect(response.status).toBe(503);
  });

  it('loads plan amounts from the same Stripe price ids checkout uses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const id = String(url).split('/').pop();
        const amounts: Record<string, { unit_amount: number; interval?: string }> = {
          price_intel_monthly_test: { unit_amount: 299, interval: 'month' },
          price_intel_yearly_test: { unit_amount: 1999, interval: 'year' },
          price_intel_lifetime_test: { unit_amount: 4999 },
        };
        const price = amounts[id ?? ''];
        return new Response(
          JSON.stringify({
            id,
            unit_amount: price.unit_amount,
            currency: 'usd',
            recurring: price.interval ? { interval: price.interval } : null,
          }),
          { status: 200 },
        );
      }),
    );

    const response = await dispatch(
      '/api/storefront/catalog',
      {},
      baseEnv({
        STRIPE_SECRET_KEY: 'sk_test_placeholder',
        STRIPE_PRICE_INTEL_MONTHLY: 'price_intel_monthly_test',
        STRIPE_PRICE_INTEL_YEARLY: 'price_intel_yearly_test',
        STRIPE_PRICE_INTEL_LIFETIME: 'price_intel_lifetime_test',
      }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      plans: Array<{ plan: string; formattedPrice: string; amountCents: number }>;
    };
    expect(body.plans).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ plan: 'monthly', amountCents: 299, formattedPrice: '$2.99/mo' }),
        expect.objectContaining({ plan: 'yearly', amountCents: 1999, formattedPrice: '$19.99/yr' }),
        expect.objectContaining({ plan: 'lifetime', amountCents: 4999, formattedPrice: '$49.99' }),
      ]),
    );
  });
});
