import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.env.PBQ_BASE || 'http://127.0.0.1:4321';
const out = '/opt/cursor/artifacts';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const context = await browser.newContext();

const failures = [];

function note(ok, message) {
  console.log(`${ok ? 'ok' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

async function overflow(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth > doc.clientWidth + 1;
  });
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

const widths = [320, 375, 1280];
const paths = ['/pbq-lab/', '/pbq-lab/pbq-01/', '/pbq-lab/pbq-02/', '/pbq-lab/pbq-03/', '/pbq-lab/pbq-04/', '/pbq-lab/exam/'];

for (const width of widths) {
  for (const path of paths) {
    const { page, errors, status } = await open(path, width, 900);
    note(status === 200, `${path} ${width} status ${status}`);
    note(errors.length === 0, `${path} ${width} console ${errors.join(' | ') || 'clean'}`);
    note(!(await overflow(page)), `${path} ${width} horizontal overflow`);
    const independent = await page.getByText('Independent study resource — not affiliated with or endorsed by CompTIA. Security+ is a trademark of CompTIA.').count();
    const original = await page.getByText('Original practice lab scenarios for study only.').count();
    note(independent > 0 && original > 0, `${path} ${width} notices`);
    await page.close();
  }
}

for (const path of ['/', '/cram-sheets/']) {
  const { page, errors, status } = await open(path, 1280, 900);
  const modules = await page.locator('script[type="module"]').count();
  note(status === 200 && modules === 0 && errors.length === 0, `${path} stays static (${modules} module scripts)`);
  await page.close();
}

const lab = await open('/pbq-lab/pbq-01/', 1280, 900);
note((await lab.page.getByRole('button', { name: /FW-EDGE/ }).count()) > 0, 'PBQ-01 appliances rendered');
await lab.page.getByRole('button', { name: /FW-EDGE/ }).click();
await lab.page.getByRole('group', { name: /Internet edge/ }).click();
await lab.page.getByRole('button', { name: /DB-01/ }).click();
await lab.page.getByRole('group', { name: /Screened subnet/ }).click();
await lab.page.getByLabel('Secure file transfer').selectOption({ label: 'TCP/22' });
await lab.page.getByLabel('Standard syslog').selectOption({ label: 'TCP/514' });
await lab.page.getByTestId('grade-drill').click();
await lab.page.getByTestId('grade-result').waitFor();
note((await lab.page.locator('.is-correct').count()) > 0, 'PBQ-01 shows correct marks');
note((await lab.page.locator('.is-wrong').count()) > 0, 'PBQ-01 shows incorrect marks');
note((await lab.page.getByTestId('domain-breakdown').count()) === 1, 'PBQ-01 domain breakdown');
note((await lab.page.locator('.trap', { hasText: "Don't Be Dave" }).count()) > 0, 'PBQ-01 Don\'t Be Dave');
const stored = await lab.page.evaluate(() => localStorage.getItem('lwd-pbq-best:pbq-01'));
note(Boolean(stored && stored.includes('best')), `PBQ-01 localStorage ${stored}`);
await lab.page.screenshot({ path: `${out}/pbq-lab-drill-1280.png`, fullPage: true });
await lab.page.getByTestId('reset-drill').click();
note((await lab.page.locator('.is-correct').count()) === 0, 'PBQ-01 reset clears feedback');
note((await lab.page.getByLabel('Secure file transfer').inputValue()) === '', 'PBQ-01 reset clears the port');
note(lab.errors.length === 0, `PBQ-01 interaction console ${lab.errors.join(' | ') || 'clean'}`);
await lab.page.close();

const hub = await open('/pbq-lab/', 1280, 900);
await hub.page.getByTestId('status-pbq-01').filter({ hasText: 'Best:' }).waitFor();
note((await hub.page.getByTestId('status-pbq-01').innerText()).startsWith('Best:'), 'hub pill shows best score');
await hub.page.screenshot({ path: `${out}/pbq-lab-hub-1280.png`, fullPage: true });
await hub.page.close();

const mobile = await open('/pbq-lab/', 375, 812);
await mobile.page.screenshot({ path: `${out}/pbq-lab-mobile-375.png`, fullPage: true });
note(!(await overflow(mobile.page)), 'mobile hub overflow after screenshot');
await mobile.page.close();

const four = await open('/pbq-lab/pbq-04/', 1280, 900);
await four.page.getByLabel('Host status for 10.40.8.11').selectOption({ label: 'Origin' });
await four.page.getByLabel('Host status for 172.16.20.55').selectOption({ label: 'Infected' });
await four.page.getByLabel('Record type for Restore @').selectOption({ label: 'CNAME' });
await four.page.getByTestId('grade-drill').click();
await four.page.getByTestId('grade-result').waitFor();
note((await four.page.locator('.is-correct').count()) > 0 && (await four.page.locator('.is-wrong').count()) > 0, 'PBQ-04 green and red');
note((await four.page.locator('.trap', { hasText: "Don't Be Dave" }).count()) > 0, 'PBQ-04 Don\'t Be Dave');
const cnameWrong = await four.page.locator('.is-wrong', { hasText: 'CNAME' }).count();
note(cnameWrong > 0, 'PBQ-04 rejects CNAME');
await four.page.getByTestId('reset-drill').click();
note((await four.page.getByLabel('Host status for 10.40.8.11').inputValue()) === '', 'PBQ-04 reset clears host');
note(four.errors.length === 0, `PBQ-04 interaction console ${four.errors.join(' | ') || 'clean'}`);
await four.page.close();

const exam = await open('/pbq-lab/exam/', 1280, 1000);
note((await exam.page.locator('.q-cell').count()) === 80, 'exam navigator has 80 questions');
const before = await exam.page.getByTestId('exam-timer').innerText();
await exam.page.getByTestId('timer-start').click();
await exam.page.waitForTimeout(1200);
const after = await exam.page.getByTestId('exam-timer').innerText();
note(before === '90:00' && after !== before, `timer moved ${before} -> ${after}`);
await exam.page.getByTestId('flag-review').click();
note((await exam.page.getByTestId('flag-review').getAttribute('aria-pressed')) === 'true', 'flag toggled');
await exam.page.getByTestId('q-50').click();
note((await exam.page.getByRole('heading', { name: 'Question 50 of 80' }).count()) === 1, 'jumped to question 50');
await exam.page.getByTestId('q-1').click();
note((await exam.page.getByRole('heading', { name: 'Question 1 of 80' }).count()) === 1, 'returned to PBQ 1');
note((await exam.page.getByRole('button', { name: /FW-EDGE/ }).count()) > 0, 'PBQ 1 is interactive inside the exam');
await exam.page.getByTestId('finish-exam').click();
await exam.page.getByTestId('exam-results').waitFor();
for (const id of ['domain-1', 'domain-2', 'domain-3', 'domain-4', 'domain-5']) {
  note((await exam.page.getByTestId(id).count()) === 1, `results include ${id}`);
}
note((await exam.page.getByText('Independent practice benchmark — not an official CompTIA score').count()) === 1, 'benchmark label');
note(!(await overflow(exam.page)), 'exam results overflow at 1280');
await exam.page.screenshot({ path: `${out}/pbq-lab-exam-1280.png`, fullPage: true });
note(exam.errors.length === 0, `exam console ${exam.errors.join(' | ') || 'clean'}`);
await exam.page.setViewportSize({ width: 320, height: 700 });
note(!(await overflow(exam.page)), 'exam results overflow at 320');
await exam.page.setViewportSize({ width: 375, height: 800 });
note(!(await overflow(exam.page)), 'exam results overflow at 375');
await exam.page.close();

await context.close();
await browser.close();
if (failures.length) {
  console.error(`\n${failures.length} failure(s)`);
  process.exit(1);
}
console.log('\nplaywright verification passed');
