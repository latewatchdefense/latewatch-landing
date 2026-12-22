/**
 * Same-origin CVE & threat intel aggregator for /api/intel.json.
 * Runs in the Cloudflare Pages worker and in local Astro dev/preview.
 */

const FETCH_TIMEOUT_MS = 6000;
const NVD_TIMEOUT_MS = 8000;
const USER_AGENT = 'LateWatchDefenseIntel/1.0 (+https://latewatchdefense.com/intel/)';
const KEV_LIMIT = 30;
const ADVISORY_LIMIT = 12;
const NEWS_LIMIT = 16;
const EXCERPT_LIMIT = 180;

const KEV_URL = 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json';
const EPSS_URL = 'https://api.first.org/data/v1/epss';
const NVD_CVE_URL = 'https://services.nvd.nist.gov/rest/json/cves/2.0';
const CISA_ADVISORIES_URL = 'https://www.cisa.gov/cybersecurity-advisories/all.xml';
const NCSC_ADVISORIES_URL = 'https://www.ncsc.gov.uk/api/1/services/v1/all-rss-feed.xml';
const INFOCON_URL = 'https://isc.sans.edu/api/infocon?json';
const FEODO_URL = 'https://feodotracker.abuse.ch/downloads/ipblocklist_recommended.json';
const RANSOMWARE_LIMIT = 8;
const TOP_EPSS_LIMIT = 8;
const INFOCON_LEVELS = new Set(['green', 'yellow', 'orange', 'red']);

const NEWS_FEEDS = [
  {
    source: 'SANS ISC',
    urls: ['https://isc.sans.edu/rssfeed_full.xml', 'https://isc.sans.edu/rssfeed.xml'],
  },
  { source: 'Krebs on Security', urls: ['https://krebsonsecurity.com/feed/'] },
  { source: 'The Record', urls: ['https://therecord.media/feed'] },
  { source: 'The Hacker News', urls: ['https://feeds.feedburner.com/TheHackersNews'] },
];

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
};

export const INTEL_CACHE_CONTROL = 'public, s-maxage=1800, stale-while-revalidate=3600';

function decodeEntities(value) {
  return String(value ?? '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/g, (match, entity) => {
    if (entity[0] === '#') {
      const hex = entity[1] === 'x' || entity[1] === 'X';
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
      try {
        return String.fromCodePoint(code);
      } catch {
        return '';
      }
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function stripHtml(value) {
  let text = String(value ?? '');
  text = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  text = decodeEntities(text);
  text = text.replace(/<script[\s\S]*?<\/script>/gi, ' ');
  text = text.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  text = text.replace(/<[^>]+>/g, ' ');
  text = decodeEntities(text);
  return text.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();
}

function excerpt(value, limit = EXCERPT_LIMIT) {
  const text = stripHtml(value);
  if (text.length <= limit) return text;
  const sliced = text.slice(0, limit - 1);
  const clipped = sliced.replace(/\s+\S*$/, '').trim() || sliced.trim();
  return `${clipped}…`;
}

function isHttpsUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    return url.protocol === 'https:';
  } catch {
    return false;
  }
}

function httpsUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:') return null;
    return url.href;
  } catch {
    return null;
  }
}

