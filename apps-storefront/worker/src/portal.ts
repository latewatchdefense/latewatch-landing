import type { StorefrontEnv } from './env';
import { storefrontOrigin } from './env';
import { jsonResponse } from './headers';
import { consumeRateLimit, clientIp, PORTAL_RATE_LIMIT } from './rate-limit';
import { retrieveCheckoutSession } from './receipt';
import { readCheckoutSessionId } from './session-id';
import { stripeKeyMatchesMode, stripeMode } from './stripe';

const INTEL_APP_ID = 'com.latewatchdefense.intel';

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function nestedId(value: unknown): string | null {
  if (typeof value === 'string' && value.trim() !== '') return value;
  const record = asRecord(value);
  return record ? asString(record.id) : null;
}

async function readSessionId(request: Request): Promise<string | null> {
  const contentType = request.headers.get('Content-Type') ?? '';
  if (contentType.toLowerCase().includes('application/json')) {
    try {
      const body = (await request.json()) as { sessionId?: unknown; session_id?: unknown };
      return readCheckoutSessionId(body.sessionId) ?? readCheckoutSessionId(body.session_id);
    } catch {
      return null;
    }
  }
  return readCheckoutSessionId(new URL(request.url).searchParams.get('session_id'));
}

export async function createPortalSession(options: {
  secretKey: string;
  customerId: string;
  returnUrl: string;
}): Promise<string> {
  const params = new URLSearchParams();
  params.set('customer', options.customerId);
  params.set('return_url', options.returnUrl);
  const response = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${options.secretKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: params,
  });
  const payload = (await response.json()) as { url?: string; error?: { message?: string } };
  if (!response.ok || !payload.url) {
    throw new Error(payload.error?.message || 'Unable to create billing portal session');
  }
  return payload.url;
}

export async function handleBillingPortal(request: Request, env: StorefrontEnv): Promise<Response> {
  const limited = consumeRateLimit(
    `portal:${clientIp(request)}`,
    PORTAL_RATE_LIMIT.limit,
    PORTAL_RATE_LIMIT.windowMs,
  );
  if (!limited.ok) {
    return jsonResponse(
      { error: 'Too many billing requests', code: 'rate_limited' },
      429,
      { 'Retry-After': String(limited.retryAfterSec) },
    );
  }

  const sessionId = await readSessionId(request);
  if (!sessionId) {
    return jsonResponse({ error: 'Invalid Checkout Session id', code: 'invalid_session_id' }, 400);
  }

  const secret = env.STRIPE_SECRET_KEY?.trim();
  if (!secret) {
    return jsonResponse({ error: 'Stripe is not provisioned yet', code: 'stripe_unconfigured' }, 503);
  }
  const mode = stripeMode(env);
  if (!stripeKeyMatchesMode(secret, mode)) {
    return jsonResponse({ error: 'Stripe secret does not match STRIPE_MODE', code: 'stripe_mode_mismatch' }, 503);
  }

  let session: Record<string, unknown>;
  try {
    session = await retrieveCheckoutSession(secret, sessionId);
  } catch {
    return jsonResponse({ error: 'Billing session not found', code: 'session_not_found' }, 404);
  }

  const metadata = asRecord(session.metadata) ?? {};
  if (asString(metadata.app_id) !== INTEL_APP_ID) {
    return jsonResponse({ error: 'Billing session not found', code: 'session_not_found' }, 404);
  }

  const paymentStatus = asString(session.payment_status);
  const status = asString(session.status);
  if (paymentStatus !== 'paid' && status !== 'complete') {
    return jsonResponse({ error: 'Payment is not complete', code: 'payment_incomplete' }, 409);
  }

  const customerId = nestedId(session.customer);
  if (!customerId) {
    return jsonResponse({ error: 'No Stripe customer is attached to this order', code: 'customer_missing' }, 409);
  }

  try {
    const origin = storefrontOrigin(env);
    const url = await createPortalSession({
      secretKey: secret,
      customerId,
      returnUrl: `${origin}/billing/?session_id=${encodeURIComponent(sessionId)}`,
    });
    if (request.headers.get('Accept')?.includes('application/json')) {
      return jsonResponse({ url });
    }
    return new Response(null, {
      status: 303,
      headers: { Location: url, 'Cache-Control': 'no-store' },
    });
  } catch {
    return jsonResponse({ error: 'Unable to open billing portal', code: 'portal_error' }, 502);
  }
}
