// PostgreSQL-backed browser qualification. It does not start a file-mode server and it does not download the observer bundle.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('/tmp/vvp-pw/node_modules/playwright-core');
const chrome = '/home/nimda/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const base = 'http://127.0.0.1:8890';
const findings = [];

function note(step, ok, detail) {
  findings.push({ step, ok, detail });
  console.log(`${ok ? 'ok' : 'FAIL'} ${step}: ${detail}`);
}

async function textOf(page) {
  return page.locator('body').innerText();
}

async function main() {
  const health = await fetch(`${base}/api/health`).then((response) => response.json());
  note('health reader', health.ok === true && health.signerKeyLoaded === false && health.databaseOpenedByPublicProcess === true && health.databaseRole === 'reader' && health.writerCredentialPresent === false && health.chainRequired === false, JSON.stringify(health));
  const continuity = await fetch(`${base}/api/continuity`).then((response) => response.json());
  note('continuity prefix', continuity.prefixMatches === true && continuity.extended === true && continuity.chainRequired === false && continuity.retainedSize === 44511 && continuity.leafCount >= 52309, `size ${continuity.retainedSize} leaves ${continuity.leafCount} prefix ${continuity.prefixMatches} extended ${continuity.extended}`);
  note('anchor is not correctness', typeof continuity.anchorNote === 'string' && continuity.anchorNote.includes('does not establish completeness'), continuity.anchorNote ?? '');

  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const inventory = [];
  const consoleErrors = [];
  try {
    const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    desktop.on('pageerror', (error) => consoleErrors.push(error.message));
    const checks = [
      ['/', ['Persistent public records', 'loaded from PostgreSQL', 'Harbor City']],
      ['/jurisdictions', ['us-fl-seminole-county', 'us-fl-sanford', 'harbor-city']],
      ['/flows?jurisdiction=us-federal&fy=2027&series=fytd:net-receipt:t4&period=2026-10-31', ['186,376,346,288.16 USD', 'Total -- Individual Income Taxes', 'not added together']],
      ['/flows?jurisdiction=us-federal&fy=2025&series=fytd:net-outlay:t5&role=total&period=2025-09-30', ['7,009,973,667,049.30 USD', 'Total Outlays']],
      ['/flows?jurisdiction=us-federal&fy=2025&series=fytd:net-receipt:t4&role=total&period=2025-09-30', ['5,234,616,386,315.43 USD', 'Total -- Receipts']],
      ['/revenue', ['Revenue', '186,376,346,288.16 USD']],
      ['/expenditures', ['op-browser-1', 'op-browser-2', 'op-browser-3', 'no funds transmitted', 'not a finding of fraud']],
      ['/budgets', ['46,899,721.00 USD', '85,590,488.00 USD', '500,546,175.00 USD', '(411,064,579) (not stored as exact USD)', '7.325 (not stored as exact USD)', 'estimated 228.9 millions', 'reported 49.3 millions', 'tentative', 'not a disbursement']],
      ['/flows?jurisdiction=us-fl-sanford&fy=2026&series=adopted-budget:general-fund:revenue&role=total', ['85,590,488.00 USD', 'City of Sanford']],
      ['/flows?jurisdiction=us-fl-seminole-county&fy=2024&series=row-total&role=parent', ['Seminole County, Florida']],
      ['/flows?jurisdiction=us-federal&series=award:obligation&fy=2025&view=relationships', ['Documented edges from aggregate federal receipt lines to awards: 0']],
      ['/contracts', ['Award']],
      ['/reconciliation', ['not a finding of fraud']],
      ['/investigation', ['mapping-defect', 'is labeled fraud or corruption']],
      ['/monitoring', ['table5-partition', 'coverage-gap', 'freshness', 'mts-table-2', 'not a finding of fraud']],
      ['/changes', ['published', 'revised', 'The effective date is the publisher period', 'not a second execution']],
      ['/verification', ['matches the prefix', 'later leaves extend', 'does not establish completeness']],
      ['/sources', ['sanford-fy2026-adopted-budget', 'phase3-source-gaps', 'html-landing-not-a-dataset']],
      ['/monitoring?watch=us-fl-sanford', ['Local watch', 'us-fl-sanford']],
    ];
    for (const [path, expected] of checks) {
      const response = await desktop.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
      const body = await textOf(desktop);
      const missing = expected.filter((item) => !body.includes(item));
      const current = await desktop.locator('nav a[aria-current="page"]').count();
      note(`desktop ${path}`, response?.status() === 200 && missing.length === 0 && current === 1, missing.length ? `missing ${missing.join(' | ')}` : `status ${response?.status()} current ${current}`);
      const controls = {
        path,
        nav: await desktop.locator('nav a').allTextContents(),
        buttons: await desktop.locator('button').allTextContents(),
        fields: await desktop.locator('input, select, textarea').count(),
        links: await desktop.locator('main a').count(),
      };
      inventory.push(controls);
    }
    const navBox = await desktop.locator('nav a').first().boundingBox();
    note('desktop nav target', Boolean(navBox && navBox.height >= 44), `height ${navBox?.height ?? 0}`);
    await desktop.goto(`${base}/flows?jurisdiction=us-federal&fy=2027&series=fytd:net-receipt:t4&period=2026-10-31`, { waitUntil: 'domcontentloaded' });
    mkdirSync('evidence/browser', { recursive: true });
    await desktop.screenshot({ path: 'evidence/browser/phase3-desktop.png', fullPage: false });
    const award = desktop.locator('a[href^="/awards/"]').first();
    await desktop.goto(`${base}/contracts`, { waitUntil: 'domcontentloaded' });
    await award.click();
    await desktop.waitForURL(/\/awards\//);
    note('award drill-down', (await textOf(desktop)).includes('No vendor payment record is stored'), 'award page');
    const factLink = desktop.locator('main a[href^="/facts/"]').first();
    const factHref = await factLink.getAttribute('href');
    await factLink.click();
    await desktop.waitForURL(/\/facts\//);
    const factBody = await textOf(desktop);
    note('fact provenance', factBody.includes('observation') && factBody.includes('canonicalSha256') && factBody.includes('source-literal-preserved'), factHref ?? 'no fact link');
    await desktop.goto(`${base}/flows?jurisdiction=us-federal&fy=2025&series=fytd:net-receipt:t4&compare=years&category=Total%20--%20Individual%20Income%20Taxes`, { waitUntil: 'domcontentloaded' });
    note('historical comparison', (await textOf(desktop)).includes('Historical comparison'), 'year comparison');
    await desktop.close();

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    mobile.on('pageerror', (error) => consoleErrors.push(error.message));
    await mobile.goto(`${base}/budgets`, { waitUntil: 'domcontentloaded' });
    const mobileText = await textOf(mobile);
    const mobileBox = await mobile.locator('nav a').first().boundingBox();
    note('mobile budgets', mobileText.includes('46,899,721.00 USD') && mobileText.includes('tentative') && Boolean(mobileBox && mobileBox.height >= 44), `height ${mobileBox?.height ?? 0}`);
    await mobile.screenshot({ path: 'evidence/browser/phase3-mobile.png', fullPage: false });
    await mobile.goto(`${base}/flows?jurisdiction=us-fl-sanford&fy=2026&series=adopted-budget:ad-valorem&role=leaf`, { waitUntil: 'domcontentloaded' });
    note('mobile sanford drill-down', (await textOf(mobile)).includes('46,899,721.00 USD'), 'sanford ad valorem');
    await mobile.close();
  } finally {
    await browser.close();
  }
  note('console errors', consoleErrors.length === 0, consoleErrors.join('; ') || 'none');
  const report = {
    generatedAt: new Date().toISOString(),
    mode: 'postgresql-reader',
    distinguishedFrom: 'evidence/browser file-mode campaign in commit 14887d1',
    base,
    continuity,
    inventory,
    consoleErrors,
    findings,
    passed: findings.every((item) => item.ok),
  };
  writeFileSync('evidence/phase3/browser-qualification.json', `${JSON.stringify(report, null, 2)}\n`);
  if (!report.passed) process.exit(1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'browser qualification failed');
  process.exit(1);
});
