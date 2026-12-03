// Phase IV visual and functional acceptance against the PostgreSQL reader on 127.0.0.1:8890.
// It does not start a server, does not download the observer bundle, and does not write to the database.

import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require('/tmp/vvp-pw/node_modules/playwright-core');
const chrome = '/home/nimda/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const base = 'http://127.0.0.1:8890';
const outDir = 'evidence/phase4/screenshots';
const findings = [];

function note(step, ok, detail) {
  findings.push({ step, ok, detail });
  console.log(`${ok ? 'ok' : 'FAIL'} ${step}: ${detail}`);
}

async function textOf(page) {
  return page.locator('body').innerText();
}

async function shot(page, name) {
  await page.screenshot({ path: `${outDir}/${name}.png`, fullPage: false });
  const metrics = await page.evaluate(() => {
    const header = document.querySelector('header');
    const main = document.querySelector('main');
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    const sample = main?.innerText?.slice(0, 180)?.replace(/\s+/g, ' ') ?? '';
    return {
      overflow,
      headerHeight: header?.getBoundingClientRect().height ?? 0,
      viewport: window.innerHeight,
      mainTop: main?.getBoundingClientRect().top ?? 0,
      sample,
    };
  });
  return metrics;
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const health = await fetch(`${base}/api/health`).then((response) => response.json());
  note('health', health.ok === true && health.signerKeyLoaded === false && health.databaseRole === 'reader' && health.writerCredentialPresent === false && health.chainRequired === false && /^[0-9a-f]{40}$/.test(health.revision) && health.packageVersion === '0.1.0', `revision ${health.revision} source ${health.revisionSource}`);
  const continuity = await fetch(`${base}/api/continuity`).then((response) => response.json());
  note('continuity', continuity.prefixMatches === true && continuity.extended === true && continuity.retainedSize === 44511 && continuity.leafCount === 52309 && continuity.signedThrough === 52309 && continuity.witnessedThrough === 52309 && continuity.checkpointCount === 7 && continuity.chainRequired === false, `signed ${continuity.signedThrough} witnessed ${continuity.witnessedThrough} retained ${continuity.retainedSize}`);

  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  const consoleErrors = [];
  try {
    const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    desktop.setDefaultNavigationTimeout(60000);
    desktop.on('pageerror', (error) => consoleErrors.push(error.message));
    const checks = [
      ['/', 'overview', ['Persistent public records', 'different properties', 'Observed', 'Checkpoint-covered', 'Witnessed', 'Reconciled', 'Harbor City']],
      ['/jurisdictions', 'jurisdictions', ['us-fl-seminole-county', 'us-fl-sanford', 'harbor-city']],
      ['/flows?jurisdiction=us-federal&fy=2027&series=fytd:net-receipt:t4&period=2026-10-31', 'flows-receipts', ['186,376,346,288.16 USD', 'Total -- Individual Income Taxes', 'not added together', 'Largest stored lines']],
      ['/flows?jurisdiction=us-federal&fy=2025&series=fytd:net-outlay:t5&role=total&period=2025-09-30', 'flows-outlays', ['7,009,973,667,049.30 USD', 'Total Outlays']],
      ['/flows?jurisdiction=us-federal&fy=2025&series=fytd:net-receipt:t4&role=total&period=2025-09-30', 'flows-receipt-total', ['5,234,616,386,315.43 USD', 'Total -- Receipts']],
      ['/flows?jurisdiction=us-federal&fy=2027&series=fytd:net-receipt:t4&compare=years&category=Total%20--%20Individual%20Income%20Taxes', 'history', ['Historical comparison', 'One stored figure per fiscal year']],
      ['/flows?jurisdiction=us-federal&series=award:obligation&fy=2025&view=relationships', 'relationships', ['Documented edges from aggregate federal receipt lines to awards: 0']],
      ['/revenue', 'revenue', ['Revenue', '186,376,346,288.16 USD']],
      ['/expenditures', 'expenditures', ['op-browser-1', 'no funds transmitted', 'not a finding of fraud']],
      ['/budgets', 'budgets', ['Adopted budget', 'Proposed budget', 'Amended budget', 'Millage rates', '46,899,721.00 USD', '500,546,175.00 USD', '(411,064,579) (not stored as exact USD)', '7.325 (not stored as exact USD)', 'estimated 228.9 millions', 'No stored line is a transfer', 'No stored line is a fund-balance', 'not a disbursement']],
      ['/flows?jurisdiction=us-fl-sanford&fy=2026&series=adopted-budget:general-fund:revenue&role=total', 'sanford', ['85,590,488.00 USD', 'City of Sanford']],
      ['/contracts', 'contracts', ['Award']],
      ['/vendors', 'vendors', ['Vendors']],
      ['/reconciliation', 'reconciliation', ['not a finding of fraud']],
      ['/investigation', 'investigation', ['Corrected mapping', 'mapping-defect', 'is labeled fraud or corruption', 'Historical discrepancy']],
      ['/monitoring', 'monitoring', ['table5-partition', 'coverage-gap', 'not a finding of fraud', 'Synchronization']],
      ['/changes', 'changes', ['published', 'The effective date is the publisher period', 'not a second execution']],
      ['/verification', 'verification', ['Independently witnessed', 'matches the prefix', 'does not establish completeness', 'No confirmed anchor is stored for this root']],
      ['/sources', 'sources', ['sanford-fy2026-adopted-budget', 'html-landing-not-a-dataset']],
      ['/lab', 'lab', ['Mathematics']],
      ['/adversary', 'adversary', ['Adversary']],
      ['/system', 'system', ['Health JSON']],
    ];
    for (const [path, name, expected] of checks) {
      const response = await desktop.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
      const body = await textOf(desktop);
      const missing = expected.filter((item) => !body.includes(item));
      const current = await desktop.locator('nav a[aria-current="page"]').count();
      const metrics = await shot(desktop, `desktop-${name}`);
      const bundleLink = await desktop.locator('a[href="/api/evidence?profile=observer"]').count();
      note(`desktop ${name}`, response?.status() === 200 && missing.length === 0 && (path === '/' ? current === 1 : current >= 0) && metrics.overflow <= 1, missing.length ? `missing ${missing.join(' | ')}` : `status ${response?.status()} overflow ${metrics.overflow} header ${Math.round(metrics.headerHeight)} mainTop ${Math.round(metrics.mainTop)} bundleLinks ${bundleLink}`);
    }
    const navBox = await desktop.locator('nav a').first().boundingBox();
    note('desktop nav target', Boolean(navBox && navBox.height >= 44), `height ${navBox?.height ?? 0}`);

    await desktop.goto(`${base}/flows?jurisdiction=us-federal&fy=2027&series=fytd:net-receipt:t4&period=2026-10-31`, { waitUntil: 'domcontentloaded' });
    await desktop.locator('select[name="jurisdiction"]').selectOption('us-fl-sanford');
    await desktop.locator('button[type="submit"]').click();
    await desktop.waitForURL(/jurisdiction=us-fl-sanford/);
    note('jurisdiction control', (await textOf(desktop)).includes('City of Sanford'), desktop.url());
    const fact = desktop.locator('main a[href^="/facts/"]').first();
    await fact.click();
    await desktop.waitForURL(/\/facts\//);
    const factText = await textOf(desktop);
    note('fact inspection', factText.includes('assurances') && factText.includes('observed') && factText.includes('source'), 'fact page');
    await shot(desktop, 'desktop-fact');

    await desktop.goto(`${base}/contracts`, { waitUntil: 'domcontentloaded' });
    const award = desktop.locator('a[href^="/awards/"]').first();
    if (await award.count()) {
      await award.click();
      await desktop.waitForURL(/\/awards\//);
      note('award drill-down', (await textOf(desktop)).includes('No vendor payment record is stored'), 'award page');
      await shot(desktop, 'desktop-award');
    } else {
      note('award drill-down', false, 'no award link');
    }

    await desktop.goto(`${base}/monitoring?watch=us-fl-sanford`, { waitUntil: 'domcontentloaded' });
    note('monitoring watch', (await textOf(desktop)).includes('Local watch'), 'watch applied');

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    mobile.setDefaultNavigationTimeout(60000);
    const mobilePaths = [
      ['/', 'overview'],
      ['/flows?jurisdiction=us-federal&fy=2027&series=fytd:net-receipt:t4&period=2026-10-31', 'flows'],
      ['/budgets', 'budgets'],
      ['/investigation', 'investigation'],
      ['/verification', 'verification'],
      ['/changes', 'changes'],
      ['/monitoring', 'monitoring'],
      ['/jurisdictions', 'jurisdictions'],
    ];
    for (const [path, name] of mobilePaths) {
      const response = await mobile.goto(`${base}${path}`, { waitUntil: 'domcontentloaded' });
      const metrics = await shot(mobile, `mobile-${name}`);
      const body = await textOf(mobile);
      note(`mobile ${name}`, response?.status() === 200 && metrics.overflow <= 1 && body.length > 80, `overflow ${metrics.overflow} header ${Math.round(metrics.headerHeight)} mainTop ${Math.round(metrics.mainTop)}`);
    }
    const skip = await mobile.locator('a.skip').count();
    note('skip link', skip === 1, `count ${skip}`);
  } finally {
    await browser.close();
  }
  note('page errors', consoleErrors.length === 0, consoleErrors.join(' | ') || 'none');
  const report = { passed: findings.every((item) => item.ok), findings, consoleErrors };
  writeFileSync('evidence/phase4/browser-qualification.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, failed: findings.filter((item) => !item.ok).map((item) => item.step) }));
  if (!report.passed) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
