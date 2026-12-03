// Follow the Money workspace. Every figure is a stored fact or is labeled synthetic.
// Aggregate flows, explicit relationships, and unknown links are not presented as one thing.

import { formatExact, escapeHtml } from './format.ts';
import { inclusionProof } from './merkle.ts';
import { explorerFactBytes, currentFacts, pooledReceiptTouchesAward, type ExplorerFact, type ExplorerView } from './semantics.ts';
import type { PublicSnapshot } from './snapshot.ts';
import { utf8ToBytes } from '@noble/hashes/utils';
import { merkleHash, sha256Hex } from './merkle.ts';
import { checkInclusion } from './witness.ts';

const LABELS: Record<string, string> = {
  'us-federal': 'United States federal government',
  'us-fl-seminole-county': 'Seminole County, Florida',
  'us-fl-sanford': 'City of Sanford, Florida',
};

export function exploreOverview(view: ExplorerView): string {
  const current = currentFacts(view.facts);
  const federal = current.filter((fact) => fact.jurisdictionId === 'us-federal' && fact.category === 'Total -- Receipts' && fact.series === 'fytd:net-receipt:t4' && fact.categoryRole === 'total');
  const latest = latestOf(federal);
  return `<h2>Persistent public records</h2>
  <p class="note">These figures were loaded from PostgreSQL by the read-only role. They are not added to the synthetic Harbor City ledger. A signature on a checkpoint binds the stored bytes. It does not make a publisher figure true.</p>
  <p>${current.length} current facts, ${view.edges.length} relationships, ${view.journals.length} persisted journals, ${view.coverage.length} coverage notes.</p>
  ${latest ? `<p>Latest stored federal net receipts, published Total -- Receipts line: <strong>${escapeHtml(pretty(latest))}</strong> on ${escapeHtml(latest.period ?? '')}. <a href="/flows?jurisdiction=us-federal&amp;fy=${escapeHtml(latest.fiscalYear ?? '')}&amp;series=fytd:net-receipt:t4">Open the federal breakdown</a></p>` : '<p>No federal receipt total is stored yet.</p>'}
  ${coverageBars(view)}`;
}

export function exploreWorkspace(snapshot: PublicSnapshot, query: URLSearchParams): string {
  const view = snapshot.explorer;
  if (!view) return '';
  const current = currentFacts(view.facts);
  const jurisdiction = query.get('jurisdiction') || 'us-federal';
  const years = distinct(current.filter((fact) => fact.jurisdictionId === jurisdiction).map((fact) => fact.fiscalYear).filter((year): year is string => Boolean(year)));
  const fy = query.get('fy') || years[years.length - 1] || '';
  const seriesChoices = distinct(current.filter((fact) => fact.jurisdictionId === jurisdiction).map((fact) => fact.series));
  const series = query.get('series') || defaultSeries(jurisdiction, seriesChoices);
  const role = query.has('role') ? (query.get('role') ?? '') : (jurisdiction.startsWith('us-fl') ? 'parent' : '');
  const viewName = query.get('view') || 'breakdown';
  const scoped = current.filter((fact) => fact.jurisdictionId === jurisdiction && (!fy || fact.fiscalYear === fy) && fact.series === series && (!role || fact.categoryRole === role));
  const period = query.get('period') || latestPeriod(scoped);
  const rows = period ? scoped.filter((fact) => fact.period === period) : scoped;
  const controls = `<form method="get" action="/flows">
    <label>Jurisdiction <select name="jurisdiction">${options(distinct(current.map((fact) => fact.jurisdictionId)), jurisdiction, LABELS)}</select></label>
    <label>Fiscal year <select name="fy">${options(years, fy)}</select></label>
    <label>Series <select name="series">${options(seriesChoices, series)}</select></label>
    <label>Role <select name="role"><option value="">any stored role</option>${options(['leaf', 'parent', 'total', 'header'], role)}</select></label>
    <label>Statement date <input name="period" value="${escapeHtml(period)}"></label>
    <input type="hidden" name="view" value="${escapeHtml(viewName)}">
    <button type="submit">Apply</button>
    <a href="/flows?jurisdiction=${encodeURIComponent(jurisdiction)}&amp;fy=${encodeURIComponent(fy)}&amp;series=${encodeURIComponent(series)}&amp;view=relationships">Relationships</a>
    <a href="/flows?jurisdiction=${encodeURIComponent(jurisdiction)}&amp;fy=${encodeURIComponent(fy)}&amp;series=${encodeURIComponent(series)}&amp;compare=years&amp;category=${encodeURIComponent(query.get('category') || 'Total -- Individual Income Taxes')}">Compare years</a>
  </form>`;
  const legend = `<p class="note">Aggregate flow: a published total with no path to a payee. Explicit: the source names both records. Inferred: not used for these imports. Unknown: the connection was not published. Federal receipt lines are not edges to awards or vendors. Monthly and fiscal-year-to-date series are not added. Parent and child categories are not added.</p>`;
  if (viewName === 'relationships' || query.get('compare') === 'graph') return `${controls}${legend}${relationshipView(view, current, jurisdiction)}`;
  if (query.get('compare') === 'years') return `${controls}${legend}${yearCompare(current, jurisdiction, series, role, query.get('category') || '')}`;
  const summary = jurisdiction === 'us-federal' && series === 'fytd:net-receipt:t4' ? receiptSummary(rows) : '';
  const departments = series === 'fytd:net-outlay:t5' ? departmentList(rows) : '';
  return `<h1>Follow the Money</h1>${controls}${legend}${summary}${departments}
  <h2>${escapeHtml(LABELS[jurisdiction] ?? jurisdiction)}</h2>
  <p>${rows.length} stored rows for this jurisdiction, year, series, role, and statement date. ${period ? `Statement date ${escapeHtml(period)}.` : ''} Showing ${Math.min(rows.length, 40)}.</p>
  ${factTable(rows.slice(0, 40))}
  ${coverageBars(view)}
  ${relationshipView(view, current, jurisdiction)}`;
}

