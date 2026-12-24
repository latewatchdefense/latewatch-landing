const ZERO_TEXT = 'Counting has just started.';
const UNAVAILABLE_TEXT = "Visit counts aren't available right now.";
const MAX_COUNTRIES = 5;
const MIN_COUNTRIES = 3;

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
  known.sort((a, b) => b.total - a.total || a.code.localeCompare(b.code));
  if (unknown) known.push(unknown);
  return known;
}

function setStatus(root, message) {
  const total = root.querySelector('[data-visits-total]');
  const countriesWrap = root.querySelector('[data-visits-countries-wrap]');
  const status = root.querySelector('[data-visits-status]');
  if (total) {
    total.hidden = true;
    total.textContent = '';
  }
  if (countriesWrap) countriesWrap.hidden = true;
  if (status) {
    status.hidden = false;
    status.textContent = message;
  }
}

function fitCountries(root) {
  const list = root.querySelector('[data-visits-countries]');
  if (!list) return;
  const items = [...list.children];
  for (const item of items) item.hidden = false;
  if (items.length <= MIN_COUNTRIES) return;

  const wide = window.matchMedia('(min-width: 720px)').matches;
  const cards = document.querySelectorAll('.whats-new-item');
  const slot = cards[2] || cards[0];
  if (!wide || !slot) return;

  const previousAlign = root.style.alignSelf;
  const previousCardAlign = slot.style.alignSelf;
  root.style.alignSelf = 'start';
  slot.style.alignSelf = 'start';
  const limit = slot.getBoundingClientRect().height;

  while (list.querySelectorAll('li:not([hidden])').length > MIN_COUNTRIES) {
    if (root.getBoundingClientRect().height <= limit + 1) break;
    const visible = [...list.querySelectorAll('li:not([hidden])')];
    visible[visible.length - 1].hidden = true;
  }

  root.style.alignSelf = previousAlign;
  slot.style.alignSelf = previousCardAlign;
}

function renderVisits(root, payload) {
  const totalValue = Number(payload?.total);
  if (!Number.isFinite(totalValue) || totalValue < 0) {
    setStatus(root, UNAVAILABLE_TEXT);
    return;
  }

  if (totalValue === 0) {
    setStatus(root, ZERO_TEXT);
    return;
  }

  const total = root.querySelector('[data-visits-total]');
  const countriesWrap = root.querySelector('[data-visits-countries-wrap]');
  const list = root.querySelector('[data-visits-countries]');
  const status = root.querySelector('[data-visits-status]');
  if (!total || !countriesWrap || !list || !status) return;

  status.hidden = true;
  status.textContent = '';
  total.hidden = false;
  total.textContent = totalValue.toLocaleString('en-US');

  const countries = sortCountries(Array.isArray(payload?.countries) ? payload.countries : []).slice(
    0,
    MAX_COUNTRIES,
  );
  list.replaceChildren();
  for (const entry of countries) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'site-visits-country';
    name.textContent = countryLabel(entry.code);
    const count = document.createElement('span');
    count.className = 'site-visits-count';
    count.textContent = entry.total.toLocaleString('en-US');
    item.append(name, count);
    list.append(item);
  }
  countriesWrap.hidden = countries.length === 0;
  fitCountries(root);
}

async function loadSiteVisits() {
  const root = document.getElementById('site-visits');
  if (!root) return;
  try {
    const response = await fetch('/api/visits.json', {
      headers: { Accept: 'application/json' },
      credentials: 'omit',
    });
    if (!response.ok) throw new Error('unavailable');
    const payload = await response.json();
    renderVisits(root, payload);
  } catch {
    setStatus(root, UNAVAILABLE_TEXT);
  }
}

loadSiteVisits();
window.addEventListener('resize', () => {
  const root = document.getElementById('site-visits');
  if (root) fitCountries(root);
});
