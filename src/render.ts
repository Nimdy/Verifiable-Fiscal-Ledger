import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { balanceOf } from './accounting.ts';
import { demonstrate } from './adversary.ts';
import { exploreBudgets, exploreChanges, exploreComparisons, exploreInvestigation, exploreMonitoring, exploreOverview, exploreVerification, exploreWorkspace, persistedJournals, storedCoverage, storedObservations } from './explore-render.ts';
import { formatExact, escapeHtml } from './format.ts';
import { inclusionProof } from './merkle.ts';
import type { PublicSnapshot } from './snapshot.ts';
import { checkInclusion, verifyHistory } from './witness.ts';

const NAV = [
  ['/', 'Start'],
  ['/flows', 'Money'],
  ['/revenue', 'Revenue'],
  ['/expenditures', 'Spending'],
  ['/budgets', 'Budgets'],
  ['/contracts', 'Contracts'],
  ['/vendors', 'Vendors'],
  ['/jurisdictions', 'Places'],
  ['/sources', 'Evidence'],
  ['/monitoring', 'Alerts'],
  ['/investigation', 'Questions'],
  ['/verification', 'Verify'],
  ['/reconciliation', 'Compare'],
  ['/changes', 'Changes'],
  ['/lab', 'Research'],
  ['/adversary', 'Attacks'],
  ['/system', 'System'],
] as const;

const NAV_GROUPS: { label: string; hrefs: string[] }[] = [
  { label: 'Explore', hrefs: ['/', '/flows', '/revenue', '/expenditures', '/budgets', '/contracts', '/vendors', '/jurisdictions'] },
  { label: 'Check', hrefs: ['/sources', '/monitoring', '/investigation', '/verification'] },
  { label: 'Advanced', hrefs: ['/reconciliation', '/changes', '/lab', '/adversary', '/system'] },
];