export function exploreAward(view: ExplorerView, id: string): string {
  const current = currentFacts(view.facts);
  const related = current.filter((fact) => fact.category === id || fact.parentId === id || fact.lineCode === id || fact.sourceLocation.includes(id));
  if (related.length === 0) return `<h1>Award</h1><p>No stored record matches ${escapeHtml(id)}.</p>`;
  const transactions = related.filter((fact) => fact.series.startsWith('transaction:'));
  const payments = related.filter((fact) => fact.eventType === 'payment' || fact.recordKind === 'disbursement');
  return `<h1>Award ${escapeHtml(id)}</h1>
  <p class="note">Obligations, deobligations, and outlays are different series. They are not added together. ${payments.length === 0 ? 'No vendor payment record is stored for this award. None was invented.' : ''}</p>
  ${factTable(related.slice(0, 40))}
  <h2>Transactions</h2>
  ${transactions.length ? factTable(transactions) : '<p>No transaction row was stored for this identifier.</p>'}
  <p><a href="/flows?jurisdiction=us-federal&amp;series=award:obligation&amp;fy=2025">Back to awards</a></p>`;
}

export function exploreFact(view: ExplorerView, id: string): string {
  const fact = view.facts.find((row) => row.id === id);
  if (!fact) return `<h1>Fact</h1><p>No stored fact uses that id.</p>`;
  const canonical = explorerFactBytes(fact);
  const rows = Object.entries({
    jurisdiction: fact.jurisdictionId,
    entity: fact.entityId,
    period: fact.period ?? 'not supplied',
    fiscalYear: fact.fiscalYear ?? 'not supplied',
    basis: fact.basis,
    unit: fact.unit,
    category: fact.category,
    role: fact.categoryRole,
    series: fact.series,
    event: fact.eventType,
    literal: fact.literal ?? 'none',
    flow: fact.flowClass,
    source: fact.sourceLocation,
    observation: fact.observationId,
    revisionOf: fact.revisionOf ?? 'none',
    verification: fact.verificationStatus,
    canonicalSha256: sha256Hex(utf8ToBytes(canonical)),
  }).map(([key, value]) => `<tr><th scope="row">${escapeHtml(key)}</th><td>${escapeHtml(value)}</td></tr>`).join('');
  return `<h1>Source evidence</h1><table><caption>Stored fact ${escapeHtml(fact.id)}</caption>${rows}</table>
  <h2>Interpretation</h2><p>${escapeHtml(fact.unitNote)}</p>
  <h2>Canonical text</h2><pre>${escapeHtml(canonical)}</pre>`;
}

