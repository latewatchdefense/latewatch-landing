/**
 * Public URL & domain checker for POST /api/check.
 * Normalizes visitor input to a public hostname, verifies Turnstile, then
 * queries Cloudflare URL Scanner search and Domain Intelligence.
 * Never fetches the visitor-supplied URL.
 */

const CHECK_CACHE_TTL_SECONDS = 21600;
const INTEL_DOMAIN_MONTHLY_CAP = 80;
const INTEL_QUOTA_TTL_SECONDS = 3456000;
const CHECK_FETCH_TIMEOUT_MS = 8000;
const MAX_INPUT_LENGTH = 2048;
const MAX_TOKEN_LENGTH = 2048;
const MAX_BODY_BYTES = 8192;
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const UNCONFIGURED_ERROR = 'URL Checker backend not configured yet.';
const INVALID_INPUT_ERROR = 'Enter a public URL or domain.';
const TURNSTILE_ERROR = 'Verification failed. Refresh the widget and try again.';
const LOOKUP_ERROR = 'Lookup temporarily unavailable.';

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: JSON_HEADERS,
  });
}

function configuredSecret(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function backendConfigured(env) {
  return (
    configuredSecret(env?.TURNSTILE_SECRET_KEY) &&
    configuredSecret(env?.CF_INTEL_API_TOKEN) &&
    configuredSecret(env?.CF_ACCOUNT_ID)
  );
}

function isIpv4(hostname) {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostname);
  if (!match) return false;
  return match.slice(1).every((octet) => Number(octet) <= 255);
}

function isPublicHostname(hostname) {
  if (!hostname || hostname.length > 253) return false;
  if (!hostname.includes('.')) return false;
  const labels = hostname.split('.');
  if (labels.length < 2) return false;
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,63}$/.test(tld) && !/^xn--[a-z0-9-]{2,59}$/.test(tld)) return false;
  return labels.every((label) => {
    if (!label || label.length > 63) return false;
    if (label.startsWith('-') || label.endsWith('-')) return false;
    return /^[a-z0-9-]+$/.test(label) || /^xn--[a-z0-9-]+$/.test(label);
  });
}

export function normalizeCheckInput(raw) {
  const input = String(raw ?? '').trim();
  if (!input || input.length > MAX_INPUT_LENGTH) {
    return { ok: false, error: INVALID_INPUT_ERROR };
  }
  if (/[\s<>"'\\@]/.test(input)) {
    return { ok: false, error: INVALID_INPUT_ERROR };
  }

  let hostname = '';
  try {
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input) && !/^https?:\/\//i.test(input)) {
      return { ok: false, error: INVALID_INPUT_ERROR };
    }
    if (/^(javascript|data|file|blob|ftp):/i.test(input)) {
      return { ok: false, error: INVALID_INPUT_ERROR };
    }
    const candidate = /^https?:\/\//i.test(input)
      ? input
      : input.startsWith('//')
        ? `https:${input}`
        : `https://${input}`;
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { ok: false, error: INVALID_INPUT_ERROR };
    }
    hostname = String(url.hostname ?? '')
      .replace(/\.$/, '')
      .toLowerCase();
  } catch {
    return { ok: false, error: INVALID_INPUT_ERROR };
  }

  if (!hostname) {
    return { ok: false, error: INVALID_INPUT_ERROR };
  }
  if (hostname.includes(':') || hostname.startsWith('[')) {
    return { ok: false, error: INVALID_INPUT_ERROR };
  }
  if (isIpv4(hostname)) {
    return { ok: false, error: INVALID_INPUT_ERROR };
  }
  if (hostname === 'localhost' || hostname.endsWith('.localhost')) {
    return { ok: false, error: INVALID_INPUT_ERROR };
  }
  if (
    hostname === 'local' ||
    hostname.endsWith('.local') ||
    hostname === 'internal' ||
    hostname.endsWith('.internal') ||
    hostname === 'lan' ||
    hostname.endsWith('.lan') ||
    hostname === 'home' ||
    hostname.endsWith('.home') ||
    hostname === 'corp' ||
    hostname.endsWith('.corp')
  ) {
    return { ok: false, error: INVALID_INPUT_ERROR };
  }
  if (!isPublicHostname(hostname)) {
    return { ok: false, error: INVALID_INPUT_ERROR };
  }

  return { ok: true, domain: hostname };
}

