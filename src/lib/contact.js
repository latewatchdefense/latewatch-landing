/**
 * POST /api/contact
 * Validates a contact-form submission, verifies Turnstile, and hands delivery
 * to CONTACT_MAIL. Never logs message content or addresses.
 */

import {
  CONTACT_TOPICS,
  CONTACT_MAX_BODY_BYTES,
  MAX_EMAIL_LENGTH,
  MAX_MESSAGE_LENGTH,
  MAX_NAME_LENGTH,
  MAX_TOPIC_LENGTH,
  deliverContactEmail,
  hasHeaderBreak,
  parseContactFields,
  trustedClientIp,
  validContactEmail,
} from './contact-delivery.js';

const CONTACT_MAX_TOKEN_LENGTH = 2048;
const CONTACT_TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const CONTACT_TURNSTILE_ACTION = 'contact';
const CONTACT_TURNSTILE_TIMEOUT_MS = 8000;
const DUMMY_TURNSTILE_SECRETS = new Set([
  '1x0000000000000000000000000000000AA',
  '2x0000000000000000000000000000000AA',
  '3x0000000000000000000000000000000AA',
]);

const CONTACT_JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

const CONTACT_SEND_ERROR = "Couldn't send. Try again, or email support@latewatchdefense.com.";
const CONTACT_VERIFY_ERROR = 'Verification failed. Refresh the widget and try again.';
const CONTACT_RATE_ERROR = "Couldn't send. Too many messages from this network. Try again later.";

function contactJsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: CONTACT_JSON_HEADERS,
  });
}

function contactConfiguredSecret(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function requestOrigin(request) {
  try {
    return new URL(request.url).origin;
  } catch {
    return '';
  }
}

function requestHostname(request) {
  try {
    return new URL(request.url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function hostnameAllowed(hostname, env, request) {
  const value = String(hostname ?? '')
    .trim()
    .toLowerCase();
  if (!value) return false;
  if (value === requestHostname(request)) return true;
  if (value === 'latewatchdefense.com' || value === 'www.latewatchdefense.com') return true;
  if (value === 'latewatch-landing.pages.dev' || value.endsWith('.latewatch-landing.pages.dev')) {
    return true;
  }
  const extra = String(env?.TURNSTILE_HOSTNAMES ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return extra.includes(value);
}

function contentTypeIsJson(request) {
  const raw = String(request.headers.get('content-type') ?? '');
  const type = raw.split(';')[0].trim().toLowerCase();
  return type === 'application/json';
}

function originAllowed(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  return origin === requestOrigin(request);
}

async function readBodyBytes(request) {
  const lengthHeader = request.headers.get('content-length');
  if (lengthHeader && Number(lengthHeader) > CONTACT_MAX_BODY_BYTES) {
    return { ok: false, error: 'Request body is too large.', status: 413 };
  }
  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > CONTACT_MAX_BODY_BYTES) {
    return { ok: false, error: 'Request body is too large.', status: 413 };
  }
  return { ok: true, text: new TextDecoder().decode(buffer) };
}

function asPlainString(value) {
  return typeof value === 'string' ? value : '';
}

function parsePayload(text) {
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Send JSON with name, email, topic, message, and turnstileToken.' };
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, error: 'Send JSON with name, email, topic, message, and turnstileToken.' };
  }

  const name = asPlainString(payload.name).trim();
  const email = asPlainString(payload.email).trim();
  const topic = asPlainString(payload.topic).trim();
  const message = asPlainString(payload.message).trim();
  const turnstileToken = asPlainString(payload.turnstileToken).trim();

  if (!name || name.length > MAX_NAME_LENGTH) {
    return { ok: false, error: 'Enter a name of 80 characters or fewer.' };
  }
  if (hasHeaderBreak(name) || hasHeaderBreak(email) || hasHeaderBreak(topic)) {
    return { ok: false, error: 'Name, email, and topic must be a single line.' };
  }
  if (!validContactEmail(email) || email.length > MAX_EMAIL_LENGTH) {
    return { ok: false, error: 'Enter a valid email address.' };
  }
  if (!topic || topic.length > MAX_TOPIC_LENGTH || !CONTACT_TOPICS.includes(topic)) {
    return { ok: false, error: 'Choose a topic from the list.' };
  }
  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, error: 'Enter a message of 4000 characters or fewer.' };
  }

  const parsed = parseContactFields({ name, email, topic, message });
  if (!parsed.ok) {
    return { ok: false, error: 'Check the form fields and try again.' };
  }

  return {
    ok: true,
    fields: {
      ...parsed.fields,
      turnstileToken,
    },
  };
}

