import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = 'http://127.0.0.1:4321';
const out = '/opt/cursor/artifacts';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const context = await browser.newContext();
const failures = [];
const note = (ok, message) => {
  console.log(`${ok ? 'ok' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
};

async function overflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
}

async function open(path, width, height) {
  const page = await context.newPage();
  await page.setViewportSize({ width, height });
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  const response = await page.goto(base + path, { waitUntil: 'networkidle' });
  return { page, errors, status: response?.status() ?? 0 };
}

for (const width of [320, 375, 1280]) {
  for (const path of ['/pbq-lab/', '/pbq-lab/readiness/']) {
    const { page, errors, status } = await open(path, width, 900);
    note(status === 200, `${path} ${width} status ${status}`);
    note(errors.length === 0, `${path} ${width} console ${errors.join(' | ') || 'clean'}`);
    note(!(await overflow(page)), `${path} ${width} overflow`);
    if (path.endsWith('readiness/')) {
      const notices =
        (await page.getByText('Independent study resource — not affiliated with or endorsed by CompTIA. Security+ is a trademark of CompTIA.').count()) > 0 &&
        (await page.getByText('Original practice lab scenarios for study only.').count()) > 0;
      note(notices, `${path} ${width} notices`);
      const robots = await page.locator('meta[name="robots"]').getAttribute('content');
      note(robots === 'noindex', `${path} robots ${robots}`);
    }
    await page.close();
  }
}

const hub = await open('/pbq-lab/', 1280, 900);
note((await hub.page.getByRole('link', { name: /Start the 5-minute quiz/ }).count()) === 1, 'hub links the quiz');
note((await hub.page.getByTestId('status-readiness').innerText()).includes('Not Started'), 'hub quiz pill starts empty');
await hub.page.close();

const quiz = await open('/pbq-lab/readiness/', 1280, 900);
await quiz.page.getByRole('heading', { name: 'Question 1 of 15' }).waitFor();
await quiz.page.screenshot({ path: `${out}/readiness-quiz-1280.png`, fullPage: true });
for (let n = 1; n <= 15; n += 1) {
  await quiz.page.locator(`input[name="rq${String(n).padStart(2, '0')}"]`).first().check();
  if (n < 15) await quiz.page.getByRole('button', { name: 'Next', exact: true }).click();
}
await quiz.page.getByTestId('finish-quiz').click();
await quiz.page.getByTestId('readiness-results').waitFor();
for (const id of ['domain-1', 'domain-2', 'domain-3', 'domain-4', 'domain-5']) {
  note((await quiz.page.getByTestId(id).count()) === 1, `results ${id}`);
}
note((await quiz.page.getByText('Strongest').count()) > 0, 'strongest callout');
note((await quiz.page.getByText('Weakest').count()) > 0, 'weakest callout');
note((await quiz.page.getByText('Independent practice benchmark — not an official CompTIA score').count()) === 1, 'benchmark');
for (const href of ['/pbq-lab/pbq-01/', '/pbq-lab/pbq-02/', '/pbq-lab/pbq-03/', '/pbq-lab/pbq-04/', '/cram-sheets/', '/pbq-lab/exam/']) {
  note((await quiz.page.locator(`a[href="${href}"]`).count()) > 0, `link ${href}`);
}
note((await quiz.page.locator('a[href="https://www.amazon.com/dp/B0HTVVTWS1"]').count()) === 1, 'study pack link');
note((await quiz.page.getByText('A review beside a full course.').count()) > 0, 'study pack line');
note((await quiz.page.locator('.trap', { hasText: "Don't Be Dave" }).count()) === 15, 'review traps');
note(!(await overflow(quiz.page)), 'results overflow 1280');
await quiz.page.screenshot({ path: `${out}/readiness-results-1280.png`, fullPage: true });
await quiz.page.setViewportSize({ width: 320, height: 700 });
note(!(await overflow(quiz.page)), 'results overflow 320');
await quiz.page.setViewportSize({ width: 375, height: 800 });
note(!(await overflow(quiz.page)), 'results overflow 375');
note(quiz.errors.length === 0, `quiz console ${quiz.errors.join(' | ') || 'clean'}`);
const stored = await quiz.page.evaluate(() => localStorage.getItem('lwd-pbq-best:readiness'));
note(Boolean(stored && stored.includes('best')), `best score saved ${stored}`);
await quiz.page.close();

const mobile = await open('/pbq-lab/readiness/', 375, 812);
await mobile.page.screenshot({ path: `${out}/readiness-mobile-375.png`, fullPage: true });
note(!(await overflow(mobile.page)), 'mobile quiz overflow');
await mobile.page.close();

await context.close();
await browser.close();
if (failures.length) {
  console.error(`\n${failures.length} failure(s)`);
  process.exit(1);
}
console.log('\nreadiness verification passed');
