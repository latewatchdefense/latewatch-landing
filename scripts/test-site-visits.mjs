import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mock, test } from 'node:test';
import { flagSrc, startSiteVisits } from '../src/scripts/site-visits.js';

test('home counter heading is Live count and the total label is Total visits', async () => {
  const html = await readFile(new URL('../src/pages/index.astro', import.meta.url), 'utf8');
  assert.match(html, /<h2 class="site-visits-heading" id="site-visits-heading">/);
  assert.match(html, /aria-labelledby="site-visits-heading"/);
  assert.match(html, /Live count/);
  assert.match(html, /id="site-visits-label">Total visits</);
  assert.doesNotMatch(html, /Site visits/);
  assert.match(html, /class="site-visits-live-dot" aria-hidden="true"/);
});

test('flagSrc accepts only uppercase two-letter codes and rejects XX', () => {
  assert.equal(flagSrc('US'), '/flags/us.svg');
  assert.equal(flagSrc('BA'), '/flags/ba.svg');
  assert.equal(flagSrc('XX'), null);
  assert.equal(flagSrc('T1'), null);
  assert.equal(flagSrc('us'), null);
  assert.equal(flagSrc('USA'), null);
  assert.equal(flagSrc(''), null);
});

function createDom() {
  const listeners = { document: {}, window: {} };
  const root = makeEl('aside');
  root.id = 'site-visits';
  root.live = false;
  const total = makeEl('p');
  total.attrs['data-visits-total'] = '';
  total.hidden = false;
  total.textContent = '';
  const status = makeEl('p');
  status.attrs['data-visits-status'] = '';
  status.hidden = true;
  const list = makeEl('ol');
  list.attrs['data-visits-countries'] = '';
  root.append(total, status, list);
  root.querySelector = (selector) => {
    if (selector === '[data-visits-total]') return total;
    if (selector === '[data-visits-status]') return status;
    if (selector === '[data-visits-countries]') return list;
    return null;
  };

  const document = {
    visibilityState: 'visible',
    getElementById(id) {
      return id === 'site-visits' ? root : null;
    },
    createElement: makeEl,
    addEventListener(name, fn) {
      listeners.document[name] = fn;
    },
  };

  const window = {
    addEventListener(name, fn) {
      listeners.window[name] = fn;
    },
    matchMedia() {
      return { matches: false };
    },
    dispatchEvent() {},
  };

  return { document, window, root, total, status, list, listeners };
}

function makeEl(tag) {
  const el = {
    tag,
    attrs: {},
    children: [],
    dataset: {},
    hidden: false,
    textContent: '',
    className: '',
    classList: {
      add() {},
      remove() {},
      toggle(name, force) {
        if (name === 'is-live') this.owner.live = Boolean(force);
        return Boolean(force);
      },
    },
    append(...nodes) {
      this.children.push(...nodes);
    },
    remove() {},
    replaceChildren(...nodes) {
      this.children = [...nodes];
    },
    querySelectorAll() {
      return [];
    },
    contains() {
      return false;
    },
    scrollTop: 0,
    scrollHeight: 0,
    clientHeight: 0,
    replaceWith() {},
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    addEventListener() {},
    querySelector(selector) {
      const walk = (node) => {
        if (selector.startsWith('.') && node.className === selector.slice(1)) return node;
        for (const child of node.children || []) {
          const found = walk(child);
          if (found) return found;
        }
        return null;
      };
      return walk(this);
    },
    get offsetWidth() {
      return 1;
    },
  };
  el.classList.owner = el;
  return el;
}

async function flush() {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

function jsonResponse(payload, ok = true) {
  return {
    ok,
    async json() {
      return payload;
    },
  };
}

async function withDom(fn) {
  const dom = createDom();
  const previous = {
    document: globalThis.document,
    window: globalThis.window,
  };
  globalThis.document = dom.document;
  globalThis.window = dom.window;
  try {
    await fn(dom);
  } finally {
    globalThis.document = previous.document;
    globalThis.window = previous.window;
  }
}

test('refresh waits 15s, does not overlap, and never posts a visit', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await withDom(async (dom) => {
      let gets = 0;
      let posts = 0;
      let release;
      const pending = new Promise((resolve) => {
        release = resolve;
      });
      const controller = startSiteVisits({
        fetchImpl: async (url, init) => {
          if (init?.method === 'POST' || String(url).includes('/api/visit') && !String(url).includes('visits.json')) {
            posts += 1;
          }
          gets += 1;
          if (gets === 1) return jsonResponse({ total: 3, countries: [{ code: 'US', total: 3 }] });
          await pending;
          return jsonResponse({ total: 4, countries: [{ code: 'US', total: 4 }] });
        },
      });
      await flush();
      assert.equal(gets, 1);
      mock.timers.tick(15000);
      await Promise.resolve();
      assert.equal(gets, 2);
      mock.timers.tick(15000);
      await Promise.resolve();
      assert.equal(gets, 2);
      release();
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(posts, 0);
      controller.stop();
    });
  } finally {
    mock.timers.reset();
  }
});