function firstHttpsUrl(value) {
  const matches = String(value ?? '').match(/https:\/\/[^\s<>"']+/gi) ?? [];
  for (const match of matches) {
    const cleaned = match.replace(/[),.;]+$/g, '');
    const url = httpsUrl(cleaned);
    if (url) return url;
  }
  return null;
}

function preferredAdvisoryUrl(notes, cveID) {
  const matches = String(notes ?? '').match(/https:\/\/[^\s<>"']+/gi) ?? [];
  const urls = [];
  for (const match of matches) {
    const url = httpsUrl(match.replace(/[),.;]+$/g, ''));
    if (url) urls.push(url);
  }
  const vendor = urls.find(
    (url) =>
      !url.includes('cisa.gov/news-events/directives') &&
      !url.includes('nvd.nist.gov/vuln/detail/') &&
      !url.includes('www.cisa.gov/known-exploited-vulnerabilities-catalog'),
  );
  if (vendor) return vendor;
  if (urls[0]) return urls[0];
  if (cveID) return `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cveID)}`;
  return 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog';
}

function innerXml(block, tag) {
  const pattern = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = pattern.exec(block);
  return match ? match[1] : '';
}

function attrValue(tagSource, attr) {
  const pattern = new RegExp(`${attr}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i');
  const match = pattern.exec(tagSource);
  return match ? match[2] || match[3] || '' : '';
}

function extractLink(block) {
  const rssLink = stripHtml(innerXml(block, 'link'));
  if (isHttpsUrl(rssLink)) return httpsUrl(rssLink);

  const linkTags = block.match(/<link\b[^>]*>/gi) ?? [];
  let fallback = null;
  for (const tag of linkTags) {
    const href = httpsUrl(decodeEntities(attrValue(tag, 'href')));
    if (!href) continue;
    const rel = attrValue(tag, 'rel').toLowerCase();
    if (!rel || rel === 'alternate') return href;
    if (!fallback) fallback = href;
  }
  if (fallback) return fallback;

  const guid = stripHtml(innerXml(block, 'guid') || innerXml(block, 'id'));
  return httpsUrl(guid);
}

function extractDate(block) {
  const raw =
    innerXml(block, 'pubDate') ||
    innerXml(block, 'published') ||
    innerXml(block, 'updated') ||
    innerXml(block, 'dc:date') ||
    innerXml(block, 'date');
  const text = stripHtml(raw);
  const time = Date.parse(text);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function looksLikeXmlFeed(text) {
  const sample = String(text ?? '').slice(0, 400).toLowerCase();
  return sample.includes('<rss') || sample.includes('<feed') || sample.includes('<rdf:rdf');
}

export function parseFeedItems(xml, source) {
  const text = String(xml ?? '');
  const blocks = [
    ...text.matchAll(/<item\b[\s\S]*?<\/item>/gi),
    ...text.matchAll(/<entry\b[\s\S]*?<\/entry>/gi),
  ].map((match) => match[0]);

  const items = [];
  for (const block of blocks) {
    const title = stripHtml(innerXml(block, 'title'));
    const url = extractLink(block);
    if (!title || !url) continue;
    const summary =
      innerXml(block, 'description') ||
      innerXml(block, 'summary') ||
      innerXml(block, 'content:encoded') ||
      innerXml(block, 'content');
    items.push({
      source,
      title,
      url,
      publishedAt: extractDate(block),
      excerpt: excerpt(summary),
    });
  }
  return items;
}

function normalizeUrl(url) {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();
    if (parsed.pathname.length > 1) parsed.pathname = parsed.pathname.replace(/\/+$/, '');
    return parsed.href;
  } catch {
    return String(url ?? '').trim().toLowerCase();
  }
}

function normalizeTitle(title) {
  return stripHtml(title).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function dedupeItems(items) {
  const seenUrl = new Set();
  const seenTitle = new Set();
  const unique = [];
  for (const item of items) {
    const urlKey = normalizeUrl(item.url);
    const titleKey = normalizeTitle(item.title);
    if (!urlKey || seenUrl.has(urlKey) || (titleKey && seenTitle.has(titleKey))) continue;
    seenUrl.add(urlKey);
    if (titleKey) seenTitle.add(titleKey);
    unique.push(item);
  }
  return unique;
}

function byPublishedDesc(a, b) {
  const aTime = a.publishedAt ? Date.parse(a.publishedAt) : 0;
  const bTime = b.publishedAt ? Date.parse(b.publishedAt) : 0;
  return bTime - aTime;
}

async function fetchWithTimeout(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: 'application/json, application/rss+xml, application/xml, text/xml, */*',
        'User-Agent': USER_AGENT,
      },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFirstXml(urls) {
  let lastError = null;
  for (const url of urls) {
    try {
      const text = await fetchWithTimeout(url);
      if (!looksLikeXmlFeed(text)) {
        lastError = new Error('Response was not an XML feed');
        continue;
      }
      return text;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError ?? new Error('Feed unavailable');
}

function asFloat(value) {
  const number = Number.parseFloat(value);
  return Number.isFinite(number) ? number : null;
}

function severityFromScore(score, metricKey) {
  if (score == null) return null;
  if (metricKey === 'cvssMetricV2') {
    if (score >= 7) return 'HIGH';
    if (score >= 4) return 'MEDIUM';
    return 'LOW';
  }
  if (score >= 9) return 'CRITICAL';
  if (score >= 7) return 'HIGH';
  if (score >= 4) return 'MEDIUM';
  if (score > 0) return 'LOW';
  return 'NONE';
}

function pickCvss(metrics) {
  const order = ['cvssMetricV40', 'cvssMetricV31', 'cvssMetricV30', 'cvssMetricV2'];
  for (const key of order) {
    const rows = Array.isArray(metrics?.[key]) ? metrics[key] : [];
    const primary = rows.find((row) => String(row?.type ?? '').toLowerCase() === 'primary') || rows[0];
    const data = primary?.cvssData;
    const score = asFloat(data?.baseScore);
    if (score == null) continue;
    const labeled = stripHtml(data?.baseSeverity).toUpperCase();
    return {
      cvssScore: Math.round(score * 10) / 10,
      cvssSeverity: labeled || severityFromScore(score, key),
      cvssVersion: stripHtml(data?.version) || null,
    };
  }
  return { cvssScore: null, cvssSeverity: null, cvssVersion: null };
}

function sanitizeKev(entry, epssMap, cvssMap = new Map()) {
  const cveID = stripHtml(entry?.cveID);
  if (!/^CVE-\d{4}-\d+$/i.test(cveID)) return null;
  const id = cveID.toUpperCase();
  const score = epssMap.get(id) ?? { epss: null, percentile: null };
  const cvss = cvssMap.get(id) ?? { cvssScore: null, cvssSeverity: null, cvssVersion: null };
  const notes = stripHtml(entry?.notes);
  return {
    cveID: id,
    vendorProject: stripHtml(entry?.vendorProject),
    product: stripHtml(entry?.product),
    vulnerabilityName: stripHtml(entry?.vulnerabilityName),
    dateAdded: stripHtml(entry?.dateAdded) || null,
    dueDate: stripHtml(entry?.dueDate) || null,
    shortDescription: excerpt(entry?.shortDescription, 280),
    requiredAction: excerpt(entry?.requiredAction, 320),
    knownRansomwareCampaignUse: stripHtml(entry?.knownRansomwareCampaignUse) || 'Unknown',
    cwes: Array.isArray(entry?.cwes)
      ? entry.cwes.map((cwe) => stripHtml(cwe)).filter((cwe) => /^CWE-\d+$/i.test(cwe))
      : [],
    notes,
    advisoryUrl: preferredAdvisoryUrl(entry?.notes, cveID),
    nvdUrl: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(id)}`,
    epss: score.epss,
    percentile: score.percentile,
    cvssScore: cvss.cvssScore,
    cvssSeverity: cvss.cvssSeverity,
    cvssVersion: cvss.cvssVersion,
  };
}

async function loadKev() {
  const text = await fetchWithTimeout(KEV_URL);
  const payload = JSON.parse(text);
  const vulnerabilities = Array.isArray(payload?.vulnerabilities) ? payload.vulnerabilities : [];
  if (vulnerabilities.length === 0) throw new Error('KEV catalog was empty');
  return vulnerabilities;
}

function recentKevs(vulnerabilities) {
  return [...vulnerabilities]
    .sort((a, b) => String(b?.dateAdded ?? '').localeCompare(String(a?.dateAdded ?? '')))
    .slice(0, KEV_LIMIT);
}

function ransomwareKevs(vulnerabilities, epssMap, cvssMap) {
  return vulnerabilities
    .filter((entry) => String(entry?.knownRansomwareCampaignUse ?? '').toLowerCase() === 'known')
    .sort((a, b) => String(b?.dateAdded ?? '').localeCompare(String(a?.dateAdded ?? '')))
    .slice(0, RANSOMWARE_LIMIT)
    .map((entry) => sanitizeKev(entry, epssMap, cvssMap))
    .filter(Boolean);
}

async function loadInfocon() {
  const text = await fetchWithTimeout(INFOCON_URL);
  const payload = JSON.parse(text);
  const status = stripHtml(payload?.status).toLowerCase();
  if (!INFOCON_LEVELS.has(status)) throw new Error('InfoCon status unavailable');
  return status;
}

async function loadFeodoPulse() {
  const text = await fetchWithTimeout(FEODO_URL);
  const rows = JSON.parse(text);
  if (!Array.isArray(rows)) throw new Error('Feodo Tracker payload was not a list');
  const families = new Map();
  let activeC2 = 0;
  for (const row of rows) {
    const status = stripHtml(row?.status).toLowerCase();
    if (status && status !== 'online') continue;
    activeC2 += 1;
    const family = stripHtml(row?.malware) || 'Unknown';
    families.set(family, (families.get(family) || 0) + 1);
  }
  return {
    source: 'Feodo Tracker recommended blocklist',
    activeC2,
    families: [...families.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 6)
      .map(([name, count]) => ({ name, count })),
  };
}

function topEpssFrom(kevs) {
  return [...kevs]
    .filter((entry) => typeof entry.epss === 'number')
    .sort((a, b) => b.epss - a.epss || String(a.cveID).localeCompare(String(b.cveID)))
    .slice(0, TOP_EPSS_LIMIT)
    .map((entry) => ({
      cveID: entry.cveID,
      vendorProject: entry.vendorProject,
      product: entry.product,
      epss: entry.epss,
      percentile: entry.percentile,
      nvdUrl: entry.nvdUrl,
    }));
}

async function loadEpss(cveIDs) {
  if (!cveIDs.length) return new Map();
  const url = `${EPSS_URL}?cve=${cveIDs.map(encodeURIComponent).join(',')}`;
  const text = await fetchWithTimeout(url);
  const payload = JSON.parse(text);
  const rows = Array.isArray(payload?.data) ? payload.data : [];
  const map = new Map();
  for (const row of rows) {
    const cve = stripHtml(row?.cve).toUpperCase();
    if (!cve) continue;
    map.set(cve, {
      epss: asFloat(row?.epss),
      percentile: asFloat(row?.percentile),
    });
  }
  return map;
}

async function loadNvdCvss(cveIDs) {
  if (!cveIDs.length) return new Map();
  const url = `${NVD_CVE_URL}?cveIds=${cveIDs.map(encodeURIComponent).join(',')}`;
  const text = await fetchWithTimeout(url, NVD_TIMEOUT_MS);
  const payload = JSON.parse(text);
  const rows = Array.isArray(payload?.vulnerabilities) ? payload.vulnerabilities : [];
  const map = new Map();
  for (const row of rows) {
    const cve = stripHtml(row?.cve?.id).toUpperCase();
    if (!/^CVE-\d{4}-\d+$/i.test(cve)) continue;
    map.set(cve, pickCvss(row?.cve?.metrics));
  }
  return map;
}

async function loadAdvisoryFeed(url, source) {
  const xml = await fetchFirstXml([url]);
  const items = parseFeedItems(xml, source);
  if (items.length === 0) throw new Error(`${source} returned no items`);
  return items;
}

async function loadNewsFeed(feed) {
  const xml = await fetchFirstXml(feed.urls);
  const items = parseFeedItems(xml, feed.source);
  if (items.length === 0) throw new Error(`${feed.source} returned no items`);
  return items;
}

function statusFrom(result, items) {
  if (result.status !== 'fulfilled') return 'error';
  if (!items || items.length === 0) return 'error';
  return 'ok';
}

export async function buildIntelPayload() {
  const [kevResult, cisaResult, ncscResult, infoconResult, feodoResult, ...newsResults] =
    await Promise.allSettled([
      loadKev(),
      loadAdvisoryFeed(CISA_ADVISORIES_URL, 'CISA'),
      loadAdvisoryFeed(NCSC_ADVISORIES_URL, 'UK NCSC'),
      loadInfocon(),
      loadFeodoPulse(),
      ...NEWS_FEEDS.map((feed) => loadNewsFeed(feed)),
    ]);

  const catalog = kevResult.status === 'fulfilled' ? kevResult.value : [];
  const rawKevs = recentKevs(catalog);
  const cveIDs = rawKevs.map((entry) => stripHtml(entry?.cveID)).filter(Boolean);
  let epssMap = new Map();
  let epssStatus = 'error';
  let cvssMap = new Map();
  let cvssStatus = 'error';
  if (cveIDs.length > 0) {
    const [epssResult, cvssResult] = await Promise.allSettled([loadEpss(cveIDs), loadNvdCvss(cveIDs)]);
    if (epssResult.status === 'fulfilled') {
      epssMap = epssResult.value;
      epssStatus = epssMap.size > 0 ? 'ok' : 'error';
    }
    if (cvssResult.status === 'fulfilled') {
      cvssMap = cvssResult.value;
      cvssStatus = cvssMap.size > 0 ? 'ok' : 'error';
    }
  }

  const kevs = rawKevs.map((entry) => sanitizeKev(entry, epssMap, cvssMap)).filter(Boolean);
  const ransomware = ransomwareKevs(catalog, epssMap, cvssMap);
  const topEpss = topEpssFrom(kevs);
  const infocon = infoconResult.status === 'fulfilled' ? infoconResult.value : null;
  const botnetPulse = feodoResult.status === 'fulfilled' ? feodoResult.value : null;

  const advisoryItems = [];
  if (cisaResult.status === 'fulfilled') advisoryItems.push(...cisaResult.value);
  if (ncscResult.status === 'fulfilled') advisoryItems.push(...ncscResult.value);
  const advisories = dedupeItems(advisoryItems).sort(byPublishedDesc).slice(0, ADVISORY_LIMIT);

  const newsItems = [];
  let newsFailed = false;
  for (const result of newsResults) {
    if (result.status === 'fulfilled') newsItems.push(...result.value);
    else newsFailed = true;
  }
  const news = dedupeItems(newsItems).sort(byPublishedDesc).slice(0, NEWS_LIMIT);

  const advisoriesFailed = cisaResult.status !== 'fulfilled' || ncscResult.status !== 'fulfilled';

  return {
    fetchedAt: new Date().toISOString(),
    feedsStatus: {
      kev: statusFrom(kevResult, kevs),
      epss: epssStatus,
      cvss: cvssStatus,
      advisories: advisoriesFailed || advisories.length === 0 ? 'error' : 'ok',
      news: newsFailed || news.length === 0 ? 'error' : 'ok',
      infocon: infocon ? 'ok' : 'error',
      feodo: botnetPulse ? 'ok' : 'error',
    },
    kevs,
    advisories,
    news,
    infocon,
    topEpss,
    ransomwareKevs: ransomware,
    botnetPulse,
  };
}

export async function handleIntelRequest(request) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', {
      status: 405,
      headers: {
        Allow: 'GET, HEAD',
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  try {
    const payload = await buildIntelPayload();
    const body = JSON.stringify(payload);
    return new Response(request.method === 'HEAD' ? null : body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': INTEL_CACHE_CONTROL,
      },
    });
  } catch {
    const fallback = {
      fetchedAt: new Date().toISOString(),
      feedsStatus: {
        kev: 'error',
        epss: 'error',
        cvss: 'error',
        advisories: 'error',
        news: 'error',
        infocon: 'error',
        feodo: 'error',
      },
      kevs: [],
      advisories: [],
      news: [],
      infocon: null,
      topEpss: [],
      ransomwareKevs: [],
      botnetPulse: null,
    };
    return new Response(request.method === 'HEAD' ? null : JSON.stringify(fallback), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
      },
    });
  }
}
