import { applyCors, jsonResponse, withSecurityHeaders } from './headers';
import { storefrontOrigin, type StorefrontEnv } from './env';
import {
  APK_CONTENT_TYPE,
  apkObjectKey,
  bundledCatalog,
  findApp,
  isKnownAppId,
  MANIFEST_KEY,
  isValidSha256,
  normalizeManifest,
  type ReleaseManifest,
} from './releases';
import {
  createStripeCheckoutSession,
  priceIdForPlan,
  signOfflineUnlockToken,
  stripeKeyMatchesMode,
  stripeMode,
  validateCheckoutInput,
  type CheckoutRequestBody,
  licenseExpiresAt,
  type LicenseVerifyBody,
  type StripeOrderRow,
} from './stripe';

const APP_ID_PATTERN = /^[a-z0-9.]+$/;
const APK_FILENAME_PATTERN = /^[A-Za-z0-9._-]+\.apk$/;

export default {
  async fetch(request: Request, env: StorefrontEnv): Promise<Response> {
    const origin = storefrontOrigin(env);
    try {
      const response = await route(request, env, origin);
      return applyCors(response, request, origin);
    } catch (error) {
      console.error(
        JSON.stringify({
          message: 'storefront worker error',
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return applyCors(
        jsonResponse({ error: 'Internal server error', code: 'internal_error' }, 500),
        request,
        origin,
      );
    }
  },
} satisfies ExportedHandler<StorefrontEnv>;

async function route(request: Request, env: StorefrontEnv, origin: string): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: withSecurityHeaders() });
  }

  if (path === '/releases.json') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse({ error: 'Method not allowed', code: 'method_not_allowed' }, 405);
    }
    const manifest = await loadManifest(env, origin);
    return maybeHead(request, jsonResponse(manifest, 200, { 'Cache-Control': 'public, max-age=60' }));
  }

  const perAppMatch = path.match(/^\/releases\/([^/]+)\.json$/);
  if (perAppMatch) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse({ error: 'Method not allowed', code: 'method_not_allowed' }, 405);
    }
    return maybeHead(request, await handlePerAppRelease(perAppMatch[1], env, origin));
  }

  const downloadMatch = path.match(/^\/download\/([^/]+)\/([^/]+)$/);
  if (downloadMatch) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return jsonResponse({ error: 'Method not allowed', code: 'method_not_allowed' }, 405);
    }
    return handleDownload(request, env, origin, downloadMatch[1], downloadMatch[2]);
  }

  if (path === '/api/storefront/checkout') {
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed', code: 'method_not_allowed' }, 405);
    }
    return handleCheckout(request, env, origin);
  }

  if (path === '/api/storefront/license/verify') {
    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed', code: 'method_not_allowed' }, 405);
    }
    return handleLicenseVerify(request, env);
  }

  return jsonResponse({ error: 'Not found', code: 'not_found' }, 404);
}

function maybeHead(request: Request, response: Response): Response {
  if (request.method !== 'HEAD') return response;
  return new Response(null, { status: response.status, headers: response.headers });
}

async function loadManifest(env: StorefrontEnv, origin: string): Promise<ReleaseManifest> {
  const fallback = bundledCatalog(origin);
  if (!env.APKS) return fallback;

  try {
    const object = await env.APKS.get(MANIFEST_KEY);
    if (!object) return fallback;
    const parsed: unknown = await object.json();
    return normalizeManifest(parsed, origin) ?? fallback;
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'failed to read live release manifest; using bundled catalog',
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return fallback;
  }
}

async function handlePerAppRelease(rawAppId: string, env: StorefrontEnv, origin: string): Promise<Response> {
  const appId = decodeURIComponent(rawAppId);
  if (!APP_ID_PATTERN.test(appId) || !isKnownAppId(appId)) {
    return jsonResponse({ error: 'Unknown app id', code: 'unknown_app_id', appId }, 404);
  }
  const manifest = await loadManifest(env, origin);
  const app = findApp(manifest, appId);
  if (!app) {
    return jsonResponse({ error: 'Unknown app id', code: 'unknown_app_id', appId }, 404);
  }
  return jsonResponse(
    {
      schemaVersion: manifest.schemaVersion,
      updatedAt: manifest.updatedAt,
      app,
    },
    200,
    { 'Cache-Control': 'public, max-age=60' },
  );
}

async function handleDownload(
  request: Request,
  env: StorefrontEnv,
  origin: string,
  rawAppId: string,
  rawFilename: string,
): Promise<Response> {
  const appId = decodeURIComponent(rawAppId);
  const filename = decodeURIComponent(rawFilename);

  if (!APP_ID_PATTERN.test(appId) || !isKnownAppId(appId)) {
    return jsonResponse({ error: 'Unknown app id', code: 'unknown_app_id', appId }, 404);
  }
  if (!APK_FILENAME_PATTERN.test(filename) || filename.includes('..')) {
    return jsonResponse({ error: 'Invalid APK filename', code: 'invalid_filename' }, 400);
  }

  const manifest = await loadManifest(env, origin);
  const app = findApp(manifest, appId);
  if (!app) {
    return jsonResponse({ error: 'Unknown app id', code: 'unknown_app_id', appId }, 404);
  }
  if (app.status !== 'ready-for-apk' || !app.latestVersion || !app.filename) {
    return jsonResponse(
      {
        error: 'Signed APK is not published yet',
        code: 'apk_not_published',
        appId,
        status: app.status,
      },
      404,
    );
  }
  if (filename !== app.filename) {
    return jsonResponse({ error: 'APK filename does not match the current release', code: 'filename_mismatch' }, 404);
  }
  if (!env.APKS) {
    return jsonResponse(
      {
        error: 'APK storage is not bound yet',
        code: 'r2_unbound',
        appId,
      },
      503,
    );
  }

  const key = apkObjectKey(appId, app.latestVersion, filename);
  const object = await env.APKS.get(key);
  if (!object) {
    return jsonResponse(
      {
        error: 'Signed APK has not been uploaded yet',
        code: 'apk_not_uploaded',
        appId,
        key,
      },
      404,
    );
  }

  const headers = withSecurityHeaders({
    'Content-Type': APK_CONTENT_TYPE,
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'public, max-age=3600',
  });
  if (isValidSha256(app.sha256)) {
    headers.set('X-APK-SHA256', app.sha256);
  }
  if (typeof object.size === 'number') {
    headers.set('Content-Length', String(object.size));
  }

  if (request.method === 'HEAD') {
    return new Response(null, { status: 200, headers });
  }
  return new Response(object.body, { status: 200, headers });
}

