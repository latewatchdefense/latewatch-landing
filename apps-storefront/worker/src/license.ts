import { jsonResponse } from './headers';
import { isKnownAppId } from './releases';
import {
  base64UrlEncode,
  hmacSha256,
  nowIso,
} from './crypto';
import {
  getOrderByCheckoutSessionId,
  getOrderByLicenseKey,
  type StripeOrderRow,
} from './orders';
import { isCheckoutPlan, type CheckoutPlan } from './stripe';
import type { StorefrontEnv } from './env';

const LICENSE_KEY_PATTERN = /^LWD-[A-Z]+-[A-F0-9]{32}$/;
const CHECKOUT_SESSION_PATTERN = /^cs_[A-Za-z0-9_]+$/;

export interface LicenseVerifyBody {
  appId?: unknown;
  licenseKey?: unknown;
  checkoutSessionId?: unknown;
}

export interface OfflineEntitlementToken {
  alg: 'HMAC-SHA256';
  issuedAt: string;
  expiresAt: string | null;
  plan: string;
  appId: string;
  licenseKey: string;
  status: string;
  payload: string;
  signature: string;
}

export interface LicenseVerifySuccess {
  valid: true;
  status: 'active';
  appId: string;
  plan: CheckoutPlan;
  licenseKey: string;
  checkoutSessionId: string;
  expiresAt: string | null;
  issuedAt: string;
  entitlement: OfflineEntitlementToken | null;
}

function invalid(error: string, code: string, status = 400): Response {
  return jsonResponse({ valid: false, error, code }, status);
}

export function validateLicenseVerifyInput(body: LicenseVerifyBody):
  | { ok: true; appId: string; licenseKey?: string; checkoutSessionId?: string }
  | { ok: false; response: Response } {
  if (typeof body.appId !== 'string' || body.appId.trim() === '') {
    return { ok: false, response: invalid('appId is required', 'invalid_app_id') };
  }
  const appId = body.appId.trim();
  if (!isKnownAppId(appId)) {
    return { ok: false, response: invalid('Unknown appId', 'unknown_app_id') };
  }

  const licenseKey = typeof body.licenseKey === 'string' ? body.licenseKey.trim() : '';
  const checkoutSessionId =
    typeof body.checkoutSessionId === 'string' ? body.checkoutSessionId.trim() : '';

  if (!licenseKey && !checkoutSessionId) {
    return {
      ok: false,
      response: invalid('licenseKey or checkoutSessionId is required', 'missing_license_lookup'),
    };
  }
  if (licenseKey && checkoutSessionId) {
    return {
      ok: false,
      response: invalid('Provide either licenseKey or checkoutSessionId, not both', 'ambiguous_license_lookup'),
    };
  }
  if (licenseKey && !LICENSE_KEY_PATTERN.test(licenseKey)) {
    return { ok: false, response: invalid('licenseKey is invalid', 'invalid_license_key') };
  }
  if (checkoutSessionId && !CHECKOUT_SESSION_PATTERN.test(checkoutSessionId)) {
    return {
      ok: false,
      response: invalid('checkoutSessionId is invalid', 'invalid_checkout_session_id'),
    };
  }

  return {
    ok: true,
    appId,
    licenseKey: licenseKey || undefined,
    checkoutSessionId: checkoutSessionId || undefined,
  };
}

export async function signOfflineEntitlement(
  secret: string,
  claims: Omit<OfflineEntitlementToken, 'alg' | 'payload' | 'signature'>,
): Promise<OfflineEntitlementToken> {
  const payloadObject = {
    appId: claims.appId,
    expiresAt: claims.expiresAt,
    issuedAt: claims.issuedAt,
    licenseKey: claims.licenseKey,
    plan: claims.plan,
    status: claims.status,
  };
  const payload = base64UrlEncode(new TextEncoder().encode(JSON.stringify(payloadObject)));
  const signature = base64UrlEncode(await hmacSha256(secret, payload));
  return {
    alg: 'HMAC-SHA256',
    issuedAt: claims.issuedAt,
    expiresAt: claims.expiresAt,
    plan: claims.plan,
    appId: claims.appId,
    licenseKey: claims.licenseKey,
    status: claims.status,
    payload,
    signature,
  };
}

function inactiveResponse(order: StripeOrderRow, status: string, code: string): Response {
  return jsonResponse(
    {
      valid: false,
      status,
      code,
      appId: order.app_id,
      plan: order.plan,
      licenseKey: order.license_key,
      checkoutSessionId: order.checkout_session_id,
      expiresAt: order.expires_at,
    },
    403,
  );
}

export async function handleLicenseVerify(request: Request, env: StorefrontEnv): Promise<Response> {
  let body: LicenseVerifyBody;
  try {
    const contentType = request.headers.get('Content-Type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      throw new SyntaxError('Content-Type must be application/json');
    }
    body = (await request.json()) as LicenseVerifyBody;
  } catch {
    return jsonResponse({ valid: false, error: 'Request body must be JSON', code: 'invalid_json' }, 400);
  }

  const validated = validateLicenseVerifyInput(body);
  if (!validated.ok) return validated.response;

  if (!env.DB) {
    return jsonResponse(
      {
        valid: false,
        error: 'License verification is not provisioned yet',
        code: 'license_unconfigured',
        d1Bound: false,
      },
      503,
    );
  }

  const order = validated.licenseKey
    ? await getOrderByLicenseKey(env.DB, validated.licenseKey)
    : await getOrderByCheckoutSessionId(env.DB, validated.checkoutSessionId ?? '');

  if (!order || order.app_id !== validated.appId) {
    if (validated.checkoutSessionId) {
      return jsonResponse(
        {
          valid: false,
          status: 'pending',
          code: 'license_pending',
          appId: validated.appId,
          checkoutSessionId: validated.checkoutSessionId,
        },
        202,
      );
    }
    return jsonResponse(
      {
        valid: false,
        status: 'not_found',
        code: 'license_not_found',
        error: 'No matching license',
      },
      404,
    );
  }

  if (!order.license_key || order.status !== 'active') {
    const status = order.status === 'active' ? 'pending' : order.status;
    if (status === 'pending') {
      return jsonResponse(
        {
          valid: false,
          status: 'pending',
          code: 'license_pending',
          appId: order.app_id,
          checkoutSessionId: order.checkout_session_id,
        },
        202,
      );
    }
    return inactiveResponse(order, order.status, 'license_inactive');
  }

  if (order.expires_at) {
    const expiresMs = Date.parse(order.expires_at);
    if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) {
      return inactiveResponse(order, 'expired', 'license_expired');
    }
  }

  if (!isCheckoutPlan(order.plan)) {
    return inactiveResponse(order, order.status, 'license_inactive');
  }

  const issuedAt = nowIso();
  const entitlement = env.LICENSE_SIGNING_SECRET
    ? await signOfflineEntitlement(env.LICENSE_SIGNING_SECRET, {
        issuedAt,
        expiresAt: order.expires_at,
        plan: order.plan,
        appId: order.app_id,
        licenseKey: order.license_key,
        status: 'active',
      })
    : null;

  const success: LicenseVerifySuccess = {
    valid: true,
    status: 'active',
    appId: order.app_id,
    plan: order.plan,
    licenseKey: order.license_key,
    checkoutSessionId: order.checkout_session_id,
    expiresAt: order.expires_at,
    issuedAt,
    entitlement,
  };
  return jsonResponse(success);
}