export function exploreComparisons(view: ExplorerView): string {
  const rows = view.comparisons.map((row) => `<tr><td>${escapeHtml(row.status)}</td><td>${escapeHtml(row.period)}</td><td>${escapeHtml(row.leftLabel)}</td><td>${escapeHtml(row.rightLabel)}</td><td>${escapeHtml(row.note)}</td></tr>`).join('');
  return `<h2>Stored reconciliations</h2><p>A discrepancy is a difference between stored figures. It is not a finding of fraud or corruption.</p>
  <table><caption>Comparisons read from PostgreSQL</caption><thead><tr><th>Status</th><th>Period</th><th>Left</th><th>Right</th><th>Note</th></tr></thead><tbody>${rows || '<tr><td colspan="5">None stored.</td></tr>'}</tbody></table>`;
}

export function persistedJournals(view: ExplorerView | undefined): string {
  if (!view) return '';
  if (view.journals.length === 0) return '<h2>Persisted journals</h2><p>No journal has been committed to PostgreSQL yet. Harbor City above is still the in-memory synthetic ledger.</p>';
  const rows = view.journals.map((journal) => `<tr><td>${escapeHtml(journal.id)}</td><td>${escapeHtml(journal.effectiveOn)}</td><td>${escapeHtml(journal.memo)}</td><td>${journal.verified ? 'signature verified' : 'signature did not verify'}</td><td>synthetic operator journal, no funds transmitted</td></tr>`).join('');
  const leads = view.reviews.filter((review) => review.anomalyId === 'duplicate-payment');
  const leadRows = leads.map((review) => `<li>${escapeHtml(review.explanation)} Determination: investigation-lead. This is not a finding of fraud or corruption.</li>`).join('');
  return `<h2>Persisted journals</h2><p>These rows were read from PostgreSQL. This server did not sign them.</p><table><caption>Operator ledger journals</caption><thead><tr><th>Id</th><th>Effective</th><th>Memo</th><th>Verification</th><th>Label</th></tr></thead><tbody>${rows}</tbody></table>${leads.length ? `<h2>Duplicate-payment investigation leads</h2><ul>${leadRows}</ul>` : ''}`;
}

export function exploreVerification(view: ExplorerView, query: URLSearchParams): string {
  const facts = [...view.facts].sort((left, right) => (left.id < right.id ? -1 : 1));
  const canonicals = facts.map((fact) => explorerFactBytes(fact));
  const leaves = canonicals.map((text) => utf8ToBytes(text));
  const root = Buffer.from(merkleHash(leaves)).toString('hex');
  const index = Number(query.get('factIndex') ?? '0');
  const leaf = leaves[index];
  const included = leaf && index >= 0 && index < leaves.length
    ? checkInclusion(leaf, index, inclusionProof(leaves, index), root, leaves.length)
    : false;
  const anchor = view.anchors.find((row) => row.status === 'confirmed');
  return `<h2>Observer checkpoint</h2>
  <p>Root ${escapeHtml(root)}. Stored checkpoint ${escapeHtml(view.checkpoint?.root ?? 'none')}. ${view.checkpoint && view.checkpoint.root === root ? 'The stored root matches this process recomputation.' : 'The stored root is absent or does not match this recomputation.'}</p>
  <p>Leaf ${Number.isInteger(index) ? index : 'none'} is ${included ? 'in this root' : 'not in this root'}.</p>
  <form method="get" action="/verification"><label>Leaf index <input name="factIndex" value="${escapeHtml(query.get('factIndex') ?? '0')}"></label><button type="submit">Check inclusion</button></form>
  <p><a href="/api/evidence?profile=observer">Export observer evidence</a>. The Python verifier checks that file without opening the database.</p>
  <h2>Chain anchor</h2>
  ${anchor ? `<p>Confirmed local anchor ${escapeHtml(anchor.txHash)} on chain ${escapeHtml(anchor.chainId)}. The transaction input is the domain-separated root. A chain record is not a statement that the figures are true. The chain is optional: these pages still render when it is down.</p><pre>${escapeHtml(anchor.txInput)}</pre>` : '<p>No confirmed anchor is stored. Reading and verification of the checkpoint do not require one.</p>'}
  ${view.anchors.filter((row) => row.status !== 'confirmed').map((row) => `<p>${escapeHtml(row.status)} ${escapeHtml(row.txHash)}</p>`).join('')}`;
}

