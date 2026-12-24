/**
 * Writes dist/_routes.json and dist/_worker.js from src/data/cram-sheets.json
 * and src/lib/intel-feed.js. npm run build runs this after astro build.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sheets = JSON.parse(readFileSync(join(root, 'src/data/cram-sheets.json'), 'utf8'));
const intelSource = readFileSync(join(root, 'src/lib/intel-feed.js'), 'utf8').replace(
  /^export /gm,
  '',
);
const domainCheckSource = readFileSync(join(root, 'src/lib/domain-check.js'), 'utf8').replace(
  /^export /gm,
  '',
);
function stripModuleSyntax(source) {
  return source.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '').replace(/^export /gm, '');
}

const contactDeliverySource = stripModuleSyntax(
  readFileSync(join(root, 'src/lib/contact-delivery.js'), 'utf8'),
);
const contactSource = stripModuleSyntax(readFileSync(join(root, 'src/lib/contact.js'), 'utf8'));
const aasaSource = readFileSync(
  join(root, 'public/.well-known/apple-app-site-association'),
  'utf8',
);
JSON.parse(aasaSource);

if (!Array.isArray(sheets) || sheets.length === 0) {
  throw new Error('src/data/cram-sheets.json must be a non-empty array');
}

const allowlist = {};

for (const sheet of sheets) {
  const slug = String(sheet.slug ?? '')
    .trim()
    .toLowerCase();
  const fileId = String(sheet.pdfFileId ?? '').trim();

  if (!/^[a-z0-9-]+$/.test(slug)) {
    throw new Error(`Invalid cram sheet slug: ${sheet.slug}`);
  }

  if (!/^[A-Za-z0-9_-]+$/.test(fileId)) {
    throw new Error(`Invalid pdfFileId for ${slug}`);
  }

  if (allowlist[slug]) {
    throw new Error(`Duplicate cram sheet slug: ${slug}`);
  }

  allowlist[slug] = `https://drive.google.com/uc?export=download&id=${fileId}`;
}

const dist = join(root, 'dist');
mkdirSync(dist, { recursive: true });

const routes = {
  version: 1,
  include: [
    '/dl/*',
    '/api/intel.json',
    '/api/check',
    '/api/contact',
    '/.well-known/apple-app-site-association',
    '/app/*',
  ],
  exclude: [],
};
writeFileSync(join(dist, '_routes.json'), `${JSON.stringify(routes)}\n`);

const worker = `// Generated from src/data/cram-sheets.json, src/lib/intel-feed.js, src/lib/domain-check.js, src/lib/contact.js, and src/lib/contact-delivery.js by scripts/build-worker.mjs. Do not edit by hand.
${intelSource}

${domainCheckSource}

${contactDeliverySource}

${contactSource}

const ALLOWLIST = ${JSON.stringify(allowlist, null, 2)};

const AASA_BODY = ${JSON.stringify(aasaSource)};

const APP_STORE_FALLBACKS = [
  ["/app/secplus", "https://apps.apple.com/us/app/id6849712847"],
  ["/app/aplus", "https://apps.apple.com/us/app/id6849745193"],
  ["/app/scamcheck", "https://apps.apple.com/us/app/id6849992900"],
  ["/app/intel", "https://apps.apple.com/us/app/id6850427176"],
];

const PRIVATE_HEADERS = {
  "Cache-Control": "no-store",
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

function withSecurityHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function appleAppSiteAssociation() {
  return new Response(AASA_BODY, {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "public, max-age=3600",
    },
  });
}

function appStoreFallback(path) {
  for (const [prefix, target] of APP_STORE_FALLBACKS) {
    if (path === prefix || path.startsWith(prefix + "/")) {
      return redirect(target);
    }
  }
  return null;
}

function notFound() {
  return new Response("Not Found", {
    status: 404,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      ...PRIVATE_HEADERS,
    },
  });
}

function redirect(target) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: target,
      ...PRIVATE_HEADERS,
    },
  });
}

const INTEL_KV_CACHE_CONTROL = "public, max-age=300, s-maxage=900";

function intelKvResponse(request, body) {
  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": INTEL_KV_CACHE_CONTROL,
      "X-Intel-Source": "kv",
    },
  });
}

async function handleIntelJson(request, env) {
  if ((request.method === "GET" || request.method === "HEAD") && env?.INTEL_KV) {
    try {
      const cached = await env.INTEL_KV.get("intel:latest");
      if (cached) {
        const parsed = JSON.parse(cached);
        if (
          Object.prototype.hasOwnProperty.call(parsed, "infocon") &&
          Array.isArray(parsed.ransomwareKevs) &&
          Object.prototype.hasOwnProperty.call(parsed, "botnetPulse") &&
          Array.isArray(parsed.threatIntel) &&
          parsed.cloudStatus &&
          Array.isArray(parsed.cloudStatus.services)
        ) {
          return intelKvResponse(request, cached);
        }
      }
    } catch {
      // Unbound, empty, or failing KV falls through to the live fetch.
    }
  }

  const live = await handleIntelRequest(request);
  const headers = new Headers(live.headers);
  headers.set("X-Intel-Source", "live");
  return new Response(live.body, {
    status: live.status,
    statusText: live.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.length > 1 ? url.pathname.replace(/\\/+$/, "") : url.pathname;

    if (path === "/.well-known/apple-app-site-association") {
      if (request.method === "GET" || request.method === "HEAD") {
        return withSecurityHeaders(appleAppSiteAssociation());
      }
      return withSecurityHeaders(
        new Response("Method Not Allowed", {
          status: 405,
          headers: {
            Allow: "GET, HEAD",
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "public, max-age=3600",
          },
        }),
      );
    }

    if (path === "/api/intel.json") {
      return withSecurityHeaders(await handleIntelJson(request, env));
    }

    if (path === "/api/check") {
      return withSecurityHeaders(await handleCheckRequest(request, env));
    }

    if (path === "/api/contact") {
      return withSecurityHeaders(await handleContactRequest(request, env));
    }

    const appFallback = appStoreFallback(path);
    if (appFallback) {
      return appFallback;
    }

    const match = /^\\/dl\\/([^/]+)$/i.exec(path);

    if (!match) {
      return env.ASSETS.fetch(request);
    }

    let slug = match[1];
    try {
      slug = decodeURIComponent(slug);
    } catch {
      return notFound();
    }
    slug = slug.toLowerCase();

    const target = ALLOWLIST[slug];
    if (!target) {
      return notFound();
    }

    if (request.method === "HEAD") {
      return redirect(target);
    }

    if (request.method !== "GET") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: {
          Allow: "GET, HEAD",
          "Content-Type": "text/plain; charset=utf-8",
          ...PRIVATE_HEADERS,
        },
      });
    }

    if (env?.DB) {
      try {
        const now = new Date().toISOString();
        const day = now.slice(0, 10);
        const pending = env.DB.batch([
          env.DB.prepare(
            "INSERT INTO downloads (slug, total, last_download_at) VALUES (?1, 1, ?2) ON CONFLICT(slug) DO UPDATE SET total = total + 1, last_download_at = excluded.last_download_at",
          ).bind(slug, now),
          env.DB.prepare(
            "INSERT INTO downloads_daily (slug, day, count) VALUES (?1, ?2, 1) ON CONFLICT(slug, day) DO UPDATE SET count = count + 1",
          ).bind(slug, day),
        ]);
        const recorded = Promise.resolve(pending).catch(() => {});
        if (typeof ctx?.waitUntil === "function") {
          ctx.waitUntil(recorded);
        }
      } catch {
        // D1 errors must never break a download.
      }
    }

    return redirect(target);
  },
};
`;

writeFileSync(join(dist, '_worker.js'), worker);
console.log(
  `Wrote dist/_worker.js with ${Object.keys(allowlist).length} cram sheet slug(s), /api/intel.json, /api/check, /api/contact, apple-app-site-association, and /app/* fallbacks.`,
);
