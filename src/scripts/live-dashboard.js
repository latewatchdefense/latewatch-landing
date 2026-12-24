const SNAPSHOT_URL = '/data/live-intel-snapshot.json';
const LIVE_URL = '/api/intel.json';
const SLIDE_MS = 20000;
const THREAT_MS = 12000;
const THREAT_PAGE_SIZE = 5;
const REFRESH_MS = 15 * 60 * 1000;
const TICKER_PX_PER_SEC = 48;
const TICKER_MIN_DURATION_S = 160;
const ADVISORY_ROWS = 8;
const NEWS_ROWS = 8;
const EPSS_ROWS = 8;
const RANSOM_ROWS = 8;
const VENDOR_ROWS = 8;

const THREAT_CHIPS = [
  { id: 'ALL', label: 'ALL' },
  { id: 'RANSOMWARE', label: 'RANSOM' },
  { id: 'ZERO-DAY', label: '0-DAY' },
  { id: 'BREACH', label: 'BREACH' },
  { id: 'APT', label: 'APT' },
  { id: 'MALWARE', label: 'MALWARE' },
  { id: 'PHISHING', label: 'PHISH' },
  { id: 'VULNERABILITY', label: 'VULN' },
  { id: 'LAW ENFORCEMENT', label: 'LAW' },
  { id: 'CISA ADVISORY', label: 'CISA' },
  { id: 'SECURITY NEWS', label: 'NEWS' },
];

const THREAT_COLORS = {
  RANSOMWARE: '#ff4562',
  'ZERO-DAY': '#f97316',
  BREACH: '#f59e0b',
  APT: '#a78bfa',
  MALWARE: '#fb7185',
  PHISHING: '#38bdf8',
  VULNERABILITY: '#818cf8',
  'LAW ENFORCEMENT': '#34d399',
  'CISA ADVISORY': '#58a6ff',
  'SECURITY NEWS': '#c4b5fd',
};

const state = {
  kevs: [],
  advisories: [],
  news: [],
  topEpss: [],
  ransomwareKevs: [],
  infocon: null,
  botnetPulse: null,
  threatIntel: [],
  cloudStatus: null,
  index: 0,
  paused: false,
  source: 'snapshot',
  slideStarted: 0,
  threatPage: 0,
  threatPaused: false,
  threatFilter: 'ALL',
  threatStarted: 0,
};

function isHttpsUrl(value) {
  try {
    return new URL(String(value ?? '')).protocol === 'https:';
  } catch {
    return false;
  }
}