async function contactFetchWithTimeout(url, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONTACT_TURNSTILE_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function verifyContactTurnstile(token, secret, remoteip, env, request) {
  if (typeof token !== 'string' || token.length === 0 || token.length > CONTACT_MAX_TOKEN_LENGTH) {
    return false;
  }
  if (!contactConfiguredSecret(secret)) return false;

  try {
    const body = new URLSearchParams({
      secret: secret.trim(),
      response: token,
    });
    if (remoteip) body.set('remoteip', remoteip);
    const response = await contactFetchWithTimeout(CONTACT_TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!response.ok) return false;
    const result = await response.json();
    if (result?.success !== true) return false;

    // Dummy secrets always return hostname example.com and omit action.
    if (DUMMY_TURNSTILE_SECRETS.has(secret.trim())) {
      return true;
    }

    const hostname = String(result.hostname ?? '')
      .trim()
      .toLowerCase();
    const action = String(result.action ?? '').trim();
    if (action !== CONTACT_TURNSTILE_ACTION) return false;
    if (!hostnameAllowed(hostname, env, request)) return false;
    return true;
  } catch {
    return false;
  }
}

async function checkRateLimit(env, ip) {
  const limiter = env?.CONTACT_RATE_LIMITER;
  if (limiter && typeof limiter.limit === 'function') {
    if (!ip) return { ok: false, limited: false };
    try {
      const result = await limiter.limit({ key: `contact:${ip}` });
      if (!result || result.success !== true) {
        return { ok: false, limited: result?.success === false };
      }
      return { ok: true };
    } catch {
      return { ok: false, limited: false };
    }
  }

  if (env?.CONTACT_MAIL && typeof env.CONTACT_MAIL.fetch === 'function') {
    return { ok: true, delegated: true };
  }

  return { ok: false, limited: false };
}

export async function handleContactRequest(request, env) {
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: {
        Allow: 'POST',
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  if (!originAllowed(request)) {
    return contactJsonResponse(403, { error: CONTACT_SEND_ERROR });
  }

  if (!contentTypeIsJson(request)) {
    return contactJsonResponse(415, { error: 'Send JSON with name, email, topic, message, and turnstileToken.' });
  }

  if (!contactConfiguredSecret(env?.TURNSTILE_SECRET_KEY)) {
    return contactJsonResponse(503, { error: CONTACT_SEND_ERROR });
  }

  const raw = await readBodyBytes(request);
  if (!raw.ok) {
    return contactJsonResponse(raw.status, { error: raw.error });
  }

  const parsed = parsePayload(raw.text);
  if (!parsed.ok) {
    return contactJsonResponse(400, { error: parsed.error });
  }

  const ip = trustedClientIp(request);
  const verified = await verifyContactTurnstile(
    parsed.fields.turnstileToken,
    env.TURNSTILE_SECRET_KEY.trim(),
    ip,
    env,
    request,
  );
  if (!verified) {
    return contactJsonResponse(403, { error: CONTACT_VERIFY_ERROR });
  }

  const rate = await checkRateLimit(env, ip);
  if (!rate.ok) {
    return contactJsonResponse(rate.limited ? 429 : 503, {
      error: rate.limited ? CONTACT_RATE_ERROR : CONTACT_SEND_ERROR,
    });
  }

  if (!ip && env?.CONTACT_MAIL) {
    return contactJsonResponse(503, { error: CONTACT_SEND_ERROR });
  }

  const delivered = await deliverContactEmail(env, parsed.fields, ip);
  if (!delivered.ok) {
    if (delivered.reason === 'rate-limited') {
      return contactJsonResponse(429, { error: CONTACT_RATE_ERROR });
    }
    return contactJsonResponse(503, { error: CONTACT_SEND_ERROR });
  }

  return contactJsonResponse(200, { ok: true });
}