export function renderPage(pathname: string, snapshot: PublicSnapshot, query: URLSearchParams): string {
  const body = page(pathname, snapshot, query);
  const byHref = new Map<string, string>(NAV.map(([href, label]) => [href, label]));
  const nav = NAV_GROUPS.map((group) => {
    const links = group.hrefs.map((href) => {
      const label = byHref.get(href) ?? href;
      return `<a href="${href}"${href === pathname ? ' aria-current="page"' : ''}>${escapeHtml(label)}</a>`;
    }).join('');
    return `<span class="nav-label">${escapeHtml(group.label)}</span>${links}`;
  }).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Follow the money · ZeroBandwidth Verifiable Governance</title>
<style>
  :root {
    color-scheme: light;
    --ink:#172033; --muted:#3e4553; --paper:#f3efe4; --card:#fffdf8; --line:#d9d0c1;
    --seal:#0e4d45; --seal-ink:#f7f4ec; --brass:#8c6239; --caution:#8a3b12; --accent: var(--seal);
  }
  * { box-sizing: border-box; }
  body { margin:0; font:16px/1.55 "Source Sans 3", "Segoe UI", sans-serif; color:var(--ink); background:var(--paper); }
  .skip { position:absolute; left:-999px; top:0; background:var(--card); color:var(--ink); padding:.6rem 1rem; z-index:4; }
  .skip:focus { left:1rem; top:1rem; }
  header, main, footer { padding:1rem clamp(1rem, 3vw, 2.5rem); max-width:100%; min-width:0; }
  header { border-bottom:1px solid var(--line); background:var(--card); position:sticky; top:0; z-index:2; }
  .brand { display:flex; gap:.75rem; align-items:center; min-width:0; flex-wrap:wrap; }
  .mark { width:2.4rem; height:2.4rem; flex:0 0 auto; }
  .brand p { margin:0; }
  .kicker, .brand-name { font:700 .72rem/1.2 system-ui, sans-serif; letter-spacing:.14em; text-transform:uppercase; color:var(--brass); }
  .brand-product { font:650 1.15rem/1.2 "Source Serif 4", Georgia, serif; }
  .brand-product span { color:var(--seal); }
  .tagline { margin:.35rem 0 .7rem; color:var(--muted); }
  nav { display:flex; flex-wrap:wrap; gap:.4rem; align-items:center; }
  .nav-label { flex:0 0 auto; font:700 .68rem/1 system-ui, sans-serif; letter-spacing:.08em; text-transform:uppercase; color:var(--muted); padding:0 .15rem; }
  nav a, button, input[type=submit] { color:var(--seal); text-decoration:none; border:1px solid var(--line); background:var(--card); border-radius:999px; padding:.55rem .8rem; min-height:44px; display:inline-flex; align-items:center; font:600 .92rem/1.2 system-ui, sans-serif; }
  nav a[aria-current=page] { background:var(--seal); color:var(--seal-ink); border-color:var(--seal); }
  main { max-width:76rem; min-width:0; overflow-x:auto; }
  h1, h2, h3 { font-family:"Source Serif 4", Georgia, serif; font-weight:650; line-height:1.15; }
  h1 { font-size:clamp(1.8rem, 3vw, 2.6rem); margin:.2rem 0 .5rem; }
  .lede { font-size:1.08rem; max-width:42rem; }
  .hero { margin-bottom:1.2rem; }
  .questions { display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap:.75rem; margin:1rem 0; }
  .questions a { display:flex; flex-direction:column; gap:.25rem; min-height:44px; padding:1rem; border:1px solid var(--line); border-top:3px solid var(--seal); background:var(--card); color:var(--ink); text-decoration:none; border-radius:0; }
  .questions a span { color:var(--muted); font-weight:400; }
  .limits { display:grid; grid-template-columns:repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap:.75rem; }
  .limits h2 { font-size:1.15rem; margin:.2rem 0; }
  table.compare { width:100%; table-layout:fixed; }
  table.compare th:nth-child(1), table.compare td:nth-child(1) { width:9rem; }
  table.compare th:nth-child(2), table.compare td:nth-child(2) { width:7rem; }
  table.compare th:nth-child(5), table.compare td:nth-child(5) { width:32%; }
  table { width:100%; border-collapse:collapse; background:var(--card); font:.95rem/1.4 system-ui, sans-serif; }
  th, td { border-bottom:1px solid var(--line); text-align:left; padding:.55rem; vertical-align:top; }
  caption { text-align:left; font-weight:600; padding:.4rem 0; }
  .note, .gap, .alert { background:var(--card); border:1px solid var(--line); padding:.8rem 1rem; margin:.6rem 0; }
  .gap { border-left:4px solid var(--caution); }
  .alert { border-left:4px solid var(--seal); }
  .pill { display:inline-block; border:1px solid var(--line); border-radius:999px; padding:.1rem .5rem; font:600 .8rem/1.4 system-ui, sans-serif; }
  .assurance { display:grid; grid-template-columns:repeat(auto-fit, minmax(12rem, 1fr)); gap:.6rem; margin:.8rem 0 1rem; }
  .assurance article { background:var(--card); border:1px solid var(--line); border-top:3px solid var(--seal); padding:.7rem .8rem; }
  .assurance span, .assurance p { font:.82rem/1.35 system-ui, sans-serif; margin:0; color:var(--muted); }
  .assurance strong { display:block; margin:.2rem 0; font:600 1.15rem/1.2 system-ui, sans-serif; color:var(--ink); }
  .chart { width:100%; height:auto; background:var(--card); border:1px solid var(--line); }
  .chart text { font-family:system-ui, sans-serif; fill:var(--ink); }
  pre { overflow:auto; background:var(--card); border:1px solid var(--line); padding:.8rem; font:.85rem/1.4 ui-monospace, monospace; }
  form { display:flex; flex-wrap:wrap; gap:.5rem; margin:.8rem 0; align-items:end; max-width:100%; }
  form > * { min-width:0; max-width:100%; }
  input, select, textarea { font:inherit; padding:.5rem; min-height:44px; max-width:100%; min-width:0; border:1px solid var(--line); background:#fff; color:var(--ink); }
  p, li, td, th, a { overflow-wrap:break-word; }
  footer { color:var(--muted); border-top:1px solid var(--line); }
  :focus-visible { outline:3px solid var(--seal); outline-offset:2px; }
  @media (max-width:900px) {
    header, main, footer { padding:.8rem; }
    header { position:static; }
    nav { flex-wrap:nowrap; overflow-x:auto; padding-bottom:.15rem; }
    nav a, .nav-label { flex:0 0 auto; }
    form { display:grid; grid-template-columns:minmax(0, 1fr); }
    input, select, textarea, button { width:100%; }
    table { display:block; max-width:100%; overflow-x:auto; }
    h1 { font-size:1.6rem; }
  }
</style>
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header>
  <div class="brand">
    <svg class="mark" viewBox="0 0 48 48" aria-hidden="true"><rect width="48" height="48" rx="4" fill="#0e4d45"/><path d="M10 24h12M26 16v16M18 24l8-8M26 24h12" stroke="#f7f4ec" stroke-width="2.2" fill="none"/></svg>
    <div>
      <p class="brand-name">ZeroBandwidth</p>
      <p class="brand-product">Verifiable Governance · <span>Follow the money</span></p>
    </div>
  </div>
  <p class="tagline">Verify the vote. Follow the money. Verify the evidence.</p>
  <nav aria-label="Public records">${nav}</nav>
</header>
<main id="content">${body}</main>
<footer><p>ZeroBandwidth Verifiable Governance. Harbor City is synthetic and is not a government record. This public page does not hold a signing key. A signature is not authorization, and a prefix is not a complete ledger.</p></footer>
</body>
</html>`;
}

function publicIntro(connected: boolean): string {
  return `<section class="hero">
    <p class="kicker">Public financial records</p>
    <h1>Follow the money.</h1>
    <p class="lede">See where publishers reported public money coming from, where they reported it going, which source file supports the figure, and what is missing. Then check the record yourself.</p>
    <div class="questions">
      <a href="/revenue"><strong>Where did it come from?</strong><span>Reported receipts and revenue lines. A total is not a list of taxpayers.</span></a>
      <a href="/expenditures"><strong>Where was it reported as spent?</strong><span>Outlays, budget lines, and awards. An obligation is not a payment.</span></a>
      <a href="/sources"><strong>What evidence exists?</strong><span>Source files, coverage notes, and gaps that were left empty.</span></a>
      <a href="/verification"><strong>Verify a record.</strong><span>Membership, signature, authorization, witness, and completeness are separate questions.</span></a>
    </div>
    <div class="limits">
      <div>
        <h2>What a check can establish</h2>
        <ul>
          <li>Whether a stored row sits inside a signed prefix.</li>
          <li>Whether the stored signature matches that prefix and ledger name.</li>
          <li>Whether a second key witnessed the same prefix.</li>
        </ul>
      </div>
      <div>
        <h2>What it cannot establish</h2>
        <ul>
          <li>That the publisher’s number is true, complete, or legally authorized.</li>
          <li>That a discrepancy is fraud. Alerts are leads, not findings.</li>
          <li>A budget-to-actual comparison. Those files do not share an account key.</li>
          <li>That Harbor City is a government. It is a labeled synthetic example.</li>
        </ul>
      </div>
    </div>
    <p>The check itself is on <a href="/verification">Verify</a>. The mathematics, the formal model, and the negative research results are in <a href="/lab">Research</a>, separate from the money pages. Operator tools are not on this public site.</p>
    <p class="note">${connected ? 'The figures below were read from the public database. Harbor City appears later and is not added to them.' : 'No government database is connected. The ledger below is the synthetic Harbor City example.'}</p>
  </section>`;
}

function page(pathname: string, snapshot: PublicSnapshot, query: URLSearchParams): string {
  if (pathname === '/') return `${publicIntro(Boolean(snapshot.explorer))}${snapshot.explorer ? `${exploreOverview(snapshot.explorer)}${overview(snapshot, false)}` : overview(snapshot, true)}`;
  if (pathname === '/jurisdictions') return jurisdictions(snapshot);
  if (pathname === '/flows') return snapshot.explorer ? exploreWorkspace(snapshot, query) + flows(snapshot, false) : flows(snapshot, true);
  if (pathname === '/revenue') {
    const published = snapshot.explorer ? exploreWorkspace(snapshot, new URLSearchParams({ ...Object.fromEntries(query), jurisdiction: query.get('jurisdiction') || 'us-federal', series: query.get('series') || 'fytd:net-receipt:t4' }), { heading: false }) : '';
    return snapshot.explorer ? `<h1>Revenue</h1><p class="lede">Amounts publishers reported as received. Monthly figures and fiscal-year-to-date figures are different series and are not added.</p>${published}${revenue(snapshot).replace('<h1>Revenue</h1>', '<h2>Synthetic and file-mode revenue</h2>')}` : revenue(snapshot);
  }
  if (pathname === '/budgets') return snapshot.explorer
    ? `<h1>Budgets</h1><p class="lede">Printed budget lines from the stored documents. An adopted line, a tentative column, and a reported actual are not the same kind of number.</p>${exploreBudgets(snapshot.explorer)}<h2>Synthetic Harbor appropriation</h2>${harborBudgets(snapshot)}`
    : `<h1>Budgets</h1>${harborBudgets(snapshot)}<p class="gap">No PostgreSQL reader is connected. File mode does not invent an adopted budget.</p>`;
  if (pathname === '/contracts') {
    const synthetic = records(snapshot, ['contract', 'contract-amendment', 'invoice', 'award', 'procurement', 'bid'], 'Contracts and procurement');
    const published = snapshot.explorer ? exploreWorkspace(snapshot, new URLSearchParams({ jurisdiction: 'us-federal', fy: query.get('fy') || '2025', series: 'award:obligation', role: 'leaf' }), { heading: false }) : '';
    return snapshot.explorer ? `<h1>Contracts and procurement</h1><p class="lede">Award obligations are promises reported by the source. They are not payments, and missing outlays were not invented.</p>${published}${synthetic.replace('<h1>Contracts and procurement</h1>', '<h2>Synthetic and file-mode contracts</h2>')}` : synthetic;
  }
  if (pathname === '/expenditures') {
    const synthetic = expenditures(snapshot, query);
    if (!snapshot.explorer) return synthetic;
    const published = exploreWorkspace(snapshot, new URLSearchParams({ jurisdiction: query.get('jurisdiction') || 'us-federal', fy: query.get('fy') || '', series: 'fytd:net-outlay:t5', role: 'parent' }), { heading: false });
    return `<h1>Expenditures</h1><p class="lede">Where publishers reported money going. A parent total and its child lines are not added. Harbor journals below are synthetic.</p>${published}${persistedJournals(snapshot.explorer)}${synthetic.replace('<h1>Expenditures</h1>', '<h2>Synthetic Harbor journals</h2>')}`;
  }
  if (pathname === '/vendors') {
    const synthetic = records(snapshot, ['vendor'], 'Vendors');
    const published = snapshot.explorer ? exploreWorkspace(snapshot, new URLSearchParams({ jurisdiction: 'us-federal', series: 'vendor' }), { heading: false }) : '';
    return snapshot.explorer ? `<h1>Vendors</h1>${published}${synthetic.replace('<h1>Vendors</h1>', '<h2>Synthetic and file-mode vendors</h2>')}` : synthetic;
  }
  if (pathname === '/reconciliation') {
    const recorded = query.get('review') === 'recorded' && snapshot.reviews.length > 0
      ? '<p class="alert">Review note recorded. Determination: investigation-lead. This note is stored only in this process. It is not a finding of fraud or illegality, and it is not written to the public log.</p>'
      : '';
    return snapshot.explorer
      ? `<h1>Reconciliation</h1>${recorded}${exploreComparisons(snapshot.explorer)}${reconciliation(snapshot).replace('<h1>Reconciliation</h1>', '<h2>Synthetic Harbor comparisons</h2>')}`
      : recorded + reconciliation(snapshot);
  }
  if (pathname === '/investigation') return snapshot.explorer ? exploreInvestigation(snapshot.explorer) : '<h1>Investigation</h1><p>No PostgreSQL reader is connected. File mode does not invent an investigation.</p>';
  if (pathname === '/monitoring') return snapshot.explorer ? exploreMonitoring(snapshot.explorer, query) : '<h1>Monitoring</h1><p>No PostgreSQL reader is connected. File mode does not invent alerts.</p>';
  if (pathname === '/changes') return snapshot.explorer ? exploreChanges(snapshot.explorer) : '<h1>Changes</h1><p>No PostgreSQL reader is connected. File mode has no financial change log.</p>';
  if (pathname === '/verification') {
    const harbor = verification(snapshot, query).replace('<h1>Verification</h1>', '<h2>Synthetic Harbor checks</h2>');
    const observer = snapshot.explorer ? exploreVerification(snapshot.explorer, query) : '';
    return `<h1>Verification</h1><p class="lede">Ask one question at a time. Membership, authenticity, ledger identity, signer authorization, witness, and completeness are different. A valid signature is not legal authority.</p>${observer}${harbor}`;
  }
  if (pathname === '/sources') return sources(snapshot) + (snapshot.explorer ? `${storedObservations(snapshot.explorer)}${storedCoverage(snapshot.explorer)}` : '');
  if (pathname === '/lab') return lab();
  if (pathname === '/adversary') return adversary(query);
  if (pathname === '/system') return system(snapshot);
  return '<h1>Not found</h1><p>That workspace is not on this server.</p>';
}

function overview(snapshot: PublicSnapshot, primary: boolean): string {
  const harbor = snapshot.harbor;
  const exactFacts = snapshot.facts.filter((fact) => fact.figure?.kind === 'exact');
  const withoutExactAmount = snapshot.facts.length - exactFacts.length;
  const emptyDirectory = primary
    ? '<p>No public observations are loaded in this data directory.</p>'
    : '<p>No publisher file is loaded in this process data directory. The PostgreSQL records above are a separate store.</p>';
  return `${primary ? '<h2>Synthetic Harbor City</h2>' : '<h2>Synthetic Harbor City</h2>'}
  <p class="note">${escapeHtml(harbor.disclaimer)} Observer records and this synthetic ledger are shown separately and are not added together. Harbor City is not a government record.</p>
  <table><caption>Harbor City, labeled synthetic</caption>
  <tr><th scope="row">Service expenditure</th><td>${escapeHtml(formatExact(harbor.serviceExpenditure))}</td><td>Net debit of the expense-services account before closing. Encumbrance is not included.</td></tr>
  <tr><th scope="row">Recognized disbursements</th><td>${escapeHtml(formatExact(harbor.recognizedDisbursements))}</td><td>Verified disbursements minus refunds and reversals. Obligations and suggested matches are not included.</td></tr>
  <tr><th scope="row">Consolidated fund balance</th><td>${escapeHtml(formatExact(harbor.consolidatedFundBalance))}</td><td>Sum of fund balances after closing. The internal transfer is not added again.</td></tr>
  <tr><th scope="row">Encoded budget comparison</th><td>${harbor.withinBudget ? 'inside the encoded amount' : 'outside the encoded amount'}</td><td>This is a numeric comparison with the encoded appropriation. It is not a legal conclusion.</td></tr>
  </table>
  <h2>Publisher-reported observations</h2>
  ${snapshot.facts.length === 0 ? emptyDirectory : `<p>${exactFacts.length} publisher facts have an exact currency amount. ${withoutExactAmount} additional publisher rows do not. They are not journal entries.</p>${factTable(exactFacts.slice(0, 12))}`}
  ${withoutExactAmount > 0 ? '<p>Spreadsheet number literals stay attached to their source cells and are not rewritten as cents.</p>' : ''}`;
}

function jurisdictions(snapshot: PublicSnapshot): string {
  const rows = snapshot.facts.filter((fact) => fact.kind === 'jurisdiction' || fact.jurisdictionId);
  const seen = new Set<string>();
  const storedIds = snapshot.explorer
    ? [...new Set(snapshot.explorer.facts.map((fact) => fact.jurisdictionId))].filter((id) => id !== 'harbor-city').sort()
    : [];
  const descriptions: Record<string, [string, string]> = {
    'us-federal': ['observer', 'Treasury and USAspending records in the connected reader'],
    'us-fl-seminole-county': ['observer', 'EDR county workbooks and budget PDFs in the connected reader'],
    'us-fl-sanford': ['observer', 'EDR municipal workbooks and budget PDFs in the connected reader'],
    'qualification-fixture': ['fixture', 'qualification fixture, not a government record'],
  };
  const lines: string[] = [];
  for (const id of storedIds) {
    seen.add(id);
    const [mode, description] = descriptions[id] ?? ['observer', 'stored reader records'];
    lines.push(`<tr><td>${escapeHtml(id)}</td><td>${escapeHtml(mode)}</td><td>${escapeHtml(description)}</td></tr>`);
  }
  seen.add('harbor-city');
  lines.push('<tr><td>harbor-city</td><td>synthetic municipal</td><td>FY2026, 1 October through 30 September. Synthetic. Not a government record.</td></tr>');
  for (const fact of rows) {
    if (seen.has(fact.jurisdictionId)) continue;
    seen.add(fact.jurisdictionId);
    lines.push(`<tr><td>${escapeHtml(fact.jurisdictionId)}</td><td>observer</td><td>${escapeHtml(fact.period ?? 'period not supplied')}</td></tr>`);
  }
  if (!storedIds.some((id) => id.startsWith('us-fl')) && !seen.has('us-fl')) lines.push('<tr><td>us-fl</td><td>not imported</td><td>No programmatic feed was identified from the public landing pages.</td></tr>');
  return `<h1>Jurisdictions</h1><table><caption>Known jurisdictions in this process</caption><thead><tr><th>Id</th><th>Mode</th><th>Calendar or status</th></tr></thead><tbody>${lines.join('')}</tbody></table>`;
}

function flows(snapshot: PublicSnapshot, primary: boolean): string {
  const rows = snapshot.harbor.edges.map((edge) => `<tr><td>${escapeHtml(edge.kind)}</td><td>${escapeHtml(edge.from)} → ${escapeHtml(edge.to)}</td><td>${edge.amount ? escapeHtml(formatExact(edge.amount)) : 'no amount'}</td><td>${escapeHtml(edge.classification)}</td><td>${escapeHtml(edge.ruleId)}</td></tr>`).join('');
  const title = primary ? '<h1>Follow the Money</h1>' : '<h2>Synthetic Harbor relationships</h2>';
  return `${title}<p class="note">A suggested or contradictory relationship is not a verified fact. Harbor City is synthetic and is not added to publisher figures.</p><table><caption>Documented Harbor relationships</caption><thead><tr><th>Kind</th><th>Link</th><th>Amount</th><th>Classification</th><th>Rule</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function revenue(snapshot: PublicSnapshot): string {
  const native = snapshot.harbor.records.filter((record) => record.kind === 'revenue-event' || record.label.toLowerCase().includes('tax'));
  const observer = snapshot.facts.filter((fact) => /revenue|tax|receipt/i.test(fact.label) && !/debt/i.test(fact.label));
  const debt = snapshot.facts.filter((fact) => /debt/i.test(fact.label));
  return `<h1>Revenue</h1><h2>Synthetic native revenue</h2>${factTable(native)}<h2>Publisher revenue facts</h2>${observer.length ? factTable(observer) : '<p>No publisher revenue fact is loaded.</p>'}<h2>Not revenue</h2>${debt.length ? factTable(debt) : '<p>No debt stock figure is loaded. A debt stock figure is not revenue and not an expenditure.</p>'}`;
}

function harborBudgets(snapshot: PublicSnapshot): string {
  const harbor = snapshot.harbor;
  return `<table><caption>Synthetic Harbor appropriation position</caption>
  <tr><th scope="row">Contract maximum after amendment</th><td>55000.00 USD</td></tr>
  <tr><th scope="row">Unobligated authority</th><td>${escapeHtml(formatExact(harbor.unobligated))}</td></tr>
  <tr><th scope="row">Unpaid obligation</th><td>${escapeHtml(formatExact(harbor.unpaid))}</td></tr>
  <tr><th scope="row">Service expenditure</th><td>${escapeHtml(formatExact(harbor.serviceExpenditure))}</td></tr>
  </table><p>The unpaid obligation is the obligation minus disbursements. Those two amounts are not added together. Harbor City is synthetic and is not added to Sanford or Seminole County.</p>${factTable(snapshot.harbor.records.filter((record) => record.kind === 'budget' || record.kind === 'appropriation'))}`;
}

function expenditures(snapshot: PublicSnapshot, query: URLSearchParams): string {
  const fund = query.get('fund') ?? '';
  const text = (query.get('q') ?? '').toLowerCase();
  const rows = snapshot.harbor.book.asOf('9999-12-31', '9999-12-31').filter((row) => {
    const fundOk = fund === '' || row.entry.postings.some((posting) => posting.fundId === fund);
    const textOk = text === '' || row.entry.memo.toLowerCase().includes(text) || row.entry.id.includes(text);
    return fundOk && textOk;
  });
  const body = rows.length === 0
    ? '<p>No synthetic journal matches that filter.</p>'
    : `<table><caption>Synthetic journals</caption><thead><tr><th>Id</th><th>Effective</th><th>Recorded</th><th>Memo</th><th>Postings</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${escapeHtml(row.entry.id)}</td><td>${escapeHtml(row.entry.effectiveOn)}</td><td>${escapeHtml(row.entry.recordedAt)}</td><td>${escapeHtml(row.entry.memo)}</td><td>${row.entry.postings.map((posting) => `${escapeHtml(posting.side)} ${escapeHtml(formatExact(posting.amount))} ${escapeHtml(posting.accountId)} (${escapeHtml(posting.fundId)})`).join('<br>')}</td></tr>`).join('')}</tbody></table>`;
  return `<h1>Expenditures</h1><form method="get" action="/expenditures"><label>Fund <select name="fund"><option value="">any</option><option ${fund === 'general' ? 'selected' : ''}>general</option><option ${fund === 'water' ? 'selected' : ''}>water</option></select></label><label>Text <input name="q" value="${escapeHtml(text)}"></label><button type="submit">Filter</button></form>${body}<h2>Publisher facts</h2>${snapshot.facts.length ? factTable(snapshot.facts.filter((fact) => fact.kind === 'award' || fact.kind === 'disbursement').slice(0, 50)) : '<p>No publisher expenditure or award fact is loaded.</p>'}`;
}

function reconciliation(snapshot: PublicSnapshot): string {
  const rows = snapshot.harbor.comparisons.map((row) => `<tr><td>${escapeHtml(row.status)}</td><td>${escapeHtml(row.period)}</td><td>${escapeHtml(row.left.label)} (${escapeHtml(row.left.basis)})</td><td>${escapeHtml(row.right.label)} (${escapeHtml(row.right.basis)})</td><td>${escapeHtml(row.note)}</td></tr>`).join('');
  const anomalies = snapshot.harbor.anomalies.map((row) => `<li>${escapeHtml(row.kind)}: ${escapeHtml(row.explanation)} Determination: ${escapeHtml(row.determination)}.</li>`).join('');
  const reviews = snapshot.reviews.length === 0 ? '<p>No review notes are stored in this process.</p>' : `<ul>${snapshot.reviews.map((review) => `<li>${escapeHtml(review.anomalyId)}: ${escapeHtml(review.explanation)}</li>`).join('')}</ul>`;
  return `<h1>Reconciliation</h1><table class="compare"><caption>Synthetic comparisons</caption><thead><tr><th>Status</th><th>Period</th><th>Left</th><th>Right</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table><h2>Investigation leads</h2><ul>${anomalies}</ul><h2>Review notes</h2>${reviews}<form method="post" action="/api/reviews"><label>Anomaly <input name="anomalyId" value="duplicate-payment" required></label><label>Explanation <input name="explanation" required></label><button type="submit">Record a review note</button></form><p>A review note is not a finding of fraud or illegality.</p>`;
}

function verification(snapshot: PublicSnapshot, query: URLSearchParams): string {
  const harbor = snapshot.harbor;
  const index = Number(query.get('index') ?? '0');
  const size = harbor.log.leaves.length;
  const leaf = harbor.log.leaves[index];
  const inclusion = leaf && Number.isInteger(index) && index >= 0 && index < size
    ? checkInclusion(leaf, index, inclusionProof(harbor.log.leaves, index), harbor.final.checkpoint.root, size)
    : false;
  const history = verifyHistory(harbor.log.leaves, harbor.early.checkpoint, harbor.early.witness);
  const closed = harbor.book.asOf('2026-09-30', '2026-10-05').flatMap((row) => row.entry.postings);
  const cash = balanceOf(closed, 'cash-general', 'debit');
  return `<h1>Verification</h1>
  <p>Checkpoint signature property: the final root is bound by an ed25519 signature in domain vfl-ledger-root-v1. That signature does not prove the ledger is complete.</p>
  <p>Witness property for the size-${harbor.early.checkpoint.size} checkpoint: ${escapeHtml(history.reason)}.</p>
  <p>Inclusion property for leaf ${escapeHtml(String(index))} of ${size}: ${inclusion ? 'the leaf is in this root' : 'the leaf index is not in this root'}.</p>
  <form method="get" action="/verification"><label>Synthetic leaf index <input name="index" value="${escapeHtml(String(index))}"></label><button type="submit">Check synthetic leaf</button></form>
  <p>Post-close general-fund cash, from the journal postings: ${cash ? escapeHtml(formatExact(cash)) : 'unavailable'}.</p>
  <p><a href="/api/evidence">Download the synthetic evidence bundle</a></p>`;
}

function sources(snapshot: PublicSnapshot): string {
  const rows = snapshot.observations.length === 0
    ? '<p>No observation file is loaded. A successful empty directory is not a complete import of any government.</p>'
    : `<table><caption>Loaded observations</caption><thead><tr><th>Dataset</th><th>Status</th><th>Fetched</th><th>Coverage</th><th>Hash</th></tr></thead><tbody>${snapshot.observations.map((row) => `<tr><td><a href="/sources/${escapeHtml(row.id)}">${escapeHtml(row.datasetId)}</a></td><td>${escapeHtml(row.status)}</td><td>${row.pagination.fetchedCount}</td><td>${escapeHtml(row.coverageGap)}</td><td>${escapeHtml(row.contentSha256.slice(0, 16))}</td></tr>`).join('')}</tbody></table>`;
  return `<h1>Evidence</h1><p class="lede">Each stored figure points at a source observation. Coverage notes say what was fetched and what was left out. A gap is shown. It is not filled with an estimate.</p>${rows}
  <h2>Limits found from the public pages</h2>
  <ul>
  <li>US Treasury Fiscal Data and USAspending have programmatic interfaces. A fetched page is not the whole dataset.</li>
  <li>Florida CFO transparency and the EDR local-government page returned HTML. No unauthenticated bulk API was identified. Use the file-import adapter for a file you are allowed to hold.</li>
  <li>Census 2024 government-finance workbooks are public xlsx files. Numeric cells are preserved as spreadsheet literals, not exact cents.</li>
  <li>Open Contracting Data Standard 1.1 is the pinned procurement vocabulary. A full release mapping is not claimed.</li>
  </ul>
  ${snapshot.rejectedFiles.length ? `<p>Rejected files: ${snapshot.rejectedFiles.map((name) => escapeHtml(name)).join(', ')}</p>` : ''}`;
}

export type ResearchDisposition = {
  file: string;
  hypothesisId: string;
  disposition: string;
  activated: boolean;
  note: string;
};

export function researchDispositions(): ResearchDisposition[] {
  const names = ['H-ZETA-ENTROPY.json', 'H-COMPRESS-1.json', 'H-PQ-CHECKPOINT.json'];
  return names.flatMap((name) => {
    const path = join('evidence', 'research', name);
    if (!existsSync(path)) return [];
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { hypothesisId?: string; disposition?: string; activated?: boolean; note?: string };
    return [{
      file: name,
      hypothesisId: parsed.hypothesisId ?? name,
      disposition: parsed.disposition ?? '',
      activated: parsed.activated === true,
      note: parsed.note ?? '',
    }];
  });
}

function lab(): string {
  return `<h1>Mathematics and cryptography</h1>
  <p class="lede">This is the research room. It is not the public money explorer. The experiments below record what was tried, what failed, and what was not turned on.</p>
  <p>The Lean model is an abstract integer model. A passing proof build does not prove the TypeScript or SQL implementation. refinesImplementation is false. Riemann research is not a demonstrated improvement to encryption.</p>
  <p>Zeta ordinates are not used as signature entropy. The hybrid ML-DSA checkpoint profile is experimental and is not the ordinary verification path.</p>
  <p>Gzip was compared as a standard compressor. No Riemann audio codec is applied to financial records. Compression is not encryption.</p>
  ${researchTable()}
  <p><a href="/api/lab">Download the same dispositions as JSON.</a></p>`;
}

function researchTable(): string {
  const rows = researchDispositions().map((row) => `<tr><td>${escapeHtml(row.hypothesisId)}</td><td>${escapeHtml(row.disposition)}</td><td>${row.activated ? 'activated' : 'not activated'}</td><td>${escapeHtml(row.note)}</td></tr>`);
  if (rows.length === 0) return '<p>No research evidence files are present in this process.</p>';
  return `<h2>Recorded dispositions</h2><table><caption>Research evidence read from this repository</caption><thead><tr><th>Hypothesis</th><th>Disposition</th><th>Activation</th><th>What the measurement means</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function adversary(query: URLSearchParams): string {
  const kind = query.get('kind');
  const result = kind ? demonstrate(kind) : null;
  const links = ['unbalanced', 'replay', 'unauthorized', 'same-person-approval', 'bad-signature', 'omitted', 'truncation', 'conflict']
    .map((name) => `<a href="/adversary?kind=${name}">${name}</a>`).join(' ');
  const body = result ? `<p>Result for ${escapeHtml(kind ?? '')}: ${result.rejected ? 'rejected' : 'not rejected'}. ${escapeHtml(result.reason)}</p>` : '<p>Choose a demonstration. It uses ephemeral keys and does not post to the Harbor ledger.</p>';
  return `<h1>Attack demonstrations</h1><p class="lede">These checks use ephemeral keys. They do not change stored government records, and a rejection here is not a formal proof.</p><p>${links}</p>${body}`;
}

function system(snapshot: PublicSnapshot): string {
  const databaseConfigured = Boolean(process.env.VFL_DATABASE_URL);
  const reader = snapshot.explorer ? 'opened as the read-only role' : databaseConfigured ? 'present, and not opened by this process' : 'absent';
  return `<h1>This public process</h1><p class="lede">The page you are reading is the public reader. It does not hold a signing key or a writer credential. Operator tools are a different process and are not part of this public navigation.</p><table><caption>This process</caption>
  <tr><th scope="row">Bind</th><td>127.0.0.1 only</td></tr>
  <tr><th scope="row">Signing key loaded</th><td>false</td></tr>
  <tr><th scope="row">Database</th><td>${reader}</td></tr>
  <tr><th scope="row">Writer credential</th><td>absent</td></tr>
  <tr><th scope="row">Chain</th><td>optional and not required to read or verify a stored checkpoint</td></tr>
  <tr><th scope="row">Role</th><td>public read and local review notes</td></tr>
  </table><p><a href="/api/health">Health JSON</a></p>`;
}

function records(snapshot: PublicSnapshot, kinds: string[], title: string): string {
  const native = snapshot.harbor.records.filter((record) => kinds.includes(record.kind));
  const observer = snapshot.facts.filter((fact) => kinds.includes(fact.kind));
  return `<h1>${escapeHtml(title)}</h1><h2>Synthetic</h2>${factTable(native)}<h2>Publisher-reported</h2>${observer.length ? factTable(observer) : '<p>No publisher record of this kind is loaded.</p>'}`;
}

function factTable(facts: { id: string; label: string; mode: string; authority: string; figure: { kind: string; minor?: string; currency?: string; literal?: string; unit?: string } | null }[]): string {
  if (facts.length === 0) return '<p>None.</p>';
  const rows = facts.map((fact) => `<tr><td>${escapeHtml(fact.id)}</td><td>${escapeHtml(fact.mode)}</td><td>${escapeHtml(fact.authority)}</td><td>${escapeHtml(fact.label)}</td><td>${escapeHtml(figureText(fact.figure))}</td></tr>`).join('');
  return `<table><caption>Records</caption><thead><tr><th>Id</th><th>Mode</th><th>Authority</th><th>Label</th><th>Figure</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function figureText(figure: { kind: string; minor?: string; currency?: string; scale?: number; literal?: string; unit?: string } | null): string {
  if (!figure) return 'no amount';
  if (figure.kind === 'exact' && figure.currency && typeof figure.scale === 'number' && figure.minor) {
    return formatExact({ kind: 'exact', currency: figure.currency, scale: figure.scale, minor: figure.minor });
  }
  if (figure.kind === 'reported') return `reported ${figure.literal ?? ''} ${figure.unit ?? ''}`.trim();
  return figure.kind;
}