test('polling pauses while hidden and refreshes when visible again', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await withDom(async (dom) => {
      let gets = 0;
      const controller = startSiteVisits({
        fetchImpl: async () => {
          gets += 1;
          return jsonResponse({ total: gets, countries: [{ code: 'US', total: gets }] });
        },
      });
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(gets, 1);
      dom.document.visibilityState = 'hidden';
      dom.listeners.document.visibilitychange();
      mock.timers.tick(45000);
      await Promise.resolve();
      assert.equal(gets, 1);
      dom.document.visibilityState = 'visible';
      dom.listeners.document.visibilitychange();
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(gets, 2);
      controller.stop();
    });
  } finally {
    mock.timers.reset();
  }
});

test('a failed refresh keeps the last good numbers', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await withDom(async (dom) => {
      let gets = 0;
      const controller = startSiteVisits({
        fetchImpl: async () => {
          gets += 1;
          if (gets === 1) return jsonResponse({ total: 12, countries: [{ code: 'US', total: 12 }] });
          return jsonResponse({}, false);
        },
      });
      await flush();
      assert.equal(dom.total.textContent, '12');
      mock.timers.tick(15000);
      await flush();
      assert.equal(dom.total.textContent, '12');
      assert.equal(dom.status.hidden, true);
      controller.stop();
    });
  } finally {
    mock.timers.reset();
  }
});

test('polling stops after 30 minutes without activity and resumes on activity', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await withDom(async (dom) => {
      let gets = 0;
      const controller = startSiteVisits({
        fetchImpl: async () => {
          gets += 1;
          return jsonResponse({ total: 8, countries: [{ code: 'US', total: 8 }] });
        },
      });
      await Promise.resolve();
      await Promise.resolve();
      const afterStart = gets;
      mock.timers.tick(30 * 60 * 1000);
      await Promise.resolve();
      const afterIdle = gets;
      mock.timers.tick(60000);
      await Promise.resolve();
      assert.equal(gets, afterIdle);
      assert.ok(afterIdle >= afterStart);
      dom.listeners.window.pointerdown();
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(gets, afterIdle + 1);
      controller.stop();
    });
  } finally {
    mock.timers.reset();
  }
});

test('repeated fetch errors stop live updates until activity or visibility', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await withDom(async (dom) => {
      let gets = 0;
      const controller = startSiteVisits({
        fetchImpl: async () => {
          gets += 1;
          if (gets === 1) return jsonResponse({ total: 9, countries: [{ code: 'US', total: 9 }] });
          return jsonResponse({}, false);
        },
      });
      await flush();
      assert.equal(dom.root.live, true);
      mock.timers.tick(15000);
      await flush();
      mock.timers.tick(30000);
      await flush();
      mock.timers.tick(60000);
      await flush();
      assert.equal(controller.getState().updatesStopped, true);
      assert.equal(dom.root.live, false);
      assert.equal(dom.total.textContent, '9');
      const stoppedGets = gets;
      mock.timers.tick(120000);
      await flush();
      assert.equal(gets, stoppedGets);
      dom.listeners.window.pointerdown();
      await flush();
      assert.equal(gets, stoppedGets + 1);
      controller.stop();
    });
  } finally {
    mock.timers.reset();
  }
});

test('idle stop turns the live indicator off until the tab is visible again', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    await withDom(async (dom) => {
      let gets = 0;
      const controller = startSiteVisits({
        fetchImpl: async () => {
          gets += 1;
          return jsonResponse({ total: 5, countries: [{ code: 'US', total: 5 }] });
        },
      });
      await flush();
      assert.equal(dom.root.live, true);
      mock.timers.tick(30 * 60 * 1000);
      await flush();
      assert.equal(controller.getState().idleStopped, true);
      assert.equal(dom.root.live, false);
      const afterIdle = gets;
      dom.document.visibilityState = 'hidden';
      dom.listeners.document.visibilitychange();
      dom.document.visibilityState = 'visible';
      dom.listeners.document.visibilitychange();
      await flush();
      assert.equal(gets, afterIdle + 1);
      assert.equal(dom.root.live, true);
      controller.stop();
    });
  } finally {
    mock.timers.reset();
  }
});

test('a missing flag falls back to a placeholder node', async () => {
  await withDom(async (dom) => {
    const controller = startSiteVisits({
      fetchImpl: async () => jsonResponse({ total: 2, countries: [{ code: 'XX', total: 2 }] }),
    });
    await flush();
    const row = dom.list.children[0];
    assert.equal(row.children[0].className, 'site-visits-flag-fallback');
    controller.stop();
  });
});
