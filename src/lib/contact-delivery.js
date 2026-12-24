/**
 * Delivery helpers for the contact form.
 * Pages cannot bind send_email, so production delivery goes through the
 * CONTACT_MAIL service binding. Tests can mock EMAIL.send directly.
 */

export const CONTACT_TO = 'latewatchdefense@gmail.com';
export const CONTACT_FROM = 'contact@latewatchdefense.com';
export const CONTACT_FROM_NAME = 'Late Watch Defense™';
export const CONTACT_MAIL_URL = 'https://contact-mail.internal/send';
export const CONTACT_MAX_BODY_BYTES = 8192;
export const MAX_NAME_LENGTH = 80;
export const MAX_EMAIL_LENGTH = 254;
export const MAX_TOPIC_LENGTH = 40;
export const MAX_MESSAGE_LENGTH = 4000;

export const CONTACT_TOPICS = [
  'App support',
  'Sponsor or business',
  'Video idea',
  'Something else',
];

export function stripHeaderValue(value) {
  return String(value ?? '').replace(/[\r\n\0]+/g, ' ').trim();
}

export function hasHeaderBreak(value) {
  return /[\r\n\0]/.test(String(value ?? ''));
}

export function validContactEmail(value) {
  if (typeof value !== 'string' || !value || value.length > MAX_EMAIL_LENGTH) return false;
  if (hasHeaderBreak(value) || /\s/.test(value)) return false;
  return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(
    value,
  );
}

export function trustedClientIp(request) {
  const ip = String(request?.headers?.get('CF-Connecting-IP') ?? '').trim();
  if (!ip || ip.length > 45 || hasHeaderBreak(ip) || /\s/.test(ip)) return '';
  return ip;
}

export function parseContactFields(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false };
  }

  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim() : '';
  const topic = typeof payload.topic === 'string' ? payload.topic.trim() : '';
  const message = typeof payload.message === 'string' ? payload.message.trim() : '';

  if (!name || name.length > MAX_NAME_LENGTH || hasHeaderBreak(name)) {
    return { ok: false };
  }
  if (!validContactEmail(email)) {
    return { ok: false };
  }
  if (
    !topic ||
    topic.length > MAX_TOPIC_LENGTH ||
    hasHeaderBreak(topic) ||
    !CONTACT_TOPICS.includes(topic)
  ) {
    return { ok: false };
  }
  if (!message || message.length > MAX_MESSAGE_LENGTH) {
    return { ok: false };
  }

  return {
    ok: true,
    fields: {
      name: stripHeaderValue(name),
      email: stripHeaderValue(email),
      topic: stripHeaderValue(topic),
      message,
    },
  };
}

export function buildContactEmail({ name, email, topic, message }) {
  const safeName = stripHeaderValue(name);
  const safeEmail = stripHeaderValue(email);
  const safeTopic = stripHeaderValue(topic);
  const text = [
    'New message from the Late Watch Defense™ contact form.',
    '',
    `Name: ${safeName}`,
    `Email: ${safeEmail}`,
    `Topic: ${safeTopic}`,
    '',
    'Message:',
    String(message ?? ''),
    '',
  ].join('\n');

  return {
    to: CONTACT_TO,
    from: { email: CONTACT_FROM, name: CONTACT_FROM_NAME },
    replyTo: safeEmail,
    subject: stripHeaderValue(`Contact form: ${safeTopic}`),
    text,
  };
}

export async function sendWithEmailBinding(emailBinding, payload) {
  if (!emailBinding || typeof emailBinding.send !== 'function') {
    return { ok: false, reason: 'missing-binding' };
  }
  try {
    await emailBinding.send(payload);
    return { ok: true };
  } catch {
    return { ok: false, reason: 'send-failed' };
  }
}

export async function deliverContactEmail(env, fields, clientIp) {
  const payload = buildContactEmail(fields);

  if (env?.CONTACT_MAIL && typeof env.CONTACT_MAIL.fetch === 'function') {
    try {
      const headers = {
        'Content-Type': 'application/json',
      };
      if (clientIp) headers['CF-Connecting-IP'] = clientIp;
      const response = await env.CONTACT_MAIL.fetch(CONTACT_MAIL_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: fields.name,
          email: fields.email,
          topic: fields.topic,
          message: fields.message,
        }),
      });
      if (!response.ok) {
        return { ok: false, reason: response.status === 429 ? 'rate-limited' : 'send-failed' };
      }
      const body = await response.json().catch(() => null);
      if (!body || body.ok !== true) {
        return { ok: false, reason: 'send-failed' };
      }
      return { ok: true };
    } catch {
      return { ok: false, reason: 'send-failed' };
    }
  }

  if (env?.EMAIL && typeof env.EMAIL.send === 'function') {
    return sendWithEmailBinding(env.EMAIL, payload);
  }

  return { ok: false, reason: 'missing-binding' };
}