async function readJsonBody(request: Request): Promise<unknown> {
  const contentType = request.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    throw new SyntaxError('Content-Type must be application/json');
  }
  return request.json();
}

async function handleCheckout(request: Request, env: StorefrontEnv, origin: string): Promise<Response> {
  let body: CheckoutRequestBody;
  try {
    body = (await readJsonBody(request)) as CheckoutRequestBody;
  } catch {
    return jsonResponse({ error: 'Request body must be JSON', code: 'invalid_json' }, 400);
  }

  const validated = validateCheckoutInput(body);
  if (!validated.ok) {
    return jsonResponse({ error: validated.error, code: validated.code }, validated.status);
  }

  const secret = env.STRIPE_SECRET_KEY?.trim();
  if (!secret) {
    return jsonResponse(
      {
        error: 'Stripe Checkout is not provisioned yet',
        code: 'stripe_unconfigured',
        mode: stripeMode(env),
        sandbox: true,
      },
      503,
    );
  }

  const mode = stripeMode(env);
  if (!stripeKeyMatchesMode(secret, mode)) {
    return jsonResponse(
      {
        error: 'Stripe secret does not match STRIPE_MODE',
        code: 'stripe_mode_mismatch',
        mode,
      },
      503,
    );
  }

  const priceId = priceIdForPlan(env, validated.appId, validated.plan);
  if (!priceId) {
    return jsonResponse(
      {
        error: 'Stripe price IDs are not provisioned yet',
        code: 'stripe_price_unconfigured',
        mode,
        sandbox: mode === 'test',
      },
      503,
    );
  }

  try {
    const session = await createStripeCheckoutSession({
      secretKey: secret,
      priceId,
      plan: validated.plan,
      appId: validated.appId,
      origin,
    });
    return jsonResponse({
      id: session.id,
      url: session.url,
      mode,
      appId: validated.appId,
      plan: validated.plan,
    });
  } catch (error) {
    console.error(
      JSON.stringify({
        message: 'stripe checkout session failed',
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return jsonResponse({ error: 'Unable to create Stripe Checkout session', code: 'stripe_error' }, 502);
  }
}

async function handleLicenseVerify(request: Request, env: StorefrontEnv): Promise<Response> {
  let body: LicenseVerifyBody;
  try {
    body = (await readJsonBody(request)) as LicenseVerifyBody;
  } catch {
    return jsonResponse({ error: 'Request body must be JSON', code: 'invalid_json' }, 400);
  }

  const sessionId =
    (typeof body.session_id === 'string' && body.session_id) ||
    (typeof body.sessionId === 'string' && body.sessionId) ||
    '';
  const licenseToken =
    (typeof body.license_token === 'string' && body.license_token) ||
    (typeof body.licenseToken === 'string' && body.licenseToken) ||
    '';

  if (!sessionId && !licenseToken) {
    return jsonResponse(
      { error: 'session_id or license_token is required', code: 'missing_license_lookup' },
      400,
    );
  }

  if (!env.DB || !env.LICENSE_SIGNING_KEY) {
    return jsonResponse(
      {
        error: 'License verification is not provisioned yet',
        code: 'license_unconfigured',
        d1Bound: Boolean(env.DB),
        signingKeyBound: Boolean(env.LICENSE_SIGNING_KEY),
      },
      503,
    );
  }

  const order = sessionId
    ? await env.DB.prepare(
        'SELECT id, session_id, app_id, plan, status, customer_email, license_token, expires_at, created_at, updated_at FROM stripe_orders WHERE session_id = ?',
      )
        .bind(sessionId)
        .first<StripeOrderRow>()
    : await env.DB.prepare(
        'SELECT id, session_id, app_id, plan, status, customer_email, license_token, expires_at, created_at, updated_at FROM stripe_orders WHERE license_token = ?',
      )
        .bind(licenseToken)
        .first<StripeOrderRow>();

  if (!order) {
    return jsonResponse({ error: 'No matching order', code: 'order_not_found' }, 404);
  }
  if (order.status !== 'paid' && order.status !== 'complete' && order.status !== 'completed') {
    return jsonResponse(
      { error: 'Checkout is not complete', code: 'order_incomplete', status: order.status },
      409,
    );
  }

  const issuedAt = new Date().toISOString();
  const unlock = await signOfflineUnlockToken(env.LICENSE_SIGNING_KEY, {
    appId: order.app_id,
    plan: order.plan,
    issuedAt,
    expiresAt: licenseExpiresAt(order.plan, issuedAt, order.expires_at),
  });

  return jsonResponse({
    ok: true,
    order: {
      sessionId: order.session_id,
      appId: order.app_id,
      plan: order.plan,
      status: order.status,
    },
    unlock,
  });
}
