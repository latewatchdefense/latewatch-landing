const SNAPSHOT_URL = '/data/live-intel-snapshot.json';
const LIVE_URL = '/api/intel.json';
const SLIDE_MS = 20000;
const REFRESH_MS = 15 * 60 * 1000;
const TICKER_PX_PER_SEC = 48;
const TICKER_MIN_DURATION_S = 160;
const ADVISORY_ROWS = 8;
const NEWS_ROWS = 8;
const EPSS_ROWS = 8;
const RANSOM_ROWS = 8;
const VENDOR_ROWS = 8;

const state = {
  kevs: [],
  advisories: [],
  news: [],
  topEpss: [],
  ransomwareKevs: [],
  infocon: null,
  botnetPulse: null,
  index: 0,
  paused: false,
  source: 'snapshot',
  slideStarted: 0,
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
  if (pill) pill.classList.toggle('is-paused', state.paused);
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
  if (state.index >= state.kevs.length) state.index = 0;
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
  if (!bar) return;
  if (state.paused || state.kevs.length === 0) {
    bar.style.width = '0%';
    return;
  }
  const elapsed = now - state.slideStarted;
  bar.style.width = `${Math.min(100, (elapsed / SLIDE_MS) * 100)}%`;
  if (elapsed >= SLIDE_MS) step(1);
}

function bindControls() {
  document.getElementById('spot-prev')?.addEventListener('click', () => step(-1));
  document.getElementById('spot-next')?.addEventListener('click', () => step(1));
  document.getElementById('spot-pause')?.addEventListener('click', () => setPaused(!state.paused));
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
loadSnapshot().then(loadLive);
setInterval(loadLive, REFRESH_MS);

function frame(now) {
  tickProgress(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