function cleanHeadline(value) {
  return String(value ?? '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/,\s*\((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+[A-Za-z]{3}\s+\d{1,2}(?:st|nd|rd|th)?\)\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatDay(value) {
  if (!value) return '';
  const date = String(value).includes('T') ? new Date(value) : new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function severityOf(entry) {
  const labeled = String(entry?.cvssSeverity ?? '').toUpperCase();
  if (labeled === 'CRITICAL' || labeled === 'HIGH' || labeled === 'MEDIUM' || labeled === 'LOW') {
    return labeled;
  }
  const score = Number(entry?.cvssScore);
  if (Number.isFinite(score)) {
    if (score >= 9) return 'CRITICAL';
    if (score >= 7) return 'HIGH';
    if (score >= 4) return 'MEDIUM';
    if (score > 0) return 'LOW';
  }
  return 'HIGH';
}

function severityKey(entry) {
  const severity = severityOf(entry);
  if (severity === 'CRITICAL') return 'critical';
  if (severity === 'MEDIUM' || severity === 'LOW') return 'medium';
  return 'high';
}

function ransomwareKnown(entry) {
  return String(entry?.knownRansomwareCampaignUse ?? '').toLowerCase() === 'known';
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  return node;
}

function externalLink(href, text, className) {
  const link = el('a', className, text);
  if (isHttpsUrl(href)) {
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  return link;
}

function clockFormat(timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

const clocks = {
  et: clockFormat('America/New_York'),
  ct: clockFormat('America/Chicago'),
  utc: clockFormat('UTC'),
};

function tickClocks() {
  const now = new Date();
  const et = document.getElementById('clock-et');
  const ct = document.getElementById('clock-ct');
  const utc = document.getElementById('clock-utc');
  if (et) et.textContent = clocks.et.format(now);
  if (ct) ct.textContent = clocks.ct.format(now);
  if (utc) utc.textContent = clocks.utc.format(now);
}

function jumpToCve(cveID) {
  const idx = state.kevs.findIndex((entry) => entry.cveID === cveID);
  if (idx < 0) return false;
  state.index = idx;
  state.slideStarted = performance.now();
  renderSpotlight();
  renderExploits();
  return true;
}

function renderFeedList(rootId, items, limit, emptyCopy, badgeFor) {
  const root = document.getElementById(rootId);
  if (!root) return;
  root.replaceChildren();
  const rows = (items || []).filter((item) => cleanHeadline(item?.title)).slice(0, limit);
  if (rows.length === 0) {
    root.append(el('li', 'news-row', emptyCopy));
    return;
  }
  for (const item of rows) {
    const row = el('li', 'news-row');
    const badge = badgeFor(item);
    row.append(el('span', `badge ${badge.className}`, badge.label));
    const title = cleanHeadline(item.title);
    if (isHttpsUrl(item.url)) row.append(externalLink(item.url, title, 'headline'));
    else row.append(el('span', 'headline', title));
    row.append(el('span', 'news-meta', [item.source, formatDay(item.publishedAt)].filter(Boolean).join(' · ')));
    root.append(row);
  }
}

function renderNews() {
  renderFeedList(
    'advisory-list',
    state.advisories,
    ADVISORY_ROWS,
    'Government advisories are unavailable right now.',
    (item) => ({
      label: item.source === 'UK NCSC' ? 'UK NCSC' : 'CISA',
      className: 'badge-advisory',
    }),
  );
  renderFeedList(
    'news-list',
    state.news,
    NEWS_ROWS,
    'Security headlines are unavailable right now.',
    () => ({ label: 'NEWS', className: 'badge-news' }),
  );
}

function dialSvg(entry) {
  const score = Number(entry?.cvssScore);
  const hasScore = Number.isFinite(score);
  const severity = severityOf(entry);
  const color = severity === 'CRITICAL' ? '#FF4562' : severity === 'HIGH' ? '#F99C00' : '#6366F1';
  const pct = hasScore ? Math.max(0, Math.min(1, score / 10)) : 0.15;
  const radius = 28;
  const circ = 2 * Math.PI * radius;
  const svg = svgEl('svg', { viewBox: '0 0 72 72', 'aria-hidden': 'true' });
  svg.append(
    svgEl('circle', {
      cx: 36,
      cy: 36,
      r: radius,
      fill: 'none',
      stroke: 'rgba(167,176,214,0.2)',
      'stroke-width': 6,
    }),
  );
  svg.append(
    svgEl('circle', {
      cx: 36,
      cy: 36,
      r: radius,
      fill: 'none',
      stroke: color,
      'stroke-width': 6,
      'stroke-linecap': 'butt',
      'stroke-dasharray': `${(circ * pct).toFixed(2)} ${circ.toFixed(2)}`,
      transform: 'rotate(-90 36 36)',
    }),
  );
  const text = svgEl('text', {
    x: 36,
    y: 40,
    'text-anchor': 'middle',
    fill: '#F4F7FF',
    'font-size': 14,
    'font-family': 'JetBrains Mono, monospace',
  });
  text.textContent = hasScore ? score.toFixed(1) : '—';
  svg.append(text);
  const wrap = document.createElement('div');
  wrap.append(svg, el('span', 'dial-score', hasScore ? `CVSS ${score.toFixed(1)}` : severity));
  return wrap;
}

function renderSpotlight() {
  const kevs = state.kevs;
  const card = document.getElementById('spotlight');
  if (!card) return;
  if (kevs.length === 0) {
    card.dataset.severity = 'high';
    return;
  }
  const entry = kevs[state.index] || kevs[0];
  card.dataset.severity = severityKey(entry);
  const count = document.getElementById('slide-count');
  const id = document.getElementById('cve-id');
  const vendor = document.getElementById('vendor-line');
  const meta = document.getElementById('spot-meta');
  const copy = document.getElementById('spot-copy');
  const facts = document.getElementById('spot-facts');
  const action = document.getElementById('action-strip');
  const dial = document.getElementById('cvss-dial');
  if (count) count.textContent = `${String(state.index + 1).padStart(2, '0')} / ${String(kevs.length).padStart(2, '0')}`;
  if (id) {
    id.textContent = entry.cveID || 'CVE';
    const href = isHttpsUrl(entry.nvdUrl)
      ? entry.nvdUrl
      : isHttpsUrl(entry.advisoryUrl)
        ? entry.advisoryUrl
        : 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog';
    id.href = href;
    id.target = '_blank';
    id.rel = 'noopener noreferrer';
  }
  if (vendor) {
    vendor.textContent = [entry.vendorProject, entry.product].filter(Boolean).join(' · ') || 'Vendor not listed';
  }
  if (meta) {
    const bits = [];
    if (typeof entry.epss === 'number') bits.push(`EPSS ${(entry.epss * 100).toFixed(1)}%`);
    if (ransomwareKnown(entry)) bits.push('Ransomware-linked');
    if (entry.dueDate) bits.push(`Due ${formatDay(entry.dueDate)}`);
    meta.textContent = bits.join(' · ');
  }
  if (copy) copy.textContent = entry.shortDescription || entry.vulnerabilityName || 'No description published.';
  if (facts) {
    facts.replaceChildren();
    const rows = [
      ['Vulnerability', entry.vulnerabilityName || 'Not listed'],
      ['Added to KEV', formatDay(entry.dateAdded) || '—'],
      ['CISA due date', formatDay(entry.dueDate) || '—'],
      ['EPSS', typeof entry.epss === 'number' ? `${(entry.epss * 100).toFixed(1)}%` : 'Unscored'],
      ['Ransomware use', ransomwareKnown(entry) ? 'Known' : entry.knownRansomwareCampaignUse || 'Unknown'],
    ];
    for (const [label, value] of rows) {
      const wrap = el('div', 'spot-fact');
      wrap.append(el('dt', '', label), el('dd', '', value));
      facts.append(wrap);
    }
  }
  if (action) {
    action.replaceChildren();
    action.append(
      el('strong', '', 'DEFENSE ACTION: '),
      document.createTextNode(entry.requiredAction || 'Apply vendor mitigations and monitor the CISA KEV due date.'),
    );
  }
  if (dial) dial.replaceChildren(dialSvg(entry));
}

function renderSeverity() {
  const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0 };
  for (const entry of state.kevs) {
    const severity = severityOf(entry);
    if (severity === 'CRITICAL') counts.CRITICAL += 1;
    else if (severity === 'MEDIUM' || severity === 'LOW') counts.MEDIUM += 1;
    else counts.HIGH += 1;
  }
  const total = Math.max(1, state.kevs.length);
  const crit = document.getElementById('sev-crit');
  const high = document.getElementById('sev-high');
  const med = document.getElementById('sev-med');
  if (crit) crit.textContent = String(counts.CRITICAL);
  if (high) high.textContent = String(counts.HIGH);
  if (med) med.textContent = String(counts.MEDIUM);
  const barCrit = document.getElementById('sev-bar-crit');
  const barHigh = document.getElementById('sev-bar-high');
  const barMed = document.getElementById('sev-bar-med');
  if (barCrit) barCrit.style.width = `${(counts.CRITICAL / total) * 100}%`;
  if (barHigh) barHigh.style.width = `${(counts.HIGH / total) * 100}%`;
  if (barMed) barMed.style.width = `${(counts.MEDIUM / total) * 100}%`;
}

function renderExploits() {
  const root = document.getElementById('exploit-list');
  if (!root) return;
  root.replaceChildren();
  if (state.kevs.length === 0) {
    root.append(el('li', '', 'No KEV entries loaded.'));
    return;
  }
  for (let i = 1; i <= 3; i += 1) {
    const idx = (state.index + i) % state.kevs.length;
    const entry = state.kevs[idx];
    const item = el('li');
    const button = el('button', 'exploit-item');
    button.type = 'button';
    if (i === 1) button.append(el('span', 'up-next', 'UP NEXT'));
    button.append(el('strong', '', entry.cveID || 'CVE'));
    button.append(
      el('span', 'meta', [entry.vendorProject, entry.product].filter(Boolean).join(' · ') || 'Vendor not listed'),
    );
    button.addEventListener('click', () => jumpToCve(entry.cveID));
    item.append(button);
    root.append(item);
  }
}

function renderVendors() {
  const root = document.getElementById('vendor-list');
  if (!root) return;
  root.replaceChildren();
  const counts = new Map();
  for (const entry of state.kevs) {
    const vendor = String(entry.vendorProject || 'Unknown').trim() || 'Unknown';
    counts.set(vendor, (counts.get(vendor) || 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, VENDOR_ROWS);
  const max = top[0]?.[1] || 1;
  for (const [vendor, count] of top) {
    const row = el('li', 'vendor-row');
    const head = el('header');
    head.append(el('span', '', vendor), el('span', '', String(count)));
    const track = el('div', 'vendor-track');
    const bar = el('i');
    bar.style.width = `${Math.max(8, (count / max) * 100)}%`;
    track.append(bar);
    row.append(head, track);
    root.append(row);
  }
}

function renderEpss() {
  const root = document.getElementById('epss-list');
  if (!root) return;
  root.replaceChildren();
  const rows =
    state.topEpss.length > 0
      ? state.topEpss
      : [...state.kevs]
          .filter((entry) => typeof entry.epss === 'number')
          .sort((a, b) => b.epss - a.epss)
          .slice(0, EPSS_ROWS);
  if (rows.length === 0) {
    root.append(el('li', 'rank-row', 'EPSS scores are unavailable right now.'));
    return;
  }
  for (const entry of rows.slice(0, EPSS_ROWS)) {
    const item = el('li', 'rank-row');
    const pct = typeof entry.epss === 'number' ? entry.epss * 100 : 0;
    if (isHttpsUrl(entry.nvdUrl)) item.append(externalLink(entry.nvdUrl, entry.cveID || 'CVE'));
    else item.append(el('span', '', entry.cveID || 'CVE'));
    item.append(
      el(
        'span',
        'rank-meta',
        `${pct.toFixed(1)}% · ${[entry.vendorProject, entry.product].filter(Boolean).join(' · ') || 'KEV'}`,
      ),
    );
    const track = el('div', 'vendor-track');
    const bar = el('i');
    bar.style.width = `${Math.max(6, Math.min(100, pct))}%`;
    track.append(bar);
    item.append(track);
    root.append(item);
  }
}

function renderRansomware() {
  const root = document.getElementById('ransom-list');
  if (!root) return;
  root.replaceChildren();
  const rows = (state.ransomwareKevs || []).slice(0, RANSOM_ROWS);
  if (rows.length === 0) {
    root.append(el('li', 'rank-row', 'No ransomware-linked KEVs are listed in the current catalog slice.'));
    return;
  }
  for (const entry of rows) {
    const item = el('li', 'rank-row');
    const button = el('button', '', entry.cveID || 'CVE');
    button.type = 'button';
    button.addEventListener('click', () => {
      if (!jumpToCve(entry.cveID) && isHttpsUrl(entry.nvdUrl)) {
        window.open(entry.nvdUrl, '_blank', 'noopener,noreferrer');
      }
    });
    item.append(button);
    item.append(
      el(
        'span',
        'rank-meta',
        `${[entry.vendorProject, entry.product].filter(Boolean).join(' · ') || 'KEV'} · Due ${formatDay(entry.dueDate) || '—'}`,
      ),
    );
    root.append(item);
  }
}

function renderInfocon() {
  const pill = document.getElementById('infocon-pill');
  if (!pill) return;
  const level = String(state.infocon || '').toLowerCase();
  if (!level) {
    pill.dataset.level = 'unknown';
    pill.textContent = 'INFOCON: —';
    return;
  }
  pill.dataset.level = level;
  pill.textContent = `INFOCON: ${level.toUpperCase()}`;
}

function relativeAge(value) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '';
  const delta = Math.max(0, Date.now() - time);
  const minutes = Math.round(delta / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function isFreshThreat(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) && Date.now() - time < 3 * 60 * 60 * 1000;
}

function filteredThreats() {
  const items = Array.isArray(state.threatIntel) ? state.threatIntel : [];
  if (state.threatFilter === 'ALL') return items;
  return items.filter((item) => {
    const category = item?.category === 'THREAT INTEL' ? 'SECURITY NEWS' : item?.category;
    return category === state.threatFilter;
  });
}

function threatPageCount(items) {
  return Math.max(1, Math.ceil(items.length / THREAT_PAGE_SIZE));
}

function renderThreatChips() {
  const root = document.getElementById('threat-chips');
  if (!root) return;
  root.replaceChildren();
  const counts = new Map();
  for (const item of state.threatIntel || []) {
    const category = item?.category === 'THREAT INTEL' ? 'SECURITY NEWS' : item?.category || 'SECURITY NEWS';
    counts.set(category, (counts.get(category) || 0) + 1);
  }
  for (const chip of THREAT_CHIPS) {
    const button = el('button', 'threat-chip', chip.id === 'ALL' ? `ALL ${state.threatIntel.length}` : `${chip.label} ${counts.get(chip.id) || 0}`);
    button.type = 'button';
    button.dataset.category = chip.id;
    if (state.threatFilter === chip.id) button.classList.add('is-active');
    if (chip.id !== 'ALL') button.style.color = THREAT_COLORS[chip.id] || '#c4b5fd';
    button.addEventListener('click', () => {
      state.threatFilter = chip.id;
      state.threatPage = 0;
      state.threatStarted = performance.now();
      renderThreats();
    });
    root.append(button);
  }
}

function threatCard(item, active) {
  const card = el('article', active ? 'threat-card is-active' : 'threat-card is-compact');
  const color = THREAT_COLORS[item.category] || '#a78bfa';
  card.style.setProperty('--threat-accent', color);
  const meta = el('div', 'threat-card-meta');
  const badge = el('span', 'threat-badge', item.category === 'THREAT INTEL' ? 'SECURITY NEWS' : item.category || 'SECURITY NEWS');
  badge.style.color = color;
  meta.append(badge);
  if (isFreshThreat(item.publishedAt)) meta.append(el('span', 'threat-new', 'NEW'));
  const age = relativeAge(item.publishedAt);
  if (age) meta.append(el('span', 'threat-age', age));
  card.append(meta);
  const title = cleanHeadline(item.title);
  if (isHttpsUrl(item.url)) card.append(externalLink(item.url, title, 'headline'));
  else card.append(el('span', 'headline', title));
  if (active && item.summary) card.append(el('p', 'threat-summary', item.summary));
  else if (item.summary) card.append(el('p', 'threat-summary', item.summary));
  card.append(el('span', 'threat-source', item.source || 'SOURCE'));
  return card;
}

function renderThreats() {
  renderThreatChips();
  const feed = document.getElementById('threat-feed');
  const count = document.getElementById('threat-count');
  const pause = document.getElementById('threat-pause');
  if (!feed) return;
  const items = filteredThreats();
  const pages = threatPageCount(items);
  if (state.threatPage >= pages) state.threatPage = 0;
  if (count) count.textContent = `${state.threatPage + 1} / ${pages} · ${items.length}`;
  if (pause) pause.textContent = state.threatPaused ? 'Resume' : 'Pause';
  feed.replaceChildren();
  if (items.length === 0) {
    feed.append(el('p', 'threat-summary', 'Cyber threat news and advisories are unavailable right now.'));
    return;
  }
  const start = state.threatPage * THREAT_PAGE_SIZE;
  const pageItems = items.slice(start, start + THREAT_PAGE_SIZE);
  pageItems.forEach((item, index) => feed.append(threatCard(item, index === 0)));
}

function renderCloudRadar() {
  const root = document.getElementById('cloud-radar');
  const tiles = document.getElementById('cloud-tiles');
  const pill = document.getElementById('cloud-pill');
  if (!root || !tiles || !pill) return;
  const services = Array.isArray(state.cloudStatus?.services) ? state.cloudStatus.services : [];
  const summary = state.cloudStatus?.summary || { operational: 0, degraded: 0, outage: 0, unknown: 0, total: 8 };
  let mode = 'unknown';
  let label = 'STATUS UNKNOWN';
  if (summary.outage > 0) {
    mode = 'outage';
    label = `${summary.outage} OUTAGE`;
  } else if (summary.degraded > 0) {
    mode = 'degraded';
    label = `${summary.degraded} DEGRADED`;
  } else if (summary.operational === summary.total && summary.total > 0 && summary.unknown === 0) {
    mode = 'operational';
    label = 'ALL OPERATIONAL';
  } else if (summary.unknown > 0) {
    mode = 'unknown';
    label = `${summary.unknown} UNKNOWN`;
  }
  root.dataset.state = mode;
  pill.textContent = label;
  tiles.replaceChildren();
  for (const service of services) {
    const tile = el('a', 'cloud-tile');
    if (isHttpsUrl(service.statusUrl)) {
      tile.href = service.statusUrl;
      tile.target = '_blank';
      tile.rel = 'noopener noreferrer';
    }
    tile.title = service.detail || service.name || 'Status';
    tile.append(el('strong', '', service.name || service.id || 'Service'));
    const statusLine = el('span', 'cloud-tile-status');
    const dot = el('i', 'cloud-dot');
    dot.dataset.status = service.status || 'unknown';
    statusLine.append(dot, document.createTextNode(String(service.status || 'unknown').toUpperCase()));
    tile.append(statusLine);
    tile.append(el('span', 'cloud-tile-detail', service.detail || 'No detail'));
    tiles.append(tile);
  }
}

function renderBotnet() {
  const copy = document.getElementById('botnet-copy');
  if (!copy) return;
  const pulse = state.botnetPulse;
  if (!pulse || typeof pulse.activeC2 !== 'number') {
    copy.textContent = 'Feodo Tracker recommended blocklist counts are unavailable right now.';
    return;
  }
  const families = Array.isArray(pulse.families)
    ? pulse.families.map((row) => `${row.name} ${row.count}`).join(' · ')
    : '';
  copy.textContent = `${pulse.activeC2} active C2 ${pulse.activeC2 === 1 ? 'entry' : 'entries'} on the Feodo Tracker recommended blocklist${
    families ? ` · ${families}` : ''
  }.`;
}

function renderTicker() {
  const root = document.getElementById('ticker-track');
  if (!root) return;
  const bits = [];
  for (const entry of state.kevs) {
    bits.push({
      text: `${entry.cveID} · ${entry.vendorProject || 'KEV'} · ${entry.product || ''}`.trim(),
      url: entry.nvdUrl,
    });
  }
  for (const item of state.advisories) {
    bits.push({ text: `ADVISORY · ${cleanHeadline(item.title)}`, url: item.url });
  }
  for (const item of state.news) {
    bits.push({ text: `NEWS · ${cleanHeadline(item.title)}`, url: item.url });
  }
  root.replaceChildren();
  const loop = bits.concat(bits);
  for (const item of loop) {
    if (isHttpsUrl(item.url)) root.append(externalLink(item.url, item.text));
    else root.append(el('span', '', item.text));
  }
  setTickerPace();
}

function setTickerPace() {
  const root = document.getElementById('ticker-track');
  if (!root) return;
  const loopWidth = root.scrollWidth / 2;
  const duration = Math.max(TICKER_MIN_DURATION_S, loopWidth / TICKER_PX_PER_SEC);
  root.style.animationDuration = `${duration.toFixed(2)}s`;
}

function renderMeta() {
  const count = document.getElementById('kev-count');
  if (count) count.textContent = `KEV TRACKED: ${state.kevs.length}`;
  const pill = document.getElementById('live-pill');
  const label = document.getElementById('live-pill-label');
  const pause = document.getElementById('spot-pause');
  if (pill) {
    pill.classList.toggle('is-paused', state.paused);
    pill.classList.toggle('is-live', !state.paused && state.source === 'live');
  }
  if (label) {
    label.textContent = state.paused ? 'PAUSED' : state.source === 'live' ? 'LIVE' : 'SNAPSHOT';
  }
  if (pause) pause.textContent = state.paused ? 'Resume' : 'Pause';
  const ticker = document.getElementById('ticker-track');
  if (ticker) ticker.classList.toggle('is-paused', state.paused);
}

function renderAll() {
  renderNews();
  renderSpotlight();
  renderSeverity();
  renderExploits();
  renderVendors();
  renderEpss();
  renderRansomware();
  renderInfocon();
  renderBotnet();
  renderThreats();
  renderCloudRadar();
  renderTicker();
  renderMeta();
}

function applyPayload(payload, source) {
  const kevs = Array.isArray(payload?.kevs) ? payload.kevs.filter((entry) => entry?.cveID) : [];
  if (kevs.length === 0 && source === 'live' && state.kevs.length > 0) return;
  state.kevs = kevs;
  state.advisories = Array.isArray(payload?.advisories) ? payload.advisories : [];
  state.news = Array.isArray(payload?.news) ? payload.news : [];
  const keepSnapshotField = (key) => source === 'live' && payload?.[key] === undefined;
  if (!keepSnapshotField('topEpss')) {
    state.topEpss = Array.isArray(payload?.topEpss) ? payload.topEpss : [];
  }
  if (!keepSnapshotField('ransomwareKevs')) {
    state.ransomwareKevs = Array.isArray(payload?.ransomwareKevs) ? payload.ransomwareKevs : [];
  }
  if (!keepSnapshotField('infocon')) {
    state.infocon = payload?.infocon || null;
  }
  if (!keepSnapshotField('botnetPulse')) {
    state.botnetPulse = payload?.botnetPulse || null;
  }
  if (!keepSnapshotField('threatIntel')) {
    state.threatIntel = Array.isArray(payload?.threatIntel) ? payload.threatIntel : [];
  }
  if (!keepSnapshotField('cloudStatus')) {
    state.cloudStatus = payload?.cloudStatus && Array.isArray(payload.cloudStatus.services) ? payload.cloudStatus : null;
  }
  if (state.index >= state.kevs.length) state.index = 0;
  if (state.threatPage >= threatPageCount(filteredThreats())) state.threatPage = 0;
  state.source = source;
  renderAll();
}

async function fetchJson(url) {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function loadSnapshot() {
  try {
    const payload = await fetchJson(SNAPSHOT_URL);
    applyPayload(payload, 'snapshot');
  } catch {
    renderAll();
  }
}

async function loadLive() {
  try {
    const payload = await fetchJson(LIVE_URL);
    if (Array.isArray(payload?.kevs) && payload.kevs.length > 0) {
      applyPayload(payload, 'live');
    }
  } catch {
    // Keep snapshot or last good live payload.
  }
}

function setPaused(paused) {
  state.paused = paused;
  state.slideStarted = performance.now();
  renderMeta();
}

function step(delta) {
  if (state.kevs.length === 0) return;
  state.index = (state.index + delta + state.kevs.length) % state.kevs.length;
  state.slideStarted = performance.now();
  renderSpotlight();
  renderExploits();
}

function tickProgress(now) {
  const bar = document.getElementById('spot-progress');
  if (bar) {
    if (state.paused || state.kevs.length === 0) {
      bar.style.width = '0%';
    } else {
      const elapsed = now - state.slideStarted;
      bar.style.width = `${Math.min(100, (elapsed / SLIDE_MS) * 100)}%`;
      if (elapsed >= SLIDE_MS) step(1);
    }
  }
  tickThreatProgress(now);
}

function stepThreat(delta) {
  const pages = threatPageCount(filteredThreats());
  if (pages <= 1) return;
  state.threatPage = (state.threatPage + delta + pages) % pages;
  state.threatStarted = performance.now();
  renderThreats();
}

function setThreatPaused(paused) {
  state.threatPaused = paused;
  state.threatStarted = performance.now();
  const pause = document.getElementById('threat-pause');
  if (pause) pause.textContent = state.threatPaused ? 'Resume' : 'Pause';
}

function tickThreatProgress(now) {
  const bar = document.getElementById('threat-progress');
  if (!bar) return;
  const panel = document.getElementById('threat-panel');
  const hovering = Boolean(panel?.matches(':hover, :focus-within'));
  if (state.threatPaused || hovering || filteredThreats().length === 0) {
    if (!state.threatPaused && hovering) state.threatStarted = now;
    bar.style.width = state.threatPaused ? '0%' : bar.style.width;
    if (state.threatPaused) bar.style.width = '0%';
    return;
  }
  const elapsed = now - state.threatStarted;
  bar.style.width = `${Math.min(100, (elapsed / THREAT_MS) * 100)}%`;
  if (elapsed >= THREAT_MS) stepThreat(1);
}

function bindControls() {
  document.getElementById('spot-prev')?.addEventListener('click', () => step(-1));
  document.getElementById('spot-next')?.addEventListener('click', () => step(1));
  document.getElementById('spot-pause')?.addEventListener('click', () => setPaused(!state.paused));
  document.getElementById('threat-prev')?.addEventListener('click', () => {
    setThreatPaused(true);
    stepThreat(-1);
  });
  document.getElementById('threat-next')?.addEventListener('click', () => {
    setThreatPaused(true);
    stepThreat(1);
  });
  document.getElementById('threat-pause')?.addEventListener('click', () => setThreatPaused(!state.threatPaused));
  document.getElementById('threat-panel')?.addEventListener('click', (event) => {
    if (event.target.closest('a, button')) return;
    setThreatPaused(true);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      step(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      step(1);
    } else if (event.key === ' ' || event.code === 'Space') {
      const tag = String(event.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'button') return;
      event.preventDefault();
      setPaused(!state.paused);
    }
  });
}

tickClocks();
setInterval(tickClocks, 1000);
bindControls();
window.addEventListener('resize', setTickerPace);
state.slideStarted = performance.now();
state.threatStarted = performance.now();
loadSnapshot().then(loadLive);
setInterval(loadLive, REFRESH_MS);

function frame(now) {
  tickProgress(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
