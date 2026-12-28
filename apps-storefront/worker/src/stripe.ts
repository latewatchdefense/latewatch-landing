import type { StorefrontEnv } from './env';
import { isKnownAppId } from './releases';

export const CHECKOUT_PLANS = ['monthly', 'yearly', 'lifetime'] as const;
export type CheckoutPlan = (typeof CHECKOUT_PLANS)[number];

const PLAN_SET = new Set<string>(CHECKOUT_PLANS);

/** Server-side catalog. Client-supplied prices are ignored. */
export const CHECKOUT_ALLOWLIST: Record<string, readonly CheckoutPlan[]> = {
  'com.latewatchdefense.intel': CHECKOUT_PLANS,
};

export interface CheckoutRequestBody {
  appId?: unknown;
  plan?: unknown;
  price?: unknown;
  amount?: unknown;
}

export interface LicenseVerifyBody {
  session_id?: unknown;
  sessionId?: unknown;
  license_token?: unknown;
  licenseToken?: unknown;
}

export interface StripeOrderRow {
  id: string;
  session_id: string;
  app_id: string;
  plan: string;
  status: string;
  customer_email: string | null;
  license_token: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function licenseExpiresAt(
  plan: string,
  issuedAt: string,
  storedExpiresAt?: string | null,
): string | null {
  if (plan === 'lifetime') return null;

  const issuedMs = Date.parse(issuedAt);
  const durationDays = plan === 'yearly' ? 365 : 30;
  const computed = new Date(issuedMs + durationDays * DAY_MS).toISOString();

  if (storedExpiresAt) {
    const storedMs = Date.parse(storedExpiresAt);
    if (!Number.isNaN(storedMs) && storedMs > issuedMs) {
      return new Date(storedMs).toISOString();
    }
  }

  return computed;
}

export interface OfflineUnlockToken {
  alg: 'ECDSA_P256_SHA256';
  curve: 'P-256';
  appId: string;
  plan: string;
  issuedAt: string;
  expiresAt: string | null;
  payload: string;
  signature: string;
}

export function isCheckoutPlan(value: string): value is CheckoutPlan {
  return PLAN_SET.has(value);
}

export function priceIdForPlan(env: StorefrontEnv, appId: string, plan: CheckoutPlan): string | null {
  if (appId !== 'com.latewatchdefense.intel') return null;
  if (plan === 'monthly') return env.STRIPE_PRICE_INTEL_MONTHLY ?? null;
  if (plan === 'yearly') return env.STRIPE_PRICE_INTEL_YEARLY ?? null;
  return env.STRIPE_PRICE_INTEL_LIFETIME ?? null;
}

export function stripeMode(env: StorefrontEnv): 'test' | 'live' {
  return env.STRIPE_MODE === 'live' ? 'live' : 'test';
}

export function stripeKeyMatchesMode(secret: string, mode: 'test' | 'live'): boolean {
  if (mode === 'test') return secret.startsWith('sk_test_') || secret.startsWith('rk_test_');
  return secret.startsWith('sk_live_') || secret.startsWith('rk_live_');
}

export function validateCheckoutInput(body: CheckoutRequestBody):
  | { ok: true; appId: string; plan: CheckoutPlan }
  | { ok: false; status: number; error: string; code: string } {
  if (typeof body.appId !== 'string' || body.appId.trim() === '') {
    return { ok: false, status: 400, error: 'appId is required', code: 'invalid_app_id' };
  }
  if (!isKnownAppId(body.appId)) {
    return { ok: false, status: 400, error: 'Unknown appId', code: 'unknown_app_id' };
  }
  if (typeof body.plan !== 'string' || !isCheckoutPlan(body.plan)) {
    return { ok: false, status: 400, error: 'plan must be monthly, yearly, or lifetime', code: 'invalid_plan' };
  }
  const allowed = CHECKOUT_ALLOWLIST[body.appId];
  if (!allowed || !allowed.includes(body.plan)) {
    return {
      ok: false,
      status: 400,
      error: 'Checkout is not available for this app yet',
      code: 'plan_not_allowed',
    };
  }
  return { ok: true, appId: body.appId, plan: body.plan };
}

export async function createStripeCheckoutSession(options: {
  secretKey: string;
  priceId: string;
  plan: CheckoutPlan;
  appId: string;
  origin: string;
}): Promise<{ id: string; url: string }> {
  const params = new URLSearchParams();
  params.set('mode', options.plan === 'lifetime' ? 'payment' : 'subscription');
  params.set('success_url', `${options.origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`);
  params.set('cancel_url', `${options.origin}/?checkout=cancel`);
  params.set('line_items[0][price]', options.priceId);
  params.set('line_items[0][quantity]', '1');
  params.set('client_reference_id', options.appId);
  params.set('metadata[appId]', options.appId);
  params.set('metadata[plan]', options.plan);
  params.set('allow_promotion_codes', 'false');

  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${options.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
  });

  const payload = (await response.json()) as { id?: string; url?: string; error?: { message?: string } };
  if (!response.ok || !payload.id || !payload.url) {
    throw new Error(payload.error?.message || 'Stripe Checkout session could not be created');
  }
  return { id: payload.id, url: payload.url };
}

export function pemToArrayBuffer(pem: string): ArrayBuffer {
  const normalized = pem.replace(/-----BEGIN [^-]+-----/g, '').replace(/-----END [^-]+-----/g, '').replace(/\s+/g, '');
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function signOfflineUnlockToken(
  privateKeyPem: string,
  claims: Omit<OfflineUnlockToken, 'alg' | 'curve' | 'payload' | 'signature'>,
): Promise<OfflineUnlockToken> {
  const payloadObject = {
    appId: claims.appId,
    plan: claims.plan,
    issuedAt: claims.issuedAt,
    expiresAt: claims.expiresAt,
  };
  const payload = btoa(JSON.stringify(payloadObject));
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(privateKeyPem),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const signatureBuffer = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    new TextEncoder().encode(payload),
  );
  const signature = btoa(String.fromCharCode(...new Uint8Array(signatureBuffer)));
  return {
    alg: 'ECDSA_P256_SHA256',
    curve: 'P-256',
    appId: claims.appId,
    plan: claims.plan,
    issuedAt: claims.issuedAt,
    expiresAt: claims.expiresAt,
    payload,
    signature,
  };
}
