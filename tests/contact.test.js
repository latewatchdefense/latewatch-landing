import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { handleContactRequest } from '../src/lib/contact.js';
import { handleContactMailRequest } from '../workers/contact-mail/index.js';

const DUMMY_SECRET = '1x0000000000000000000000000000000AA';
const FAIL_SECRET = '2x0000000000000000000000000000000AA';
const DUMMY_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX';
const ORIGIN = 'https://latewatchdefense.com';

const validFields = {
  name: 'Alex Visitor',
  email: 'alex@example.com',
  topic: 'App support',
  message: 'The prep app will not restore my purchase.',
  turnstileToken: DUMMY_TOKEN,
};

function jsonRequest(body, init = {}) {
  const headers = {
    Origin: ORIGIN,
    'Content-Type': 'application/json',
    'CF-Connecting-IP': '203.0.113.10',
    ...(init.headers ?? {}),
  };
  return new Request(`${ORIGIN}/api/contact`, {
    method: init.method ?? 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function mockMail() {
  const sent = [];
  return {
    sent,
    binding: {
      async send(payload) {
        sent.push(payload);
        return { messageId: 'msg_test_1' };
      },
    },
  };
}

function allowLimiter() {
  return {
    async limit() {
      return { success: true };
    },
  };
}

function baseEnv(overrides = {}) {
  const mail = mockMail();
  return {
    mail,
    env: {
      TURNSTILE_SECRET_KEY: DUMMY_SECRET,
      EMAIL: mail.binding,
      CONTACT_RATE_LIMITER: allowLimiter(),
      ...overrides,
    },
  };
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function mockTurnstile(result) {
  globalThis.fetch = async (url) => {
    if (String(url).includes('/turnstile/v0/siteverify')) {
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return originalFetch(url);
  };
}

describe('POST /api/contact', () => {
  it('sends a valid submission through the mail binding', async () => {
    mockTurnstile({ success: true, hostname: 'example.com' });
    const { env, mail } = baseEnv();
    const response = await handleContactRequest(jsonRequest(validFields), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
    assert.equal(mail.sent.length, 1);
    assert.equal(mail.sent[0].to, 'latewatchdefense@gmail.com');
    assert.deepEqual(mail.sent[0].from, {
      email: 'contact@latewatchdefense.com',
      name: 'Late Watch Defense™',
    });
    assert.equal(mail.sent[0].replyTo, 'alex@example.com');
    assert.equal(mail.sent[0].text.includes('<'), false);
    assert.match(mail.sent[0].text, /Alex Visitor/);
  });

  it('rejects a header injection attempt', async () => {
    mockTurnstile({ success: true });
    const { env, mail } = baseEnv();
    const response = await handleContactRequest(
      jsonRequest({
        ...validFields,
        name: 'Alex\r\nBcc: attacker@example.com',
      }),
      env,
    );
    assert.equal(response.status, 400);
    assert.equal(mail.sent.length, 0);
  });

  it('keeps HTML in the message as plain text', async () => {
    mockTurnstile({ success: true });
    const { env, mail } = baseEnv();
    const html = '<img src=x onerror=alert(1)><script>alert(1)</script>';
    const response = await handleContactRequest(
      jsonRequest({ ...validFields, message: html }),
      env,
    );
    assert.equal(response.status, 200);
    assert.equal(mail.sent[0].html, undefined);
    assert.match(mail.sent[0].text, /<img src=x onerror=alert\(1\)>/);
    assert.match(mail.sent[0].text, /<script>alert\(1\)<\/script>/);
  });

  it('rejects an oversized body', async () => {
    const { env, mail } = baseEnv();
    const response = await handleContactRequest(
      jsonRequest('{"name":"' + 'a'.repeat(9000) + '"}'),
      env,
    );
    assert.equal(response.status, 413);
    assert.equal(mail.sent.length, 0);
  });

  it('rejects each overlong field', async () => {
    mockTurnstile({ success: true });
    const { env, mail } = baseEnv();
    const cases = [
      { ...validFields, name: 'n'.repeat(81) },
      { ...validFields, email: `${'a'.repeat(250)}@x.co` },
      { ...validFields, topic: 'App support'.padEnd(41, 'x') },
      { ...validFields, message: 'm'.repeat(4001) },
    ];
    for (const body of cases) {
      const response = await handleContactRequest(jsonRequest(body), env);
      assert.equal(response.status, 400);
    }
    assert.equal(mail.sent.length, 0);
  });

  it('rejects a bad topic', async () => {
    mockTurnstile({ success: true });
    const { env, mail } = baseEnv();
    const response = await handleContactRequest(
      jsonRequest({ ...validFields, topic: 'Sales inquiry' }),
      env,
    );
    assert.equal(response.status, 400);
    assert.equal(mail.sent.length, 0);
  });

  it('rejects a bad email', async () => {
    mockTurnstile({ success: true });
    const { env, mail } = baseEnv();
    const response = await handleContactRequest(
      jsonRequest({ ...validFields, email: 'not-an-email' }),
      env,
    );
    assert.equal(response.status, 400);
    assert.equal(mail.sent.length, 0);
  });

  it('rejects a missing Turnstile token', async () => {
    const { env, mail } = baseEnv();
    const response = await handleContactRequest(
      jsonRequest({ ...validFields, turnstileToken: '' }),
      env,
    );
    assert.equal(response.status, 403);
    assert.equal(mail.sent.length, 0);
  });

  it('rejects a failed Turnstile check', async () => {
    mockTurnstile({ success: false, 'error-codes': ['invalid-input-response'] });
    const { env, mail } = baseEnv({ TURNSTILE_SECRET_KEY: FAIL_SECRET });
    const response = await handleContactRequest(jsonRequest(validFields), env);
    assert.equal(response.status, 403);
    assert.equal(mail.sent.length, 0);
  });

  it('fails closed when Turnstile is unavailable', async () => {
    globalThis.fetch = async () => {
      throw new Error('network down');
    };
    const { env, mail } = baseEnv();
    const response = await handleContactRequest(jsonRequest(validFields), env);
    assert.equal(response.status, 403);
    assert.equal(mail.sent.length, 0);
  });

  it('rejects a hostname or action mismatch for a real secret', async () => {
    mockTurnstile({ success: true, hostname: 'evil.example', action: 'contact' });
    const { env, mail } = baseEnv({ TURNSTILE_SECRET_KEY: 'real-secret-placeholder' });
    const badHost = await handleContactRequest(jsonRequest(validFields), env);
    assert.equal(badHost.status, 403);

    mockTurnstile({
      success: true,
      hostname: 'latewatchdefense.com',
      action: 'check',
    });
    const badAction = await handleContactRequest(jsonRequest(validFields), env);
    assert.equal(badAction.status, 403);
    assert.equal(mail.sent.length, 0);
  });

  it('returns 429 when the rate limit is hit', async () => {
    mockTurnstile({ success: true });
    const { env, mail } = baseEnv({
      CONTACT_RATE_LIMITER: {
        async limit() {
          return { success: false };
        },
      },
    });
    const response = await handleContactRequest(jsonRequest(validFields), env);
    assert.equal(response.status, 429);
    assert.equal(mail.sent.length, 0);
  });

  it('fails closed when the rate limiter is unavailable', async () => {
    mockTurnstile({ success: true });
    const { env, mail } = baseEnv({ CONTACT_RATE_LIMITER: null, CONTACT_MAIL: null });
    const response = await handleContactRequest(jsonRequest(validFields), env);
    assert.equal(response.status, 503);
    assert.equal(mail.sent.length, 0);
  });

  it('rejects the wrong method', async () => {
    const { env } = baseEnv();
    const response = await handleContactRequest(
      new Request(`${ORIGIN}/api/contact`, {
        method: 'GET',
        headers: { Origin: ORIGIN },
      }),
      env,
    );
    assert.equal(response.status, 405);
  });

  it('rejects the wrong origin', async () => {
    const { env, mail } = baseEnv();
    const response = await handleContactRequest(
      jsonRequest(validFields, { headers: { Origin: 'https://evil.example' } }),
      env,
    );
    assert.equal(response.status, 403);
    assert.equal(mail.sent.length, 0);
  });

  it('returns couldn\'t-send when the mail binding is missing', async () => {
    mockTurnstile({ success: true });
    const { env } = baseEnv({ EMAIL: null, CONTACT_MAIL: null });
    const response = await handleContactRequest(jsonRequest(validFields), env);
    assert.equal(response.status, 503);
    const payload = await response.json();
    assert.match(payload.error, /Couldn't send/);
    assert.match(payload.error, /support@latewatchdefense\.com/);
    assert.doesNotMatch(payload.error, /latewatchdefense@gmail\.com/);
  });

  it('returns couldn\'t-send when send fails', async () => {
    mockTurnstile({ success: true });
    const { env } = baseEnv({
      EMAIL: {
        async send() {
          throw new Error('E_DELIVERY_FAILED');
        },
      },
    });
    const response = await handleContactRequest(jsonRequest(validFields), env);
    assert.equal(response.status, 503);
    const payload = await response.json();
    assert.equal(payload.ok, undefined);
  });

  it('does not treat X-Forwarded-For as the visitor IP', async () => {
    mockTurnstile({ success: true });
    const keys = [];
    const { env } = baseEnv({
      CONTACT_RATE_LIMITER: {
        async limit({ key }) {
          keys.push(key);
          return { success: true };
        },
      },
    });
    const response = await handleContactRequest(
      jsonRequest(validFields, {
        headers: {
          'CF-Connecting-IP': '203.0.113.10',
          'X-Forwarded-For': '198.51.100.9',
        },
      }),
      env,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(keys, ['contact:203.0.113.10']);
  });
});

describe('latewatch-contact-mail Worker', () => {
  function mailRequest(body, headers = {}) {
    return new Request('https://contact-mail.internal/send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '203.0.113.10',
        ...headers,
      },
      body: JSON.stringify(body),
    });
  }

  it('sends with locked recipient, from, and reply-to', async () => {
    const mail = mockMail();
    const response = await handleContactMailRequest(mailRequest(validFields), {
      EMAIL: mail.binding,
      CONTACT_RATE_LIMITER: allowLimiter(),
    });
    assert.equal(response.status, 200);
    assert.equal(mail.sent[0].to, 'latewatchdefense@gmail.com');
    assert.deepEqual(mail.sent[0].from, {
      email: 'contact@latewatchdefense.com',
      name: 'Late Watch Defense™',
    });
    assert.equal(mail.sent[0].replyTo, 'alex@example.com');
  });

  it('rejects header injection and overlong fields', async () => {
    const mail = mockMail();
    const env = { EMAIL: mail.binding, CONTACT_RATE_LIMITER: allowLimiter() };
    const injected = await handleContactMailRequest(
      mailRequest({ ...validFields, email: 'alex@example.com\nBcc: attacker@example.com' }),
      env,
    );
    assert.equal(injected.status, 400);
    const overlong = await handleContactMailRequest(
      mailRequest({ ...validFields, name: 'n'.repeat(81) }),
      env,
    );
    assert.equal(overlong.status, 400);
    assert.equal(mail.sent.length, 0);
  });

  it('ignores X-Forwarded-For and requires CF-Connecting-IP', async () => {
    const mail = mockMail();
    const keys = [];
    const env = {
      EMAIL: mail.binding,
      CONTACT_RATE_LIMITER: {
        async limit({ key }) {
          keys.push(key);
          return { success: true };
        },
      },
    };
    const missing = await handleContactMailRequest(
      mailRequest(validFields, { 'CF-Connecting-IP': '', 'X-Forwarded-For': '198.51.100.9' }),
      env,
    );
    assert.equal(missing.status, 503);

    const ok = await handleContactMailRequest(
      mailRequest(validFields, { 'X-Forwarded-For': '198.51.100.9' }),
      env,
    );
    assert.equal(ok.status, 200);
    assert.deepEqual(keys, ['contact:203.0.113.10']);
  });

  it('fails closed without the mail binding or rate limiter', async () => {
    const noMail = await handleContactMailRequest(mailRequest(validFields), {
      CONTACT_RATE_LIMITER: allowLimiter(),
    });
    assert.equal(noMail.status, 503);

    const noLimit = await handleContactMailRequest(mailRequest(validFields), {
      EMAIL: mockMail().binding,
    });
    assert.equal(noLimit.status, 503);
  });
});
