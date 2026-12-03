// Read-only browser acceptance against the PostgreSQL public reader.
// It does not start a server, post a review, sync, admit, or download the observer bundle.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('/tmp/vvp-pw/node_modules/playwright-core');
const chrome = '/home/nimda/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const base = process.env.VFL_CAMPAIGN_URL ?? 'http://127.0.0.1:8890';
const root = new URL('..', import.meta.url).pathname;
const paths = ['/', '/jurisdictions', '/flows', '/revenue', '/budgets', '/contracts', '/expenditures', '/vendors', '/reconciliation', '/investigation', '/monitoring', '/changes', '/verification', '/sources', '/lab', '/adversary', '/system'];
const viewports = [
  { width: 1920, height: 1080, label: '1920x1080' },
  { width: 1440, height: 900, label: '1440x900' },
  { width: 1280, height: 800, label: '1280x800' },
  { width: 768, height: 1024, label: '768x1024' },
  { width: 390, height: 844, label: '390x844' },
];
const shotDir = `${root}evidence/acceptance/screenshots`;
const findings = [];

function note(step, ok, detail) {
  findings.push({ step, ok, detail });
  if (!ok) console.error(`FAIL ${step}: ${detail}`);
}

async function continuity() {
  const response = await fetch(`${base}/api/continuity`);
  return response.json();
}

