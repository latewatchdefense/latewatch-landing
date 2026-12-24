/**
 * Cookie-free visit counter for POST /api/visit and GET/HEAD /api/visits.json.
 * Stores only a site key, a country code, a running total, and the first visit time.
 */

const LIVE_HOSTS = new Set(['latewatchdefense.com', 'www.latewatchdefense.com']);
const VISIT_NO_STORE = {
  'Cache-Control': 'no-store',
};
const VISITS_JSON_CACHE = 'public, max-age=10';

function jsonHeaders(cacheControl) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheControl,
  };
}

function methodNotAllowed(allow) {
  return new Response('Method Not Allowed', {
    status: 405,
    headers: {
      Allow: allow,
      'Content-Type': 'text/plain; charset=utf-8',
      ...VISIT_NO_STORE,
    },
  });
}

function visitSite(request) {
  let host = '';
  try {
    host = new URL(request.url).hostname.toLowerCase();
  } catch {
    host = '';
  }
  return LIVE_HOSTS.has(host) ? 'live' : 'preview';
}

function visitCountry(request) {
  const raw = request.cf && request.cf.country;
  if (typeof raw !== 'string') return 'XX';
  const code = raw.trim().toUpperCase();
  if (code === 'XX' || code === 'T1') return 'XX';
  if (!/^[A-Z]{2}$/.test(code)) return 'XX';
  return code;
}

function isSameOriginVisit(request) {
  const origin = request.headers.get('Origin');
  let selfOrigin = '';
  try {
    selfOrigin = new URL(request.url).origin;
  } catch {
    return false;
  }
  if (!origin || origin !== selfOrigin) return false;
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  if (fetchSite && fetchSite !== 'same-origin') return false;
  return true;
}

function unavailableVisits() {
  return new Response(JSON.stringify({ error: 'Visit counts are unavailable.' }), {
    status: 503,
    headers: jsonHeaders('no-store'),
  });
}

function countrySortName(code) {
  if (code === 'XX') return 'Unknown';
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

function sortCountries(rows) {
  const merged = new Map();
  for (const row of rows) {
    const raw = String(row.country || row.code || 'XX').toUpperCase();
    const code = /^[A-Z]{2}$/.test(raw) && raw !== 'T1' ? raw : 'XX';
    const total = Number(row.total) || 0;
    if (total < 1) continue;
    merged.set(code, (merged.get(code) || 0) + total);
  }
  return [...merged.entries()]
    .map(([code, total]) => ({ code, total }))
    .sort(
      (a, b) =>
        b.total - a.total ||
        countrySortName(a.code).localeCompare(countrySortName(b.code), 'en') ||
        a.code.localeCompare(b.code),
    )
    .slice(0, 260);
}

async function recordVisit(env, site, country) {
  if (!env || !env.DB) return;
  const now = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO visits_by_country (site, country, total, first_visit_at) VALUES (?1, ?2, 1, ?3) ON CONFLICT(site, country) DO UPDATE SET total = total + 1',
  )
    .bind(site, country, now)
    .run();
}

export async function handleVisitRequest(request, env) {
  if (request.method !== 'POST') {
    return methodNotAllowed('POST');
  }

  if (!isSameOriginVisit(request)) {
    return new Response('Forbidden', {
      status: 403,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        ...VISIT_NO_STORE,
      },
    });
  }

  try {
    await recordVisit(env, visitSite(request), visitCountry(request));
  } catch {
    // A missing table or D1 error must never change the 204 response.
  }

  return new Response(null, {
    status: 204,
    headers: VISIT_NO_STORE,
  });
}

export async function handleVisitsJsonRequest(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return methodNotAllowed('GET, HEAD');
  }

  if (!env || !env.DB) {
    return unavailableVisits();
  }

  try {
    const site = visitSite(request);
    const totals = await env.DB.prepare(
      'SELECT country, total, first_visit_at FROM visits_by_country WHERE site = ?1',
    )
      .bind(site)
      .all();
    const rows = Array.isArray(totals?.results) ? totals.results : [];
    let total = 0;
    let since = null;
    for (const row of rows) {
      total += Number(row.total) || 0;
      const first = row.first_visit_at;
      if (typeof first === 'string' && first && (since == null || first < since)) {
        since = first;
      }
    }
    const payload = {
      total,
      since,
      countries: sortCountries(rows),
    };
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(payload), {
      status: 200,
      headers: jsonHeaders(VISITS_JSON_CACHE),
    });
  } catch {
    return unavailableVisits();
  }
}
