const ZERO_TEXT = 'Counting has just started.';
const UNAVAILABLE_TEXT = "Visit counts aren't available right now.";
const MAX_COUNTRIES = 260;
const REFRESH_MS = 15000;
const REQUEST_TIMEOUT_MS = 8000;
const IDLE_MS = 30 * 60 * 1000;
const ERROR_BACKOFF_MS = [30000, 60000, 120000];

function countryLabel(code) {
  if (code === 'XX') return 'Unknown';
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'region' }).of(code);
    return name || 'Unknown';
  } catch {
    return 'Unknown';
  }
}

function sortCountries(countries) {
  const known = [];
  let unknown = null;
  for (const entry of countries) {
    const code = String(entry?.code ?? '').toUpperCase();
    const total = Number(entry?.total);
    if (!Number.isFinite(total) || total < 0) continue;
    if (code === 'XX') {
      unknown = { code: 'XX', total: (unknown ? unknown.total : 0) + total };
    } else if (/^[A-Z]{2}$/.test(code)) {
      known.push({ code, total });
    }
  }
  if (unknown) known.push(unknown);
  known.sort(
    (a, b) =>
      b.total - a.total ||
      countryLabel(a.code).localeCompare(countryLabel(b.code), 'en') ||
      a.code.localeCompare(b.code),
  );
  return known;
}

function setStatus(root, message) {
  const total = root.querySelector('[data-visits-total]');
  const list = root.querySelector('[data-visits-countries]');
  const status = root.querySelector('[data-visits-status]');
  if (total) {
    total.hidden = true;
    total.textContent = '';
  }
  if (list) list.replaceChildren();
  if (status) {
    status.hidden = false;
    status.textContent = message;
  }
}

export function flagSrc(code) {
  const value = String(code ?? '');
  if (!/^[A-Z]{2}$/.test(value) || value === 'XX') return null;
  return '/flags/' + value.toLowerCase() + '.svg';
}

function flagPlaceholder() {
  const mark = document.createElement('span');
  mark.className = 'site-visits-flag-fallback';
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

function flagNode(code) {
  const src = flagSrc(code);
  if (!src) return flagPlaceholder();
  const img = document.createElement('img');
  img.className = 'site-visits-flag';
  img.alt = '';
  img.width = 20;
  img.height = 15;
  img.decoding = 'async';
  img.dataset.src = src;
  img.addEventListener('error', () => {
    img.replaceWith(flagPlaceholder());
  });
  return img;
}

function loadFlag(img) {
  if (!img || img.tagName !== 'IMG' || img.getAttribute('src') || !img.dataset.src) return;
  img.src = img.dataset.src;
}

function watchFlags(list) {
  if (!list || typeof IntersectionObserver !== 'function') {
    for (const img of list?.querySelectorAll?.('img.site-visits-flag') || []) loadFlag(img);
    return null;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        loadFlag(entry.target);
        observer.unobserve(entry.target);
      }
    },
    { root: list, rootMargin: '40px 0px' },
  );
  for (const img of list.querySelectorAll('img.site-visits-flag')) observer.observe(img);
  return observer;
}

function syncListChrome(list) {
  if (!list) return;
  const overflow = list.scrollHeight > list.clientHeight + 1;
  list.tabIndex = overflow ? 0 : -1;
  const wrap = list.parentElement;
  if (wrap) {
    const more = overflow && list.scrollTop + list.clientHeight < list.scrollHeight - 1;
    wrap.classList.toggle('is-scrollable', overflow);
    wrap.classList.toggle('has-more', more);
  }
}

function popTotal(total) {
  if (!total || typeof window === 'undefined' || !window.matchMedia) return;
  if (!window.matchMedia('(prefers-reduced-motion: no-preference)').matches) return;
  total.classList.remove('is-pop');
  void total.offsetWidth;
  total.classList.add('is-pop');
}

function renderVisits(root, payload, animate) {
  const totalValue = Number(payload?.total);
  if (!Number.isFinite(totalValue) || totalValue < 0) {
    return false;
  }

  if (totalValue === 0) {
    setStatus(root, ZERO_TEXT);
    return true;
  }

  const total = root.querySelector('[data-visits-total]');
  const list = root.querySelector('[data-visits-countries]');
  const status = root.querySelector('[data-visits-status]');
  if (!total || !list || !status) return false;

  const nextText = totalValue.toLocaleString('en-US');
  const changed = total.textContent !== nextText;
  status.hidden = true;
  status.textContent = '';
  total.hidden = false;
  total.textContent = nextText;
  if (animate && changed) popTotal(total);

  const countries = sortCountries(Array.isArray(payload?.countries) ? payload.countries : []).slice(
    0,
    MAX_COUNTRIES,
  );
  const scrollTop = list.scrollTop;
  const active = document.activeElement;
  const existing = new Map();
  for (const item of list.children) {
    if (item.dataset.code) existing.set(item.dataset.code, item);
  }
  const next = [];
  for (const entry of countries) {
    let item = existing.get(entry.code);
    if (!item) {
      item = document.createElement('li');
      item.dataset.code = entry.code;
      const name = document.createElement('span');
      name.className = 'site-visits-country';
      const count = document.createElement('span');
      count.className = 'site-visits-count';
      item.append(flagNode(entry.code), name, count);
    }
    item.querySelector('.site-visits-country').textContent = countryLabel(entry.code);
    item.querySelector('.site-visits-count').textContent = entry.total.toLocaleString('en-US');
    next.push(item);
  }
  for (const item of next) list.append(item);
  for (const item of [...list.children]) {
    if (!next.includes(item)) item.remove();
  }
  const restoreScroll = () => {
    list.scrollTop = scrollTop;
  };
  restoreScroll();
  if (active === list && typeof list.focus === 'function') list.focus({ preventScroll: true });
  restoreScroll();
  watchFlags(list);
  syncListChrome(list);
  restoreScroll();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restoreScroll);
  return true;
}