async function main() {
  const before = await continuity();
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const consoleErrors = [];
  const posts = [];
  try {
    for (const viewport of viewports) {
      const page = await browser.newPage({ viewport });
      page.setDefaultNavigationTimeout(60000);
      page.on('pageerror', (error) => consoleErrors.push(`${viewport.label} ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(`${viewport.label} ${message.text()}`);
      });
      page.on('request', (request) => {
        if (request.method() === 'POST') posts.push(`${viewport.label} ${request.url()}`);
        if (request.url().includes('/api/evidence')) posts.push(`${viewport.label} evidence ${request.url()}`);
      });
      for (const path of paths) {
        const response = await page.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
        const title = await page.locator('h1').first().textContent();
        const current = await page.locator('nav a[aria-current="page"]').count();
        const metrics = await page.evaluate(() => {
          const header = document.querySelector('header')?.getBoundingClientRect();
          const nav = document.querySelector('nav');
          const heights = [...document.querySelectorAll('nav a')].map((link) => link.getBoundingClientRect().height);
          return {
            scroll: document.documentElement.scrollWidth,
            client: document.documentElement.clientWidth,
            header: header ? Math.round(header.height) : 0,
            navScroll: nav ? nav.scrollWidth > nav.clientWidth + 1 : false,
            minNav: heights.length ? Math.min(...heights) : 0,
          };
        });
        note(`${viewport.label} ${path}`, response?.status() === 200 && Boolean(title) && current === 1 && metrics.scroll <= metrics.client + 1 && metrics.minNav >= 44, `status ${response?.status()} title ${title} current ${current} scroll ${metrics.scroll} client ${metrics.client} header ${metrics.header} navScroll ${metrics.navScroll} minNav ${metrics.minNav}`);
        if (['/', '/monitoring', '/verification', '/sources', '/budgets'].includes(path)) {
          await page.screenshot({ path: `${shotDir}/reconcile-${viewport.label}${path === '/' ? '-overview' : path.replaceAll('/', '-')}.png`, fullPage: false });
        }
      }
      await page.close();
    }

    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultNavigationTimeout(60000);
    await page.goto(`${base}/flows?jurisdiction=us-federal&series=fytd:net-receipt:t4&period=2026-10-31`);
    const flows = await page.locator('main').innerText();
    note('federal receipt total', flows.includes('186,376,346,288.16') || flows.includes('368,940,118,602.77'), flows.slice(0, 240));
    await page.goto(`${base}/expenditures?jurisdiction=us-fl-sanford&fy=2026&series=adopted-budget:general-fund:expenditure&role=total&period=2026-09-30`);
    const sanford = await page.locator('main').innerText();
    note('sanford expenditure total', sanford.includes('75,186,717.00'), sanford.slice(0, 200));
    await page.goto(`${base}/budgets`);
    const budgets = await page.locator('main').innerText();
    note('budget gap sentence', budgets.includes('No budget-to-actual comparison is established.'), 'gap sentence');
    note('sanford revenue on budgets or revenue page', budgets.includes('85,590,488.00') || sanford.includes('85,590,488.00'), 'looking for 85,590,488.00');

    await page.goto(`${base}/verification?factIndex=0`);
    const leaf0 = await page.locator('main').innerText();
    note('leaf 0 membership', leaf0.includes('Membership: Leaf 0 is inside the stored prefix of 44511 leaves'), leaf0.slice(0, 220));
    note('leaf 0 authenticity', leaf0.includes('Authenticity: the stored ed25519 signature verifies'), 'signature');
    note('leaf 0 authorization separate', leaf0.includes('Signer authorization: no stored policy grants this signer public key'), 'authorization is not a signature');
    note('leaf 0 unwitnessed', leaf0.includes('Witness: no independent witness is stored for this prefix'), 'retained prefix');
    note('leaf 0 incomplete', leaf0.includes('Completeness: this checkpoint covers 44511 of 52309 loaded leaves'), 'completeness');
    await page.screenshot({ path: `${shotDir}/reconcile-1280x800-leaf-0.png`, fullPage: false });

    await page.goto(`${base}/verification?factIndex=50000`);
    const leafLater = await page.locator('main').innerText();
    note('leaf 50000 membership', leafLater.includes('Membership: Leaf 50000 is inside the stored prefix of 52272 leaves'), leafLater.slice(0, 220));
    note('leaf 50000 witness', leafLater.includes('The witness signature verifies') && leafLater.includes('The witness key differs from the signer key'), 'witness');
    note('leaf 50000 witness authorization separate', leafLater.includes('No stored policy grants this witness key'), 'witness authorization');

    await page.goto(`${base}/verification?factIndex=999999`);
    const outside = await page.locator('main').innerText();
    note('leaf 999999 outside', outside.includes('Leaf 999999 is not inside the loaded log of 52309 leaves'), outside.slice(0, 180));

    await page.goto(`${base}/monitoring`);
    const monitoring = await page.locator('main').innerHTML();
    note('monitoring fact link', monitoring.includes('href="/facts/f67a9e40420339853a78aa203"') && monitoring.includes('href="/facts/fd823c86e9483c90286af5dc2"') && monitoring.includes('href="/facts/f45745da457ce4de7edc5d9be"'), 'table 5 lines 5691 5692 5693');
    note('monitoring rule link', monitoring.includes('href="/monitoring#rule-table5-partition"'), 'rule');
    note('monitoring source link', monitoring.includes('href="/sources/7b2b294088ac2af01d3caa26d4dc304f4c60b20104c58c8009fd779d3bb1e0dc"'), 'table 5 observation');
    note('coverage link', monitoring.includes('href="/sources#coverage-') && monitoring.includes('href="/sources#dataset-'), 'coverage');
    note('not fraud', monitoring.includes('not a finding of fraud or corruption'), 'alert label');

    const sourceHref = '/sources/7b2b294088ac2af01d3caa26d4dc304f4c60b20104c58c8009fd779d3bb1e0dc';
    const sourceResponse = await page.goto(`${base}${sourceHref}`);
    const sourceText = await page.locator('main').innerText();
    note('source evidence page', sourceResponse?.status() === 200 && sourceText.includes('mts_table_5') && sourceText.includes('Content SHA-256'), `status ${sourceResponse?.status()}`);

    const factResponse = await page.goto(`${base}/facts/f67a9e40420339853a78aa203`);
    const factText = await page.locator('main').innerText();
    note('fact evidence page', factResponse?.status() === 200 && factText.includes('5691') && factText.includes('Source evidence'), `status ${factResponse?.status()}`);

    await page.goto(`${base}/investigation`);
    const investigation = await page.locator('main').innerText();
    note('investigation mapping', investigation.includes('mapping-defect') && investigation.includes('is labeled fraud or corruption'), investigation.slice(0, 180));

    await page.goto(`${base}/jurisdictions`);
    const jurisdictions = await page.locator('main').innerText();
    note('stored jurisdictions', ['us-federal', 'us-fl-sanford', 'us-fl-seminole-county', 'qualification-fixture', 'harbor-city'].every((id) => jurisdictions.includes(id)), 'ids');

    const health = await (await page.request.get(`${base}/api/health`)).json();
    note('reader health', health.signerKeyLoaded === false && health.databaseRole === 'reader' && health.chainRequired === false && health.bind === '127.0.0.1', `role ${health.databaseRole} revision ${health.revision}`);

    const phone = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await phone.goto(`${base}/verification?factIndex=0`);
    const phoneMetrics = await phone.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
      navScroll: (document.querySelector('nav')?.scrollWidth ?? 0) > (document.querySelector('nav')?.clientWidth ?? 0) + 1,
    }));
    note('phone verification fits', phoneMetrics.scroll <= phoneMetrics.client + 1 && phoneMetrics.navScroll, JSON.stringify(phoneMetrics));
    await phone.screenshot({ path: `${shotDir}/reconcile-390x844-leaf-0.png`, fullPage: false });
    const afterScroll = await phone.evaluate(() => {
      const nav = document.querySelector('nav');
      const link = nav?.querySelector('a:last-child');
      if (!nav || !link) return false;
      nav.scrollLeft = nav.scrollWidth;
      const box = link.getBoundingClientRect();
      return box.right <= window.innerWidth + 1 && box.left < window.innerWidth && box.left >= 0;
    });
    note('phone nav scrolls to the last workspace', afterScroll, 'last nav link enters the viewport');

    note('no posts and no observer bundle', posts.length === 0, posts.join(' | ') || 'none');
    note('console', consoleErrors.length === 0, consoleErrors.join(' | ') || 'no console errors');
  } finally {
    await browser.close();
  }

  const after = await continuity();
  note('dataset preserved', JSON.stringify(before) === JSON.stringify(after), `before ${before.leafCount} after ${after.leafCount} checkpoints ${after.checkpointCount}`);
  const passed = findings.every((item) => item.ok);
  mkdirSync(`${root}evidence/acceptance`, { recursive: true });
  writeFileSync(`${root}evidence/acceptance/browser-postgresql.json`, `${JSON.stringify({
    passed,
    base,
    mode: 'postgresql-reader',
    wrote: false,
    observerBundleFetched: false,
    viewports: viewports.map((viewport) => viewport.label),
    continuityBefore: before,
    continuityAfter: after,
    findings,
  }, null, 2)}\n`);
  console.log(`postgresql browser campaign ${passed ? 'passed' : 'failed'} steps=${findings.length}`);
  if (!passed) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'postgresql browser campaign failed');
  process.exit(1);
});
