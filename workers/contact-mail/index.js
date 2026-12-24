/**
 * Private contact-mail Worker. No public route.
 * Reached only through the Pages CONTACT_MAIL service binding.
 * Sends plain-text mail with the EMAIL send_email binding.
 */

import {
  CONTACT_MAX_BODY_BYTES,
  buildContactEmail,
  parseContactFields,
  sendWithEmailBinding,
  trustedClientIp,
} from '../../src/lib/contact-delivery.js';

function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

async function readFields(request) {
  const lengthHeader = request.headers.get('content-length');
  if (lengthHeader && Number(lengthHeader) > CONTACT_MAX_BODY_BYTES) return null;
  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > CONTACT_MAX_BODY_BYTES) return null;
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(buffer));
  } catch {
    return null;
  }
  const parsed = parseContactFields(payload);
  return parsed.ok ? parsed.fields : null;
}

export async function handleContactMailRequest(request, env) {
  if (request.method !== 'POST') {
    return json(405, { ok: false });
  }

  const limiter = env?.CONTACT_RATE_LIMITER;
  if (!limiter || typeof limiter.limit !== 'function') {
    return json(503, { ok: false });
  }

  // Only the Cloudflare connecting-IP header is trusted. Pages copies that
  // header onto the service-binding request. Ignore X-Forwarded-For and any
  // visitor-controlled header.
  const ip = trustedClientIp(request);
  if (!ip) {
    return json(503, { ok: false });
  }

  try {
    const result = await limiter.limit({ key: `contact:${ip}` });
    if (!result || result.success !== true) {
      return json(result?.success === false ? 429 : 503, { ok: false });
    }
  } catch {
    return json(503, { ok: false });
  }

  if (!env?.EMAIL || typeof env.EMAIL.send !== 'function') {
    return json(503, { ok: false });
  }

  const fields = await readFields(request);
  if (!fields) {
    return json(400, { ok: false });
  }

  const sent = await sendWithEmailBinding(env.EMAIL, buildContactEmail(fields));
  if (!sent.ok) {
    return json(503, { ok: false });
  }
  return json(200, { ok: true });
}

export default {
  async fetch(request, env) {
    return handleContactMailRequest(request, env);
  },
};