async function checkFetchWithTimeout(url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readJsonBody(request) {
  const lengthHeader = request.headers.get('content-length');
  if (lengthHeader && Number(lengthHeader) > MAX_BODY_BYTES) {
    return { ok: false, error: 'Request body is too large.' };
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return { ok: false, error: 'Request body is too large.' };
  }
  try {
    const payload = JSON.parse(text);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return { ok: false, error: 'Send JSON with input and turnstileToken.' };
    }
    return { ok: true, payload };
  } catch {
    return { ok: false, error: 'Send JSON with input and turnstileToken.' };
  }
}

async function verifyTurnstile(token, secret, remoteip) {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    return false;
  }
  try {
    const body = new URLSearchParams({
      secret,
      response: token,
    });
    if (remoteip) body.set('remoteip', remoteip);
    const response = await checkFetchWithTimeout(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!response.ok) return false;
    const result = await response.json();
    return result?.success === true;
  } catch {
    return false;
  }
}

function monthKey(date = new Date()) {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `quota:intel-domain:${year}-${month}`;
}

async function kvGet(kv, key) {
  if (!kv || typeof kv.get !== 'function') return null;
  try {
    return await kv.get(key);
  } catch {
    return null;
  }
}

async function kvPut(kv, key, value, options) {
  if (!kv || typeof kv.put !== 'function') return;
  try {
    await kv.put(key, value, options);
  } catch {
    // Cache and quota writes must never break a lookup.
  }
}

async function readQuota(kv) {
  const raw = await kvGet(kv, monthKey());
  const count = Number.parseInt(String(raw ?? '0'), 10);
  return Number.isFinite(count) && count > 0 ? count : 0;
}

async function incrementQuota(kv, current) {
  await kvPut(kv, monthKey(), String(current + 1), {
    expirationTtl: INTEL_QUOTA_TTL_SECONDS,
  });
}

function checkHttpsUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    if (url.protocol !== 'https:') return null;
    return url.href;
  } catch {
    return null;
  }
}

function scanReportUrl(scan) {
  const uuid = String(scan?.task?.uuid || scan?._id || '').trim();
  if (/^[0-9a-f-]{36}$/i.test(uuid)) {
    return `https://radar.cloudflare.com/scan/${uuid}`;
  }
  return checkHttpsUrl(scan?.result);
}

function summarizeScanner(payload) {
  const results = Array.isArray(payload?.results) ? payload.results : [];
  const ranked = [...results].sort((a, b) => {
    const aTime = Date.parse(a?.task?.time ?? '') || 0;
    const bTime = Date.parse(b?.task?.time ?? '') || 0;
    return bTime - aTime;
  });
  const latest = ranked[0];
  if (!latest) {
    return {
      verdict: 'none',
      label: 'no recent public scan',
      malicious: null,
      scannedAt: null,
      reportUrl: null,
      pageUrl: null,
    };
  }
  const malicious = latest?.verdicts?.malicious === true;
  return {
    verdict: malicious ? 'malicious' : 'not flagged as malicious',
    label: malicious ? 'malicious' : 'not flagged as malicious',
    malicious,
    scannedAt: latest?.task?.time || null,
    reportUrl: scanReportUrl(latest),
    pageUrl: checkHttpsUrl(latest?.page?.url) || checkHttpsUrl(latest?.task?.url),
  };
}

function categoryNames(list) {
  if (!Array.isArray(list)) return [];
  const names = [];
  for (const item of list) {
    const name = String(item?.name ?? '').trim();
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

function resolvedValues(list) {
  if (!Array.isArray(list)) return [];
  const values = [];
  for (const item of list) {
    const value = String(item?.value ?? '').trim();
    if (value && !values.includes(value)) values.push(value);
  }
  return values;
}

function summarizeDomainIntel(payload, skipped, skipReason) {
  if (skipped) {
    return {
      available: false,
      skipped: true,
      skipReason: skipReason || 'quota',
      contentCategories: [],
      securityCategories: [],
      popularityRank: null,
      resolvedIps: [],
    };
  }
  const result = payload?.result;
  if (!result || typeof result !== 'object') {
    return {
      available: false,
      skipped: false,
      skipReason: null,
      contentCategories: [],
      securityCategories: [],
      popularityRank: null,
      resolvedIps: [],
    };
  }
  const rank = Number(result.popularity_rank);
  return {
    available: true,
    skipped: false,
    skipReason: null,
    contentCategories: categoryNames(result.content_categories),
    securityCategories: categoryNames(result.risk_types),
    popularityRank: Number.isFinite(rank) && rank > 0 ? rank : null,
    resolvedIps: resolvedValues(result.resolves_to_refs),
  };
}

async function queryUrlScanner(env, domain) {
  const accountId = encodeURIComponent(env.CF_ACCOUNT_ID.trim());
  const query = encodeURIComponent(`page.domain:${domain}`);
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/urlscanner/v2/search?q=${query}&size=3`;
  const response = await checkFetchWithTimeout(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${env.CF_INTEL_API_TOKEN.trim()}`,
    },
  });
  if (!response.ok) {
    throw new Error(`URL Scanner HTTP ${response.status}`);
  }
  return response.json();
}

