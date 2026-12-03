import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { balanceOf } from './accounting.ts';
import { demonstrate } from './adversary.ts';
import { exploreBudgets, exploreChanges, exploreComparisons, exploreInvestigation, exploreMonitoring, exploreOverview, exploreVerification, exploreWorkspace, persistedJournals } from './explore-render.ts';
import { formatExact, escapeHtml } from './format.ts';
import { inclusionProof } from './merkle.ts';
import type { PublicSnapshot } from './snapshot.ts';
import { checkInclusion, verifyHistory } from './witness.ts';

const NAV = [
  ['/', 'Overview'],
  ['/jurisdictions', 'Jurisdictions'],
  ['/flows', 'Follow the Money'],
  ['/revenue', 'Revenue'],
  ['/budgets', 'Budgets'],
  ['/contracts', 'Contracts'],
  ['/expenditures', 'Expenditures'],
  ['/vendors', 'Vendors'],
  ['/reconciliation', 'Reconciliation'],
  ['/investigation', 'Investigation'],
  ['/monitoring', 'Monitoring'],
  ['/changes', 'Changes'],
  ['/verification', 'Verification'],
  ['/sources', 'Data Sources'],
  ['/lab', 'Mathematics and Cryptography Lab'],
  ['/adversary', 'Adversary Lab'],
  ['/system', 'System'],
] as const;