export function startSiteVisits(options = {}) {
  const root = (options.root || document).getElementById?.('site-visits') || document.getElementById('site-visits');
  if (!root) return null;

  const fetchImpl = options.fetchImpl || fetch.bind(globalThis);
  const schedule = options.setTimeout || setTimeout;
  const cancel = options.clearTimeout || clearTimeout;
  const now = options.now || (() => Date.now());

  let timer = null;
  let idleTimer = null;
  let inFlight = false;
  let queued = false;
  let hasGoodData = false;
  let errorStreak = 0;
  let idleStopped = false;
  let updatesStopped = false;
  let lastActivity = now();
  let started = false;

  function visible() {
    return document.visibilityState !== 'hidden';
  }

  function clearTimer() {
    if (timer != null) {
      cancel(timer);
      timer = null;
    }
  }

  function nextDelay() {
    if (errorStreak <= 0) return REFRESH_MS;
    return ERROR_BACKOFF_MS[Math.min(errorStreak, ERROR_BACKOFF_MS.length) - 1];
  }

  function armIdle() {
    if (idleTimer != null) cancel(idleTimer);
    idleTimer = schedule(() => {
      idleStopped = true;
      setLive(false);
      clearTimer();
    }, IDLE_MS);
  }

  function scheduleNext() {
    clearTimer();
    if (!started || idleStopped || updatesStopped || !visible()) return;
    timer = schedule(() => {
      timer = null;
      refresh();
    }, nextDelay());
  }

  async function refresh() {
    if (!visible() || idleStopped || updatesStopped) return;
    if (inFlight) {
      queued = true;
      return;
    }
    inFlight = true;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timeout = controller
      ? schedule(() => controller.abort(), REQUEST_TIMEOUT_MS)
      : null;
    try {
      const response = await fetchImpl('/api/visits.json', {
        headers: { Accept: 'application/json' },
        credentials: 'omit',
        cache: 'no-store',
        signal: controller ? controller.signal : undefined,
      });
      if (!response.ok) throw new Error('unavailable');
      const payload = await response.json();
      const rendered = renderVisits(root, payload, hasGoodData);
      if (!rendered) throw new Error('unavailable');
      hasGoodData = true;
      errorStreak = 0;
      updatesStopped = false;
      if (!idleStopped && visible()) setLive(true);
    } catch {
      errorStreak += 1;
      if (!hasGoodData) setStatus(root, UNAVAILABLE_TEXT);
      if (errorStreak >= 3) {
        updatesStopped = true;
        setLive(false);
      }
    } finally {
      if (timeout != null) cancel(timeout);
      inFlight = false;
      if (queued) {
        queued = false;
        refresh();
        return;
      }
      scheduleNext();
    }
  }

  function onActivity() {
    lastActivity = now();
    armIdle();
    if (idleStopped || updatesStopped) {
      idleStopped = false;
      updatesStopped = false;
      refresh();
    }
  }

  function onVisibility() {
    if (!visible()) {
      setLive(false);
      clearTimer();
      return;
    }
    if (idleStopped || updatesStopped) {
      idleStopped = false;
      updatesStopped = false;
      armIdle();
    }
    refresh();
  }

  function setLive(on) {
    if (root.classList && typeof root.classList.toggle === 'function') {
      root.classList.toggle('is-live', on);
    }
  }

  function onVisitRecorded() {
    refresh();
  }

  const list = root.querySelector('[data-visits-countries]');
  if (list) {
    list.addEventListener('scroll', () => syncListChrome(list), { passive: true });
  }

  started = true;
  armIdle();
  refresh();

  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('latewatch:visit-recorded', onVisitRecorded);
  for (const eventName of ['pointerdown', 'keydown', 'touchstart', 'scroll']) {
    window.addEventListener(eventName, onActivity, { passive: true });
  }

  return {
    refresh,
    stop() {
      started = false;
      clearTimer();
      if (idleTimer != null) cancel(idleTimer);
    },
    getState() {
      return { inFlight, hasGoodData, errorStreak, idleStopped, updatesStopped, lastActivity };
    },
  };
}

if (typeof document !== 'undefined' && document.getElementById('site-visits')) {
  startSiteVisits();
}