async function queryDomainIntel(env, domain) {
  const accountId = encodeURIComponent(env.CF_ACCOUNT_ID.trim());
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/intel/domain?domain=${encodeURIComponent(domain)}`;
  const response = await checkFetchWithTimeout(url, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${env.CF_INTEL_API_TOKEN.trim()}`,
    },
  });
  if (!response.ok) {
    throw new Error(`Domain Intel HTTP ${response.status}`);
  }
  return response.json();
}

function publicPayload(record, cached) {
  return {
    domain: record.domain,
    lookedUpAt: record.lookedUpAt,
    cached,
    urlScanner: record.urlScanner,
    domainIntel: record.domainIntel,
    disclaimer:
      'This lookup surfaces public signals from Cloudflare URL Scanner and Cloudflare Domain Intelligence for informational use only. It does not guarantee that a site is safe or malicious.',
    sources: {
      urlScanner: 'https://developers.cloudflare.com/security-center/investigate/',
      domainIntel: 'https://developers.cloudflare.com/security-center/intel-apis/',
    },
  };
}

async function lookupDomain(env, domain) {
  const cacheKey = `check:${domain}`;
  const cachedRaw = await kvGet(env.INTEL_KV, cacheKey);
  if (cachedRaw) {
    try {
      const cached = JSON.parse(cachedRaw);
      if (cached?.domain === domain && cached?.urlScanner) {
        return publicPayload(cached, true);
      }
    } catch {
      // Ignore corrupt cache entries and refresh.
    }
  }

  const scannerPayload = await queryUrlScanner(env, domain);
  const urlScanner = summarizeScanner(scannerPayload);

  let domainIntel;
  const quota = await readQuota(env.INTEL_KV);
  if (quota >= INTEL_DOMAIN_MONTHLY_CAP) {
    domainIntel = summarizeDomainIntel(null, true, 'quota');
  } else {
    await incrementQuota(env.INTEL_KV, quota);
    try {
      const intelPayload = await queryDomainIntel(env, domain);
      domainIntel = summarizeDomainIntel(intelPayload, false, null);
    } catch {
      domainIntel = summarizeDomainIntel(null, false, null);
    }
  }

  const record = {
    domain,
    lookedUpAt: new Date().toISOString(),
    urlScanner,
    domainIntel,
  };
  await kvPut(env.INTEL_KV, cacheKey, JSON.stringify(record), {
    expirationTtl: CHECK_CACHE_TTL_SECONDS,
  });
  return publicPayload(record, false);
}

export async function handleCheckRequest(request, env) {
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

  if (!backendConfigured(env)) {
    return jsonResponse(503, { error: UNCONFIGURED_ERROR });
  }

  const parsed = await readJsonBody(request);
  if (!parsed.ok) {
    return jsonResponse(400, { error: parsed.error });
  }

  const normalized = normalizeCheckInput(parsed.payload.input);
  if (!normalized.ok) {
    return jsonResponse(400, { error: normalized.error });
  }

  const remoteip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    '';
  const verified = await verifyTurnstile(
    parsed.payload.turnstileToken,
    env.TURNSTILE_SECRET_KEY.trim(),
    remoteip,
  );
  if (!verified) {
    return jsonResponse(403, { error: TURNSTILE_ERROR });
  }

  try {
    const payload = await lookupDomain(env, normalized.domain);
    return jsonResponse(200, payload);
  } catch {
    return jsonResponse(502, { error: LOOKUP_ERROR });
  }
}