function receiptSummary(rows: ExplorerFact[]): string {
  const names = ['Total -- Individual Income Taxes', 'Corporation Income Taxes', 'Total -- Social Insurance and Retirement Receipts', 'Total -- Excise Taxes', 'Estate and Gift Taxes', 'Customs Duties', 'Total -- Miscellaneous Receipts'];
  const picked = names.map((name) => rows.find((fact) => fact.category === name)).filter((fact): fact is ExplorerFact => Boolean(fact));
  const total = rows.find((fact) => fact.category === 'Total -- Receipts' && fact.categoryRole === 'total');
  return `<h2>Federal receipt categories</h2><p>These are published lines for one statement date and one series. The total below is the published Total -- Receipts line, not a sum of the category rows.</p>${factTable(picked)}${total ? `<p>Published statement total: ${escapeHtml(pretty(total))}.</p>` : ''}`;
}

function departmentList(rows: ExplorerFact[]): string {
  const departments = rows.filter((fact) => {
    const named = fact.category.startsWith('Total--') || fact.category.startsWith('Total --');
    if (!named || fact.categoryRole === 'total') return false;
    return fact.sequenceLevel === null || fact.sequenceLevel === '1' || fact.sequenceLevel === '2';
  });
  const total = rows.find((fact) => fact.category === 'Total Outlays');
  return `<h2>Department and agency outlay totals</h2><p>Each line is a published total. These lines are not added to Total Outlays on this page.</p>${factTable(departments.slice(0, 40))}${total ? `<p>Published Total Outlays: ${escapeHtml(pretty(total))}.</p>` : ''}`;
}

function yearCompare(facts: ExplorerFact[], jurisdiction: string, series: string, role: string, category: string): string {
  const rows = facts.filter((fact) => fact.jurisdictionId === jurisdiction && fact.series === series && fact.category === category && (!role || fact.categoryRole === role));
  const byYear = new Map<string, ExplorerFact>();
  for (const fact of rows) {
    const year = fact.fiscalYear ?? '';
    const current = byYear.get(year);
    if (!current || (fact.period ?? '') > (current.period ?? '')) byYear.set(year, fact);
  }
  const ordered = [...byYear.values()].sort((left, right) => (left.fiscalYear ?? '').localeCompare(right.fiscalYear ?? ''));
  return `<h2>Historical comparison</h2><p>One stored figure per fiscal year, using the latest statement date in that year. Fiscal-year-to-date figures from different months are not added.</p>${factTable(ordered)}`;
}

function relationshipView(view: ExplorerView, facts: ExplorerFact[], jurisdiction: string): string {
  const crossed = pooledReceiptTouchesAward(view.edges, facts);
  const edges = view.edges.filter((edge) => facts.some((fact) => fact.id === edge.fromFact && fact.jurisdictionId === jurisdiction) || facts.some((fact) => fact.id === edge.toFact && fact.jurisdictionId === jurisdiction)).slice(0, 30);
  const rows = edges.map((edge) => `<tr><td>${escapeHtml(edge.class)}</td><td>${escapeHtml(edge.flow)}</td><td><a href="/facts/${escapeHtml(edge.fromFact)}">${escapeHtml(edge.fromFact)}</a></td><td><a href="/facts/${escapeHtml(edge.toFact)}">${escapeHtml(edge.toFact)}</a></td><td>${escapeHtml(edge.note)}</td></tr>`).join('');
  return `<h2>Relationships</h2><p>Documented edges from aggregate federal receipt lines to awards: ${crossed.length}.</p>
  <table><caption>Stored relationships</caption><thead><tr><th>Class</th><th>Flow</th><th>From</th><th>To</th><th>Note</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No relationship is stored for this selection. Unknown is not drawn as a payment path.</td></tr>'}</tbody></table>`;
}

