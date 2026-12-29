import type { StorefrontEnv } from './env';
import { jsonResponse } from './headers';
import {
  CHECKOUT_PLANS,
  priceIdForPlan,
  stripeKeyMatchesMode,
  stripeMode,
  type CheckoutPlan,
} from './stripe';

const INTEL_APP_ID = 'com.latewatchdefense.intel';

export interface CatalogPlan {
  plan: CheckoutPlan;
  name: string;
  amountCents: number;
  currency: string;
  interval: 'month' | 'year' | null;
  formattedPrice: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function formatPrice(amountCents: number, currency: string, interval: CatalogPlan['interval']): string {
  const money = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
  }).format(amountCents / 100);
  if (interval === 'month') return `${money}/mo`;
  if (interval === 'year') return `${money}/yr`;
  return money;
}

function planName(plan: CheckoutPlan): string {
  if (plan === 'monthly') return 'Late Watch Intel™ Pro · Monthly';
  if (plan === 'yearly') return 'Late Watch Intel™ Pro · Yearly';
  return 'Late Watch Intel™ Pro · Lifetime';
}

async function retrievePrice(secretKey: string, priceId: string): Promise<Record<string, unknown>> {
  const response = await fetch(`https://api.stripe.com/v1/prices/${encodeURIComponent(priceId)}`, {
    headers: { Authorization: `Bearer ${secretKey}` },
  });
  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error('Unable to retrieve Stripe price');
  }
  return payload;
}

export async function loadCatalog(env: StorefrontEnv): Promise<CatalogPlan[]> {
  const secret = env.STRIPE_SECRET_KEY?.trim();
  if (!secret) {
    throw Object.assign(new Error('stripe_unconfigured'), { code: 'stripe_unconfigured' });
  }
  const mode = stripeMode(env);
  if (!stripeKeyMatchesMode(secret, mode)) {
    throw Object.assign(new Error('stripe_mode_mismatch'), { code: 'stripe_mode_mismatch' });
  }

  const plans: CatalogPlan[] = [];
  for (const plan of CHECKOUT_PLANS) {
    const priceId = priceIdForPlan(env, INTEL_APP_ID, plan);
    if (!priceId) {
      throw Object.assign(new Error('stripe_price_unconfigured'), { code: 'stripe_price_unconfigured' });
    }
    const price = await retrievePrice(secret, priceId);
    const amountCents = typeof price.unit_amount === 'number' ? price.unit_amount : null;
    const currency = typeof price.currency === 'string' ? price.currency : null;
    if (amountCents === null || !currency) {
      throw new Error('Stripe price is missing amount or currency');
    }
    const recurring = asRecord(price.recurring);
    const intervalRaw = typeof recurring?.interval === 'string' ? recurring.interval : null;
    const interval = intervalRaw === 'month' || intervalRaw === 'year' ? intervalRaw : null;
    plans.push({
      plan,
      name: planName(plan),
      amountCents,
      currency,
      interval,
      formattedPrice: formatPrice(amountCents, currency, interval),
    });
  }
  return plans;
}

export async function handleCatalog(env: StorefrontEnv): Promise<Response> {
  try {
    const plans = await loadCatalog(env);
    return jsonResponse({
      appId: INTEL_APP_ID,
      productName: 'Late Watch Intel™ Pro',
      plans,
    });
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
        ? error.code
        : 'stripe_error';
    const status = code === 'stripe_error' ? 502 : 503;
    return jsonResponse({ error: 'Catalog is unavailable', code }, status);
  }
}
