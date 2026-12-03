// Follow the Money workspace. Every figure is a stored fact or is labeled synthetic.
// Aggregate flows, explicit relationships, and unknown links are not presented as one thing.

import { assurances } from './admission.ts';
import { BUDGET_COMPARISON_GAP, readBudgetLine, type BudgetClass } from './budget-monitor.ts';
import { prefixExtends, rootOf } from './continuity.ts';
import { correctedPartition } from './investigate.ts';
import { formatExact, escapeHtml } from './format.ts';
import { buildAlerts, loadRules, outlayFindings, type Alert } from './monitoring.ts';
import { explorerFactBytes, currentFacts, pooledReceiptTouchesAward, type ExplorerFact, type ExplorerCheckpoint, type ExplorerView } from './semantics.ts';
import type { PublicSnapshot } from './snapshot.ts';
import { utf8ToBytes } from '@noble/hashes/utils';
import { inclusionProof, merkleHash, sha256Hex } from './merkle.ts';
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
  <p class="note">These figures were loaded from PostgreSQL by the read-only role. They are not added to the synthetic Harbor City ledger. A signature on a checkpoint binds the stored bytes. It does not make a publisher figure true. Observed, committed, checkpoint-covered, witnessed, anchored, and reconciled are different properties.</p>
  ${assuranceCards(view)}
  <p>${current.length} current facts, ${view.edges.length} relationships, ${view.journals.length} persisted journals, ${view.coverage.length} coverage notes.</p>
  ${latest ? `<p>Latest stored federal net receipts, published Total -- Receipts line: <strong>${escapeHtml(pretty(latest))}</strong> on ${escapeHtml(latest.period ?? '')}. <a href="/flows?jurisdiction=us-federal&amp;fy=${escapeHtml(latest.fiscalYear ?? '')}&amp;series=fytd:net-receipt:t4">Open the federal breakdown</a></p>` : '<p>No federal receipt total is stored yet.</p>'}
  ${coverageBars(view)}`;
}

export function exploreWorkspace(snapshot: PublicSnapshot, query: URLSearchParams, settings: { heading?: boolean } = {}): string {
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
  const category = query.get('category') ?? '';
  const displayed = category ? rows.filter((fact) => fact.category === category) : rows;
  const summary = jurisdiction === 'us-federal' && series === 'fytd:net-receipt:t4' ? receiptSummary(rows) : '';
  const departments = series === 'fytd:net-outlay:t5' ? departmentList(rows) : '';
  const adopted = current.filter((fact) => fact.jurisdictionId === jurisdiction && fact.basis === 'adopted-budget');
  const execution = adopted.length === 0
    ? '<p class="gap">Budget execution is not computed. No adopted-budget fact is stored for this jurisdiction, so actual rows are not compared with an appropriation.</p>'
    : `<h2>Adopted budget rows</h2><p class="gap">These rows are the adopted-budget basis only. No budget-to-actual edge is stored, so execution against EDR actuals is not computed. A budget change is not a disbursement.</p>${factTable(adopted.slice(0, 20))}`;
  return `${settings.heading === false ? '' : '<h1>Follow the Money</h1>'}${controls}${legend}${summary}${departments}${categoryChart(rows)}
  <h2>${escapeHtml(LABELS[jurisdiction] ?? jurisdiction)}</h2>
  <p>${displayed.length} stored rows for this selection. ${period ? `Statement date ${escapeHtml(period)}.` : ''} ${category ? `Category ${escapeHtml(category)}.` : ''} Showing ${Math.min(displayed.length, 40)}.</p>
  ${factTable(displayed.slice(0, 40))}
  ${execution}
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
  const labels = factAssurances(view, fact.id);
  const rows = Object.entries({
    assurances: labels.join(', ') || 'none',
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
  return `<h1>Source evidence</h1><p class="note">Assurance labels name separate checks. A reconciled comparison is not a signature, and a signature is not a reconciliation.</p><table><caption>Stored fact ${escapeHtml(fact.id)}</caption>${rows}</table>
  <h2>Interpretation</h2><p>${escapeHtml(fact.unitNote)}</p>
  <h2>Canonical text</h2><pre>${escapeHtml(canonical)}</pre>`;
}

export function exploreComparisons(view: ExplorerView): string {
  const rows = view.comparisons.map((row) => `<tr><td>${escapeHtml(row.status)}</td><td>${escapeHtml(row.period)}</td><td>${escapeHtml(row.leftLabel)}</td><td>${escapeHtml(row.rightLabel)}</td><td>${escapeHtml(row.note)}</td></tr>`).join('');
  return `<h2>Stored reconciliations</h2><p>A discrepancy is a difference between stored figures. It is not a finding of fraud or corruption.</p>
  <table class="compare"><caption>Comparisons read from PostgreSQL</caption><thead><tr><th>Status</th><th>Period</th><th>Left</th><th>Right</th><th>Note</th></tr></thead><tbody>${rows || '<tr><td colspan="5">None stored.</td></tr>'}</tbody></table>`;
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
  const orderedFacts = [...view.facts].sort((left, right) => (left.id < right.id ? -1 : 1));
  const canonicals = view.leafCanonicals && view.leafCanonicals.length > 0 ? view.leafCanonicals : orderedFacts.map((fact) => explorerFactBytes(fact));
  const leaves = canonicals.map((text) => utf8ToBytes(text));
  const root = Buffer.from(merkleHash(leaves)).toString('hex');
  const rawIndex = query.get('factIndex');
  const index = rawIndex === null || rawIndex === '' ? 0 : Number(rawIndex);
  const stored = view.checkpoints && view.checkpoints.length > 0 ? view.checkpoints : view.checkpoint ? [view.checkpoint] : [];
  const leafSentence = publicLeafSentence(leaves, stored, index, rawIndex);
  const retained = view.checkpoint;
  const prefix = retained ? canonicals.slice(0, retained.size) : [];
  const prefixRoot = prefix.length ? rootOf(prefix) : '';
  const prefixMatches = Boolean(retained) && prefixRoot === retained?.root;
  const extended = Boolean(retained) && canonicals.length >= (retained?.size ?? 0) && (retained?.size ?? 0) > 0
    ? prefixExtends(prefix, canonicals.slice(retained?.size ?? 0))
    : false;
  const anchor = view.anchors.find((row) => row.status === 'confirmed');
  const chain = (view.checkpoints ?? (retained ? [retained] : [])).map((row) => {
    const witnessed = (view.witnesses ?? []).some((witness) => witness.size === row.size && witness.root === row.root);
    const anchored = view.anchors.some((anchor) => anchor.root === row.root && anchor.status === 'confirmed');
    return `<li>Signed prefix of ${row.size} leaves. Root ${escapeHtml(row.root)}. ${witnessed ? 'Independently witnessed.' : 'No independent witness is stored for this prefix.'} ${anchored ? 'A confirmed anchor commits to this root.' : 'No confirmed anchor is stored for this root.'}</li>`;
  }).join('');
  const continuity = prefixMatches
    ? `The retained checkpoint covers ${retained?.size ?? 0} leaves and matches this prefix.`
    : 'The retained checkpoint does not match this prefix, or no leaf log is loaded.';
  return `<h2>Observer checkpoint</h2>
  <p>${continuity} ${extended ? 'The later leaves extend that prefix.' : 'Extension is not claimed.'}</p>
  <form method="get" action="/verification"><label>Public leaf index <input name="factIndex" value="${escapeHtml(query.get('factIndex') ?? '0')}"></label><button type="submit">Check public leaf</button></form>
  <p>${leafSentence}</p>
  <p class="note">This check uses a stored checkpoint root. A root hashed from the same leaves in this request is not treated as a signature.</p>
  <ul>${chain || '<li>No signed checkpoint is stored.</li>'}</ul>
  <p>Loaded log root ${escapeHtml(root)}.</p>
  <p><a href="/api/evidence?profile=observer">Export the retained observer bundle</a>. <a href="/api/continuity">Export the continuity summary</a>. The Python verifier checks a bundle without opening the database. Chain connectivity is not required.</p>
  <h2>Chain anchor</h2>
  <p class="note">An anchor proves commitment to specific bytes under the stated chain assumptions. It does not establish completeness or correctness of the government accounts. These pages render when the chain is down.</p>
  ${anchor ? `<p>Confirmed local anchor ${escapeHtml(anchor.txHash)} on chain ${escapeHtml(anchor.chainId)}. The transaction input is the domain-separated root.</p><pre>${escapeHtml(anchor.txInput)}</pre>` : '<p>No confirmed anchor is stored.</p>'}
  ${view.anchors.filter((row) => row.status !== 'confirmed').map((row) => `<p><span class="pill">${escapeHtml(row.status)}</span> ${escapeHtml(row.txHash)}</p>`).join('')}`;
}

export function exploreMonitoring(view: ExplorerView, query: URLSearchParams): string {
  const watch = query.get('watch') ?? '';
  const rules = loadRules();
  const alerts = buildAlerts(view).filter((alert) => !watch || alert.jurisdictionId === watch || alert.period === watch);
  const jurisdictions = distinct(view.facts.map((fact) => fact.jurisdictionId));
  const runs = view.syncRuns ?? [];
  return `<h1>Monitoring</h1>
  <p class="note">Alerts are computed from stored records and the rules in config/monitoring-rules.json. Each alert names its rule, its sources, and its evidence. An alert is not a finding of fraud or corruption. The watchlist is this page address. It is not an account.</p>
  <form method="get" action="/monitoring">
    <label>Local watch <select name="watch"><option value="">all stored jurisdictions</option>${options(jurisdictions, watch, LABELS)}</select></label>
    <button type="submit">Apply watch</button>
  </form>
  <p><a href="/api/monitoring">Export these alerts</a></p>
  <h2>Rules</h2>
  <ul>${rules.map((rule) => `<li><strong>${escapeHtml(rule.name)}</strong>. ${escapeHtml(rule.comparisonRule)}</li>`).join('')}</ul>
  <h2>Alerts</h2>
  ${alerts.length ? alertGroups(alerts) : '<p>No alert matches this watch.</p>'}
  <h2>Synchronization</h2>
  ${runs.length ? `<table><caption>Sync runs</caption><thead><tr><th>Source</th><th>Disposition</th><th>When</th><th>Note</th></tr></thead><tbody>${runs.slice(0, 20).map((run) => `<tr><td>${escapeHtml(run.sourceId)}</td><td><span class="pill">${escapeHtml(run.disposition)}</span></td><td>${escapeHtml(run.startedAt)}</td><td>${escapeHtml(run.note)}</td></tr>`).join('')}</tbody></table>` : '<p class="gap">No synchronization run is stored yet. The facts on this server are the last successful import. A missing run is not a withdrawal.</p>'}
  ${coverageBars(view)}`;
}

export function exploreChanges(view: ExplorerView): string {
  const events = view.changes ?? [];
  const revisions = currentFacts(view.facts).filter((fact) => fact.revisionOf);
  const kinds = distinct(events.map((event) => event.kind));
  const counts = kinds.map((kind) => `<tr><td>${escapeHtml(kind)}</td><td>${events.filter((event) => event.kind === kind).length}</td></tr>`).join('');
  const sample = kinds.flatMap((kind) => events.filter((event) => event.kind === kind).slice(-5).reverse());
  const rows = sample.map((event) => `<tr><td><span class="pill">${escapeHtml(event.kind)}</span></td><td>${escapeHtml(event.effectiveOn ?? 'not a publisher period')}</td><td>${escapeHtml(event.observedAt)}</td><td>${escapeHtml(event.oldLiteral ?? 'none')} → ${escapeHtml(event.newLiteral ?? 'none')}</td><td>${escapeHtml(event.differenceMinor ?? 'not an exact cent difference')}</td><td>${event.oldFactId ? `<a href="/facts/${escapeHtml(event.oldFactId)}">prior</a>` : ''} ${event.newFactId ? `<a href="/facts/${escapeHtml(event.newFactId)}">later</a>` : ''}</td><td>${escapeHtml(event.note)}</td></tr>`).join('');
  return `<h1>Financial changes</h1>
  <p class="note">The effective date is the publisher period. The observed time is when this ledger stored the later bytes. A revision or a withdrawal is not a newly executed transaction. A first stored budget line is a publication, not a second execution. Historical corrections stay attached to the earlier fact.</p>
  ${events.length ? `<table><caption>Events by kind</caption><thead><tr><th>Kind</th><th>Count</th></tr></thead><tbody>${counts}</tbody></table><table><caption>Latest events of each kind</caption><thead><tr><th>Kind</th><th>Effective</th><th>Observed</th><th>Literals</th><th>Difference, minor units</th><th>Records</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="gap">No change event is stored yet. ${revisions.length} current facts point at an earlier version.</p>`}
  <p><a href="/api/changes">Export the change log</a></p>`;
}

export function exploreInvestigation(view: ExplorerView): string {
  const findings = outlayFindings(view.facts).filter((finding) => finding.classification !== 'explained');
  const queue = view.comparisons.filter((row) => row.status === 'discrepancy');
  const findingRows = findings.slice(0, 30).map((finding) => {
    const match = finding.pairs.find((pair) => pair.matchesTotal);
    return `<tr><td>${escapeHtml(finding.period)}</td><td><span class="pill">${escapeHtml(finding.classification)}</span></td><td>${escapeHtml(groupedUsd(finding.totalLiteral, 'absent'))}</td><td>${match ? `line ${escapeHtml(match.onLine ?? '')} + line ${escapeHtml(match.offLine ?? '')}` : 'no reproducing pair'}</td><td>${escapeHtml(finding.note)}</td></tr>`;
  }).join('');
  const queueRows = queue.slice(0, 20).map((row) => `<tr><td>${escapeHtml(row.period)}</td><td>${escapeHtml(row.leftLabel)}</td><td>${escapeHtml(row.rightLabel)}</td><td>${escapeHtml(row.note)}</td></tr>`).join('');
  const readings = findings.map((finding) => ({ finding, reading: correctedPartition(finding) }));
  const uniqueNotes = [...new Set(readings.map((row) => row.reading.note))];
  const correctedRows = readings.map(({ finding, reading }) => `<tr><td>${escapeHtml(finding.period)}</td><td>${escapeHtml(reading.interpretation)}</td><td>${escapeHtml(groupedUsd(reading.independentSum))}</td><td>${escapeHtml(groupedUsd(reading.publishedTotal, 'absent'))}</td></tr>`).join('');
  const corrected = readings.length === 0
    ? '<p>No mapping finding is loaded.</p>'
    : `<table><caption>Corrected reading for each of the ${readings.length} stored mapping periods. The historical rows are unchanged.</caption><thead><tr><th>Period</th><th>Interpretation</th><th>Independent sum</th><th>Published total</th></tr></thead><tbody>${correctedRows}</tbody></table>${uniqueNotes.map((note) => `<p>${escapeHtml(note)}</p>`).join('')}`;
  return `<h1>Investigation</h1>
  <p class="note">Classifications are explained, ingestion defect, mapping defect, source inconsistency, or unresolved. Stored literals are not rewritten to force a match. None of these rows is labeled fraud or corruption.</p>
  <h2>Corrected mapping</h2>
  <p>The corrected reading uses the line pair whose independent exact sum reproduces the published total. Thousands separators are added for reading. The stored literals are unchanged. Historical discrepancy rows were not rewritten. These figures are exact USD.</p>
  ${corrected}
  <h2>Table 5 partition</h2>
  ${findings.length ? `<table><caption>Periods whose names do not identify a single pair</caption><thead><tr><th>Period</th><th>Class</th><th>Published total</th><th>Reproducing lines</th><th>Note</th></tr></thead><tbody>${findingRows}</tbody></table>` : '<p>Every stored Table 5 period has a single reproducing pair, or no Table 5 total is loaded.</p>'}
  <h2>Reconciliation queue</h2>
  ${queue.length ? `<table><caption>Stored discrepancy rows, kept as history</caption><thead><tr><th>Period</th><th>Left</th><th>Right</th><th>Note</th></tr></thead><tbody>${queueRows}</tbody></table>` : '<p>No stored discrepancy is in the queue.</p>'}
  <p><a href="/api/investigation">Export this queue</a></p>`;
}

function groupedUsd(value: string | null, empty = 'not established'): string {
  if (!value) return empty;
  const match = /^(-?)(\d+)(\.\d+)?$/.exec(value);
  if (!match) return value;
  const whole = match[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${match[1]}${whole}${match[3] ?? ''} USD`;
}

function publicLeafSentence(leaves: Uint8Array[], checkpoints: ExplorerCheckpoint[], index: number, rawIndex: string | null): string {
  const loaded = leaves.length;
  if (!Number.isInteger(index) || index < 0 || index >= loaded) {
    return `Leaf ${escapeHtml(rawIndex ?? String(index))} is not inside the loaded log of ${loaded} leaves.`;
  }
  const covering = checkpoints.filter((row) => index < row.size).sort((left, right) => left.size - right.size);
  const checkpoint = covering[0];
  if (!checkpoint) return `Leaf ${index} is in the loaded log of ${loaded} leaves. No signed checkpoint covers this index.`;
  const prefix = leaves.slice(0, checkpoint.size);
  const matches = checkInclusion(prefix[index]!, index, inclusionProof(prefix, index), checkpoint.root, checkpoint.size);
  return matches
    ? `Leaf ${index} is inside the signed prefix of ${checkpoint.size} leaves. The proof reaches the stored root ${escapeHtml(checkpoint.root)}.`
    : `Leaf ${index} does not match the stored prefix of ${checkpoint.size} leaves.`;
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
  const edges = view.edges.filter((edge) => facts.some((fact) => fact.id === edge.fromFact && fact.jurisdictionId === jurisdiction) || facts.some((fact) => fact.id === edge.toFact && fact.jurisdictionId === jurisdiction)).slice(0, 12);
  const rows = edges.map((edge) => `<tr><td>${escapeHtml(edge.class)}</td><td>${escapeHtml(edge.flow)}</td><td><a href="/facts/${escapeHtml(edge.fromFact)}">${escapeHtml(edge.fromFact)}</a></td><td><a href="/facts/${escapeHtml(edge.toFact)}">${escapeHtml(edge.toFact)}</a></td><td>${escapeHtml(edge.note)}</td></tr>`).join('');
  const graph = edges.length === 0
    ? '<p class="gap">No documented relationship is stored for this selection. The absence is shown as a gap. It is not drawn as a payment from receipts to a vendor.</p>'
    : `<svg class="chart" viewBox="0 0 640 ${Math.max(80, edges.length * 36)}" role="img"><title>Documented relationships. Aggregate, explicit, inferred, and unknown are labeled separately.</title>${edges.map((edge, index) => {
      const y = 24 + index * 36;
      return `<text x="8" y="${y}" font-size="12">${escapeHtml(edge.class)}</text><line x1="110" y1="${y - 4}" x2="250" y2="${y - 4}" stroke="#0f4c5c"/><text x="260" y="${y}" font-size="12">${escapeHtml(edge.flow)}</text>`;
    }).join('')}</svg>`;
  return `<h2>Relationships</h2><p>Documented edges from aggregate federal receipt lines to awards: ${crossed.length}.</p>${graph}
  <table><caption>Stored relationships</caption><thead><tr><th>Class</th><th>Flow</th><th>From</th><th>To</th><th>Note</th></tr></thead><tbody>${rows || '<tr><td colspan="5">No relationship is stored for this selection.</td></tr>'}</tbody></table>`;
}

function categoryChart(rows: ExplorerFact[]): string {
  const exact = rows.filter((fact) => fact.figure?.kind === 'exact' && fact.literal && fact.categoryRole !== 'header');
  if (exact.length < 2) return '';
  const ranked = exact.slice().sort((left, right) => magnitude(right) > magnitude(left) ? 1 : -1).slice(0, 8);
  const max = ranked.reduce((best, fact) => magnitude(fact) > best ? magnitude(fact) : best, 1n);
  const bars = ranked.map((fact, index) => {
    const width = Number((magnitude(fact) * 280n) / max);
    const y = 18 + index * 28;
    return `<a href="/facts/${escapeHtml(fact.id)}"><rect x="220" y="${y - 12}" width="${Math.max(width, 2)}" height="16" fill="#0f4c5c"></rect><text x="8" y="${y}" font-size="12">${escapeHtml(fact.category.slice(0, 32))}</text></a>`;
  }).join('');
  return `<h2>Largest stored lines</h2><p>Bar length is the absolute stored minor amount. These lines are not added together.</p><svg class="chart" viewBox="0 0 640 ${28 + ranked.length * 28}" role="img"><title>Largest stored lines in this selection. Select a bar to open the fact.</title>${bars}</svg>`;
}

function alertCard(alert: Alert): string {
  return `<article class="alert"><h3>${escapeHtml(alert.ruleId)} <span class="pill">${escapeHtml(alert.period ?? alert.jurisdictionId ?? 'ledger')}</span></h3><p>${escapeHtml(alert.explanation)}</p><p>Comparison rule: ${escapeHtml(alert.comparisonRule)}</p><p>Sources: ${alert.sources.map((source) => escapeHtml(source)).join('; ')}</p><p>Evidence: ${escapeHtml(alert.evidence)}</p></article>`;
}

function magnitude(fact: ExplorerFact): bigint {
  if (fact.figure?.kind !== 'exact') return 0n;
  const minor = fact.figure.minor.startsWith('-') ? fact.figure.minor.slice(1) : fact.figure.minor;
  return BigInt(minor || '0');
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

export function exploreBudgets(view: ExplorerView): string {
  const current = currentFacts(view.facts).filter((fact) => fact.sourceLocation.includes('.pdf#page='));
  const federalBudget = currentFacts(view.facts).some((fact) => fact.basis === 'source-reported-budget');
  if (current.length === 0) {
    return '<p class="gap">No adopted-budget record is stored for Sanford or Seminole County. The EDR workbook rows are reported actuals. No budget-to-actual comparison is drawn, and no vendor payment was invented from those totals.</p>';
  }
  const groups: [BudgetClass, string][] = [
    ['adopted', 'Adopted budget'],
    ['proposed', 'Proposed budget'],
    ['amended', 'Amended budget'],
    ['actual-revenue', 'Actual revenue printed in a budget document'],
    ['actual-expenditure', 'Actual expenditure printed in a budget document'],
    ['estimated-revenue', 'Estimated revenue'],
    ['transfer', 'Transfers'],
    ['fund-balance', 'Fund balances'],
    ['variance', 'Variances'],
    ['millage', 'Millage rates'],
    ['reprinted-column', 'Reprinted columns'],
    ['not-a-budget-line', 'Other printed tokens'],
  ];
  const sections = groups.map(([budgetClass, title]) => {
    const rows = current.filter((fact) => readBudgetLine(fact).budgetClass === budgetClass);
    if (rows.length === 0 && budgetClass !== 'transfer' && budgetClass !== 'fund-balance') return '';
    const body = rows.length === 0
      ? `<p class="gap">No stored line is a ${escapeHtml(budgetClass)}. None was invented from an aggregate.</p>`
      : factTable(rows);
    return `<h2>${escapeHtml(title)}</h2>${body}`;
  }).join('');
  return `<h2>Published budget documents</h2>
  ${federalBudget ? '<p class="note">Monthly Treasury Statement Table 2 is stored as source-reported-budget. Those columns are not an adopted city or county appropriation and they are not added to the rows below.</p>' : ''}
  <p class="gap">${escapeHtml(BUDGET_COMPARISON_GAP)} EDR rows stay source-reported actuals. A variance, increase, or decrease is not a disbursement. Parenthetical source totals stay in the printed credit-style form and are not exact USD amounts. Millage is not dollars. Figures printed in millions are not rewritten as cents. Other fund columns and value-of-a-mill abbreviations were left as a coverage gap. A tentative column is not an adopted budget.</p>
  ${sections}`;
}

function assuranceCards(view: ExplorerView): string {
  const leaves = view.leafCanonicals?.length ?? 0;
  const signed = Math.max(0, ...(view.checkpoints ?? []).map((row) => row.size), view.checkpoint?.size ?? 0);
  const witnessed = Math.max(0, ...(view.witnesses ?? []).map((row) => row.size));
  const anchored = view.anchors.some((anchor) => anchor.status === 'confirmed');
  const reconciled = view.comparisons.filter((row) => row.status === 'matched').length;
  const cards = [
    ['Observed', String(view.facts.length), 'Stored facts linked to a source observation.'],
    ['Committed', String(leaves), 'Append-only leaf commitments. A leaf is not by itself a signature.'],
    ['Checkpoint-covered', String(Math.min(signed, leaves)), 'Leaves inside a signed prefix. Later leaves stay unsigned until a batch is admitted.'],
    ['Witnessed', String(Math.min(witnessed, leaves)), 'Leaves inside a prefix an independent witness signed.'],
    ['Anchored', anchored ? 'optional anchor stored' : 'no confirmed anchor required', 'An anchor commits to bytes. It is not required to read the ledger.'],
    ['Reconciled', `${reconciled} comparisons`, 'Matched comparison rows. A comparison is not a leaf, a signature, or a fraud finding.'],
  ];
  return `<div class="assurance">${cards.map(([label, value, detail]) => `<article><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong><p>${escapeHtml(detail)}</p></article>`).join('')}</div>`;
}

function factAssurances(view: ExplorerView, factId: string): string[] {
  const index = view.leafFactIds?.indexOf(factId) ?? -1;
  const position = index >= 0 ? index + 1 : null;
  const signedThrough = Math.max(0, ...(view.checkpoints ?? []).map((row) => row.size), view.checkpoint?.size ?? 0);
  const witnessedThrough = Math.max(0, ...(view.witnesses ?? []).map((row) => row.size));
  const anchorSize = view.anchors.filter((anchor) => anchor.status === 'confirmed').reduce((size, anchor) => {
    const match = (view.checkpoints ?? []).find((row) => row.root === anchor.root);
    return Math.max(size, match?.size ?? 0);
  }, 0);
  return assurances({
    hasFact: true,
    hasLeaf: position !== null,
    position,
    signedThrough,
    witnessedThrough,
    anchorCoversPosition: position !== null && position <= anchorSize,
    reconciled: false,
  });
}

function alertGroups(alerts: Alert[]): string {
  const ids = distinct(alerts.map((alert) => alert.ruleId));
  return ids.map((ruleId) => {
    const list = alerts.filter((alert) => alert.ruleId === ruleId);
    const shown = list.slice(0, 3).map(alertCard).join('');
    const rest = list.length > 3 ? `<p>${list.length - 3} more ${escapeHtml(ruleId)} alerts are in the export.</p>` : '';
    return `<h3>${escapeHtml(ruleId)} (${list.length})</h3>${shown}${rest}`;
  }).join('');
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
  if (fact.figure?.kind === 'reported') return `reported ${fact.figure.literal} ${fact.figure.unit}`;
  if (fact.figure?.kind === 'estimated') return `estimated ${fact.figure.literal} ${fact.figure.unit}`;
  if (fact.unit === 'per-capita') return `${fact.literal} per capita`;
  if (fact.unit === 'account-code') return `account code ${fact.literal}`;
  if (fact.literal && (fact.figure?.kind === 'unavailable' || fact.unit === 'unavailable')) return `${fact.literal} (not stored as exact USD)`;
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