function coverageBars(view: ExplorerView): string {
  const items = view.coverage.map((note) => {
    const known = note.totalCount !== null && note.totalCount > 0;
    const width = known ? Math.max(4, Math.min(100, Math.round((note.fetchedCount / note.totalCount!) * 100))) : 8;
    const coverage = known ? `${width} percent of the reported total` : 'reported total unknown';
    return `<li><span class="bar" style="display:inline-block;height:12px;width:${width}px;background:${known ? '#0f4c5c' : '#9a3412'}"></span> ${escapeHtml(note.datasetId)}: ${coverage}. Fetched ${note.fetchedCount}${note.totalCount === null ? '' : ` of ${note.totalCount}`}, omitted from storage ${note.omittedCount}. ${escapeHtml(note.note)}</li>`;
  }).join('');
  return `<h2>Reporting coverage</h2><ul>${items || '<li>No coverage note is stored.</li>'}</ul>`;
}

function factTable(facts: ExplorerFact[]): string {
  if (facts.length === 0) return '<p>No stored fact matches this selection.</p>';
  const rows = facts.map((fact) => `<tr><td><a href="/facts/${escapeHtml(fact.id)}">${escapeHtml(fact.category)}</a></td><td>${escapeHtml(fact.categoryRole)}</td><td>${escapeHtml(fact.series)}</td><td>${escapeHtml(pretty(fact))}</td><td>${escapeHtml(fact.period ?? '')}</td><td>${escapeHtml(fact.flowClass)}</td><td>${fact.recordKind === 'award' || fact.series.startsWith('award:') ? `<a href="/awards/${encodeURIComponent(fact.recordKind === 'award' ? fact.category : (fact.lineCode || fact.category))}">Award</a>` : ''}</td></tr>`).join('');
  return `<table><caption>Stored facts</caption><thead><tr><th>Category</th><th>Role</th><th>Series</th><th>Amount</th><th>Period</th><th>Flow</th><th>Drill-down</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function pretty(fact: ExplorerFact): string {
  if (fact.figure?.kind === 'exact') {
    const [number, currency] = formatExact(fact.figure).split(' ');
    const negative = number!.startsWith('-');
    const body = negative ? number!.slice(1) : number!;
    const [whole, fraction] = body.split('.');
    const grouped = whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return `${negative ? '-' : ''}${grouped}${fraction ? `.${fraction}` : ''} ${currency ?? ''}`.trim();
  }
  if (fact.figure?.kind === 'reported' || fact.figure?.kind === 'estimated') return `${fact.figure.kind} ${fact.figure.literal}`;
  if (fact.unit === 'per-capita') return `${fact.literal} per capita`;
  if (fact.unit === 'account-code') return `account code ${fact.literal}`;
  if (fact.figure?.kind === 'unavailable' || fact.unit === 'unavailable') return 'unavailable';
  return fact.literal ?? fact.unit;
}

function latestOf(facts: ExplorerFact[]): ExplorerFact | null {
  return facts.slice().sort((left, right) => (right.period ?? '').localeCompare(left.period ?? ''))[0] ?? null;
}

function latestPeriod(facts: ExplorerFact[]): string {
  return facts.map((fact) => fact.period ?? '').sort().at(-1) ?? '';
}

function defaultSeries(jurisdiction: string, choices: string[]): string {
  if (jurisdiction === 'us-federal' && choices.includes('fytd:net-receipt:t4')) return 'fytd:net-receipt:t4';
  if (jurisdiction.startsWith('us-fl') && choices.includes('row-total')) return 'row-total';
  return choices[0] ?? '';
}

function distinct(values: string[]): string[] {
  return [...new Set(values)].sort();
}

function options(values: string[], selected: string, labels?: Record<string, string>): string {
  return values.map((value) => `<option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(labels?.[value] ?? value)}</option>`).join('');
}
