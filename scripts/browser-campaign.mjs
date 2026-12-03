// Exercises the public HTML workspaces in Chromium. It does not open a database and it does not hold a signing key.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('/tmp/vvp-pw/node_modules/playwright-core');
const chrome = '/home/nimda/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const root = new URL('..', import.meta.url).pathname;
const paths = ['/', '/jurisdictions', '/flows', '/revenue', '/budgets', '/contracts', '/expenditures', '/vendors', '/reconciliation', '/verification', '/sources', '/lab', '/adversary', '/system'];

const findings = [];

function note(step, ok, detail) {
  findings.push({ step, ok, detail });
  if (!ok) console.error(`FAIL ${step}: ${detail}`);
}

function start(dataDir) {
  const env = { ...process.env };
  delete env.VFL_SIGNING_KEY;
  delete env.VFL_DATABASE_URL;
  delete env.VFL_READER_URL;
  delete env.VFL_WRITER_URL;
  delete env.VFL_INGEST_URL;
  env.VFL_PORT = '0';
  env.VFL_DATA = dataDir;
  const child = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/public-server.ts'], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error(`server did not listen\n${buffer}`)), 20000);
    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const match = buffer.match(/listening 127\.0\.0\.1:(\d+)/);
      if (!match) return;
      clearTimeout(timer);
      resolve({ port: Number(match[1]), child });
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited ${code} before listening`));
    });
  });
}

async function main() {
  const loaded = await start(join(root, 'data'));
  const emptyDir = mkdtempSync(join(tmpdir(), 'vfl-empty-'));
  const empty = await start(emptyDir);
  const rejectedDir = mkdtempSync(join(tmpdir(), 'vfl-rejected-'));
  mkdirSync(join(rejectedDir, 'observations'));
  writeFileSync(join(rejectedDir, 'observations', 'bad.json'), '{');
  const rejected = await start(rejectedDir);
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const consoleErrors = [];
  try {
    for (const viewport of [{ width: 1280, height: 800, label: 'desktop' }, { width: 390, height: 844, label: 'mobile' }]) {
      const page = await browser.newPage({ viewport });
      page.on('pageerror', (error) => consoleErrors.push(`${viewport.label} ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(`${viewport.label} ${message.text()}`);
      });
      for (const path of paths) {
        const response = await page.goto(`http://127.0.0.1:${loaded.port}${path}`, { waitUntil: 'domcontentloaded' });
        const title = await page.locator('h1').first().textContent();
        const current = await page.locator('nav a[aria-current="page"]').count();
        note(`${viewport.label} ${path}`, response?.status() === 200 && Boolean(title) && current === 1, `status ${response?.status()} title ${title} current ${current}`);
      }
      const link = page.locator('nav a').first();
      const box = await link.boundingBox();
      note(`${viewport.label} nav target`, Boolean(box && box.height >= 44), `height ${box?.height ?? 0}`);
      await page.close();
    }

    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.goto(`http://127.0.0.1:${loaded.port}/`);
    const overview = await page.locator('main').innerText();
    note('overview separates synthetic and publisher figures', overview.includes('4500.00 USD') && overview.includes('33085391759486.58') && overview.includes('not added together'), 'expected both figures and the separation sentence');

    await page.goto(`http://127.0.0.1:${loaded.port}/expenditures`);
    await page.locator('select[name=fund]').selectOption('water');
    await page.locator('input[name=q]').fill('');
    await page.locator('button[type=submit]').click();
    await page.waitForURL(/fund=water/);
    const water = await page.locator('main').innerText();
    note('water fund filter', water.includes('water'), 'filtered journals should mention the water fund');

    await page.locator('input[name=q]').fill('zzzz-no-such-memo');
    await page.locator('input[name=q]').press('Enter');
    await page.waitForURL(/zzzz-no-such-memo/);
    const none = await page.locator('main').innerText();
    note('unmatched expenditure filter', none.includes('No synthetic journal matches'), none.slice(0, 180));

    const hostile = await page.goto('http://127.0.0.1:${loaded.port}/expenditures?q=%3Cscript%3Ealert(1)%3C/script%3E'.replace('${loaded.port}', String(loaded.port)));
    const hostileHtml = await hostile?.text() ?? '';
    note('hostile query is escaped', hostileHtml.includes('&lt;script&gt;') && !hostileHtml.includes('<script>alert'), 'raw script tag was present');

    await page.goto(`http://127.0.0.1:${loaded.port}/adversary`);
    await page.getByRole('link', { name: 'truncation' }).click();
    const adversary = await page.locator('main').innerText();
    note('adversary truncation', adversary.includes('rejected'), adversary.slice(0, 200));
    await page.goto(`http://127.0.0.1:${loaded.port}/adversary?kind=not-a-demonstration`);
    const unknown = await page.locator('main').innerText();
    note('unknown adversary', unknown.includes('rejected'), unknown.slice(0, 160));

    await page.goto(`http://127.0.0.1:${loaded.port}/verification`);
    await page.locator('input[name=index]').fill('3');
    await page.getByRole('button', { name: 'Check synthetic leaf' }).click();
    await page.waitForURL(/index=3/);
    const included = await page.locator('main').innerText();
    note('inclusion leaf 3', included.includes('the leaf is in this root'), included.slice(0, 240));
    await page.locator('input[name=index]').fill('99');
    await page.getByRole('button', { name: 'Check synthetic leaf' }).click();
    const excluded = await page.locator('main').innerText();
    note('inclusion leaf 99', excluded.includes('not in this root'), excluded.slice(0, 240));

    await page.goto(`http://127.0.0.1:${loaded.port}/sources`);
    const sourceLink = page.locator('table a').first();
    const sourceHref = await sourceLink.getAttribute('href');
    await sourceLink.click();
    const drilled = await page.locator('main').innerText();
    note('source drill-down', drilled.includes('contentSha256') && drilled.includes('coverageGap'), `href ${sourceHref}`);

    await page.goto(`http://127.0.0.1:${loaded.port}/reconciliation`);
    await page.locator('input[name=anomalyId]').fill('duplicate-payment');
    await page.locator('input[name=explanation]').fill('same payee and amount on one date');
    await page.getByRole('button', { name: 'Record a review note' }).click();
    await page.waitForURL(/\/reconciliation\?review=recorded/);
    const review = await page.locator('main').innerText();
    note('review note', review.includes('Review note recorded') && review.includes('investigation-lead') && review.includes('duplicate-payment') && review.includes('not a finding of fraud'), review.slice(0, 240));

    const evidence = await page.request.get(`http://127.0.0.1:${loaded.port}/api/evidence`);
    const bundle = await evidence.json();
    note('evidence export', evidence.status() === 200 && bundle.schema === 'vfl-evidence-bundle-v1' && bundle.label === 'synthetic' && bundle.leaves.length === 10, `status ${evidence.status()} leaves ${bundle.leaves?.length}`);

    const health = await page.request.get(`http://127.0.0.1:${loaded.port}/api/health`);
    const healthBody = await health.json();
    note('health refuses signing and database', healthBody.signerKeyLoaded === false && healthBody.databaseOpenedByPublicProcess === false && healthBody.databaseUrlPresent === false, JSON.stringify(healthBody));

    const missing = await page.goto(`http://127.0.0.1:${loaded.port}/missing`);
    note('missing route', missing?.status() === 404, `status ${missing?.status()}`);

    const emptyPage = await browser.newPage();
    const emptyResponse = await emptyPage.goto(`http://127.0.0.1:${empty.port}/`);
    const emptyText = await emptyPage.locator('main').innerText();
    note('empty data directory', emptyResponse?.status() === 200 && emptyText.includes('No public observations are loaded') && emptyText.includes('4500.00 USD'), emptyText.slice(0, 180));
    await emptyPage.goto(`http://127.0.0.1:${empty.port}/sources`);
    const emptySources = await emptyPage.locator('main').innerText();
    note('empty sources', emptySources.includes('not a complete import'), emptySources.slice(0, 160));

    const rejectedPage = await browser.newPage();
    await rejectedPage.goto(`http://127.0.0.1:${rejected.port}/sources`);
    const rejectedText = await rejectedPage.locator('main').innerText();
    note('failed import is listed', rejectedText.includes('bad.json'), rejectedText.slice(0, 200));

    note('console', consoleErrors.length === 0, consoleErrors.join(' | ') || 'no console errors');
  } finally {
    await browser.close();
    loaded.child.kill('SIGTERM');
    empty.child.kill('SIGTERM');
    rejected.child.kill('SIGTERM');
  }

  const passed = findings.every((item) => item.ok);
  mkdirSync(join(root, 'evidence/browser'), { recursive: true });
  writeFileSync(join(root, 'evidence/browser/campaign.json'), `${JSON.stringify({
    passed,
    viewports: ['1280x800', '390x844'],
    bind: '127.0.0.1',
    dataDir: 'data',
    findings,
  }, null, 2)}\n`);
  console.log(`browser campaign ${passed ? 'passed' : 'failed'} steps=${findings.length}`);
  if (!passed) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'browser campaign failed');
  process.exit(1);
});