export function renderPage(pathname: string, snapshot: PublicSnapshot, query: URLSearchParams): string {
  const body = page(pathname, snapshot, query);
  const nav = NAV.map(([href, label]) => `<a href="${href}"${href === pathname ? ' aria-current="page"' : ''}>${escapeHtml(label)}</a>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Verifiable Fiscal Ledger</title>
<style>
  :root { color-scheme: light; --ink:#1c1915; --paper:#f6f3ec; --line:#d5cdc0; --accent:#0b3d4a; --card:#fff; }
  * { box-sizing: border-box; }
  body { margin:0; font:16px/1.5 Georgia, "Iowan Old Style", Palatino, serif; color:var(--ink); background:var(--paper); }
  .skip { position:absolute; left:-999px; top:0; background:#fff; padding:.6rem 1rem; z-index:4; }
  .skip:focus { left:1rem; top:1rem; }
  header, main { padding:1rem clamp(1rem, 3vw, 2.5rem); max-width:100%; }
  header { border-bottom:1px solid var(--line); background:#fff; position:sticky; top:0; z-index:2; }
  header p { margin:0 0 .55rem; font:600 1.05rem/1.2 system-ui, sans-serif; }
  nav { display:flex; flex-wrap:wrap; gap:.4rem; }
  nav a, button, input[type=submit] { color:var(--accent); text-decoration:none; border:1px solid var(--line); background:#fff; border-radius:999px; padding:.55rem .8rem; min-height:44px; display:inline-flex; align-items:center; font:600 .92rem/1.2 system-ui, sans-serif; }
  nav a[aria-current=page] { background:var(--accent); color:#fff; }
  main { max-width:76rem; min-width:0; overflow-x:auto; }
  table.compare { width:100%; table-layout:fixed; }
  table.compare th:nth-child(1), table.compare td:nth-child(1) { width:9rem; }
  table.compare th:nth-child(2), table.compare td:nth-child(2) { width:7rem; }
  table.compare th:nth-child(5), table.compare td:nth-child(5) { width:32%; }
  h1, h2, h3 { font-weight:600; line-height:1.2; }
  h1 { font-size:1.8rem; margin-bottom:.4rem; }
  table { width:100%; border-collapse:collapse; background:var(--card); font: .95rem/1.4 system-ui, sans-serif; }
  th, td { border-bottom:1px solid var(--line); text-align:left; padding:.5rem; vertical-align:top; }
  caption { text-align:left; font-weight:600; padding:.4rem 0; }
  .note, .gap, .alert { background:var(--card); border:1px solid var(--line); padding:.8rem 1rem; margin:.6rem 0; }
  .gap { border-left:4px solid #9a3412; }
  .alert { border-left:4px solid var(--accent); }
  .pill { display:inline-block; border:1px solid var(--line); border-radius:999px; padding:.1rem .5rem; font:600 .8rem/1.4 system-ui, sans-serif; }
  .assurance { display:grid; grid-template-columns:repeat(auto-fit, minmax(12rem, 1fr)); gap:.6rem; margin:.8rem 0 1rem; }
  .assurance article { background:#fff; border:1px solid var(--line); padding:.7rem .8rem; }
  .assurance span, .assurance p { font: .82rem/1.35 system-ui, sans-serif; margin:0; }
  .assurance strong { display:block; margin:.2rem 0; font:600 1.15rem/1.2 system-ui, sans-serif; }
  .chart { width:100%; height:auto; background:#fff; border:1px solid var(--line); }
  pre { overflow:auto; background:#fff; border:1px solid var(--line); padding:.8rem; font: .85rem/1.4 ui-monospace, monospace; }
  form { display:flex; flex-wrap:wrap; gap:.5rem; margin:.8rem 0; align-items:end; max-width:100%; }
  form > * { min-width:0; max-width:100%; }
  input, select, textarea { font:inherit; padding:.5rem; min-height:44px; max-width:100%; min-width:0; border:1px solid var(--line); background:#fff; }
  p, li, td, th { overflow-wrap:break-word; }
  :focus-visible { outline:3px solid var(--accent); outline-offset:2px; }
  @media (max-width:900px) {
    header, main { padding:.8rem; }
    header { position:static; }
    nav { flex-wrap:nowrap; overflow-x:auto; padding-bottom:.15rem; }
    nav a { flex:0 0 auto; }
    form { display:grid; grid-template-columns:minmax(0, 1fr); }
    input, select, textarea, button { width:100%; }
    table { display:block; max-width:100%; overflow-x:auto; }
    h1 { font-size:1.45rem; }
  }
</style>
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header><p>Verifiable Fiscal Ledger</p><nav aria-label="Workspaces">${nav}</nav></header>
<main id="content">${body}</main>
</body>
</html>`;
}

function page(pathname: string, snapshot: PublicSnapshot, query: URLSearchParams): string {
  if (pathname === '/') return snapshot.explorer
    ? `<h1>Overview</h1>${exploreOverview(snapshot.explorer)}${overview(snapshot, false)}`
    : overview(snapshot, true);
  if (pathname === '/jurisdictions') return jurisdictions(snapshot);
  if (pathname === '/flows') return snapshot.explorer ? exploreWorkspace(snapshot, query) + flows(snapshot, false) : flows(snapshot, true);
  if (pathname === '/revenue') {
    const published = snapshot.explorer ? exploreWorkspace(snapshot, new URLSearchParams({ ...Object.fromEntries(query), jurisdiction: query.get('jurisdiction') || 'us-federal', series: query.get('series') || 'fytd:net-receipt:t4' }), { heading: false }) : '';
    return snapshot.explorer ? `<h1>Revenue</h1>${published}${revenue(snapshot).replace('<h1>Revenue</h1>', '<h2>Synthetic and file-mode revenue</h2>')}` : revenue(snapshot);
  }
  if (pathname === '/budgets') return snapshot.explorer
    ? `<h1>Budgets</h1>${exploreBudgets(snapshot.explorer)}<h2>Synthetic Harbor appropriation</h2>${harborBudgets(snapshot)}`
    : `<h1>Budgets</h1>${harborBudgets(snapshot)}<p class="gap">No PostgreSQL reader is connected. File mode does not invent an adopted budget.</p>`;
  if (pathname === '/contracts') {
    const synthetic = records(snapshot, ['contract', 'contract-amendment', 'invoice', 'award', 'procurement', 'bid'], 'Contracts and procurement');
    const published = snapshot.explorer ? exploreWorkspace(snapshot, new URLSearchParams({ jurisdiction: 'us-federal', fy: query.get('fy') || '2025', series: 'award:obligation', role: 'leaf' }), { heading: false }) : '';
    return snapshot.explorer ? `<h1>Contracts and procurement</h1>${published}${synthetic.replace('<h1>Contracts and procurement</h1>', '<h2>Synthetic and file-mode contracts</h2>')}` : synthetic;
  }
  if (pathname === '/expenditures') {
    const synthetic = expenditures(snapshot, query);
    if (!snapshot.explorer) return synthetic;
    const published = exploreWorkspace(snapshot, new URLSearchParams({ jurisdiction: query.get('jurisdiction') || 'us-federal', fy: query.get('fy') || '', series: 'fytd:net-outlay:t5', role: 'parent' }), { heading: false });
    return `<h1>Expenditures</h1>${published}${persistedJournals(snapshot.explorer)}${synthetic.replace('<h1>Expenditures</h1>', '<h2>Synthetic Harbor journals</h2>')}`;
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
    return `<h1>Verification</h1>${observer}${harbor}`;
  }
  if (pathname === '/sources') return sources(snapshot) + (snapshot.explorer ? `<h2>Stored coverage</h2>${snapshot.explorer.coverage.map((note) => `<p>${escapeHtml(note.datasetId)}: ${escapeHtml(note.note)}</p>`).join('')}` : '');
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
  return `${primary ? '<h1>Overview</h1>' : '<h2>Synthetic native ledger and local files</h2>'}
  <p class="note">${escapeHtml(harbor.disclaimer)} Observer records and this synthetic ledger are shown separately and are not added together.</p>
  ${primary ? '<h2>Synthetic native ledger</h2>' : ''}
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
  return `<h1>Data sources</h1>${rows}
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
  return `<h1>Mathematics and Cryptography Lab</h1>
  <p>The Lean model is an abstract integer model. A passing proof build does not prove the TypeScript or SQL implementation. refinesImplementation is false.</p>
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
  return `<h1>Adversary Lab</h1><p>${links}</p>${body}`;
}

function system(snapshot: PublicSnapshot): string {
  const databaseConfigured = Boolean(process.env.VFL_DATABASE_URL);
  const reader = snapshot.explorer ? 'opened as the read-only role' : databaseConfigured ? 'present, and not opened by this process' : 'absent';
  return `<h1>System</h1><table><caption>This process</caption>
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
