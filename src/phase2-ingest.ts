// Phase II import. A fetched page is complete only when its row count matches total-count.
// USAspending requests stay inside the frozen qualification file.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { utf8ToBytes } from '@noble/hashes/utils';
import { floridaWorkbookFacts } from './edr-workbook.ts';
import { sha256Hex, merkleHash } from './merkle.ts';
import { addExact, type ExactAmount } from './money.ts';
import { mtsFacts, partitionReconciliation, readPageMeta, receiptCategoryReconciliation, assertPagesComplete, type PageMeta } from './mts.ts';
import { ocdsFromUsaAward } from './ocds.ts';
import { canonicalFactTexts, storeCheckpoint, storeObservation } from './operations-db.ts';
import { compareFigures } from './reconcile.ts';
import { signCommitment } from './sign.ts';
import {
  awardDetailFacts,
  federalAccountFacts,
  subawardCoverage,
  transactionFacts,
} from './spend.ts';
import { extractJsonNumberLiteral, extractQuoted, sliceJsonArray } from './ingest.ts';
import { makeFact, type ExplorerComparison, type ExplorerEdge, type ExplorerFact } from './semantics.ts';

export const FREEZE_SHA256 = '77eeb334e5b54946dd0c034f369e38b81d5eacaeecc283240a681c0153587da2';
const YEARS = [2025, 2026, 2027];

export type IngestReport = {
  observations: { datasetId: string; status: string; facts: number; observationId: string }[];
  checkpoint: string | null;
  table4PageOneSha256: string | null;
};

export async function ingestPhase2(pool: pg.Pool, options: { signer?: Uint8Array; now?: string; root?: string } = {}): Promise<IngestReport> {
  const now = options.now ?? new Date().toISOString();
  const root = options.root ?? process.cwd();
  const report: IngestReport = { observations: [], checkpoint: null, table4PageOneSha256: null };
  for (const [table, number] of [['mts_table_4', '4'], ['mts_table_5', '5'], ['mts_table_9', '9'], ['mts_table_1', '1']] as const) {
    const pages = await fetchMts(table);
    if (table === 'mts_table_4' && pages[0]) report.table4PageOneSha256 = sha256Hex(utf8ToBytes(pages[0].raw));
    const bytes = concatParts(pages.map((page) => utf8ToBytes(page.raw)));
    const observationId = sha256Hex(bytes);
    const parsed = mtsFacts(pages.map((page) => page.raw), observationId, number);
    const comparisons = number === '4' || number === '5' ? reconciliations(parsed.facts, observationId, number) : [];
    const stored = await storeObservation(pool, {
      datasetId: table,
      sourceUrl: `https://fiscaldata.treasury.gov/datasets/monthly-treasury-statement/ ${table}`,
      retrievedAt: now,
      parser: 'vfl-mts-2',
      mediaType: 'application/json',
      bytes,
      document: { pages: pages.length, totalCount: pages[0]?.meta.totalCount ?? 0, parsedRows: parsed.parsedRows, keptRows: parsed.keptRows },
      facts: dedupe(parsed.facts),
      edges: [],
      comparisons,
      coverage: [{
        id: 'pending',
        jurisdictionId: 'us-federal',
        datasetId: table,
        note: number === '5'
          ? 'All Table 5 pages in FY2025, FY2026, and the available FY2027 months were fetched. Program-detail lines below level 1 were counted and not stored. Department totals are the published Total lines and are not added to Total Outlays.'
          : 'All pages for the requested fiscal years were fetched. Monthly and fiscal-year-to-date amounts are different series. Parent and child lines are both stored and are not added together.',
        fetchedCount: parsed.parsedRows,
        totalCount: pages[0]?.meta.totalCount ?? null,
        omittedCount: parsed.omittedRows,
      }],
    });
    report.observations.push({ datasetId: table, status: stored.status, facts: parsed.facts.length, observationId: stored.observationId });
  }
  for (const file of FLORIDA) {
    const live = await fetchBytes(file.url);
    const fixturePath = join(root, 'test/fixtures/florida', file.fixture);
    const fixture = new Uint8Array(readFileSync(fixturePath));
    const bytes = live.status === 200 ? live.bytes : fixture;
    const same = sha256Hex(bytes) === sha256Hex(fixture);
    const observationId = sha256Hex(bytes);
    const parsed = floridaWorkbookFacts(bytes, file.fixture, observationId);
    const stored = await storeObservation(pool, {
      datasetId: file.fixture,
      sourceUrl: file.url,
      retrievedAt: now,
      parser: 'vfl-edr-2',
      mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes,
      document: { identityRule: parsed.identityRule, sheets: parsed.sheets, fixtureMatch: same, httpStatus: live.status },
      facts: dedupe(parsed.facts),
      edges: [],
      comparisons: [],
      coverage: [{
        id: 'pending',
        jurisdictionId: file.fixture.includes('sanford') ? 'us-fl-sanford' : 'us-fl-seminole-county',
        datasetId: file.fixture,
        note: `${same ? 'The downloaded workbook matches the frozen fixture bytes.' : `Download status ${live.status}. The parsed bytes ${live.status === 200 ? 'differ from' : 'fell back to'} the frozen fixture.`} ${parsed.identityRule}. Years 2022 through 2025 are imported when those sheets exist. Per capita and account codes are not money. Custodial funds stay in the published total.`,
        fetchedCount: parsed.facts.length,
        totalCount: parsed.facts.length,
        omittedCount: 0,
      }],
    });
    report.observations.push({ datasetId: file.fixture, status: stored.status, facts: parsed.facts.length, observationId: stored.observationId });
  }
  const freezePath = join(root, 'evidence/public-sources/usaspending-qualification-freeze.json');
  const freezeBytes = new Uint8Array(readFileSync(freezePath));
  if (sha256Hex(freezeBytes) !== FREEZE_SHA256) throw new Error('the USAspending qualification freeze changed before the fetch');
  const usa = await ingestUsa(pool, now, freezeBytes);
  report.observations.push(usa);
  report.observations.push(await revisionFixture(pool, now));
  report.observations.push(await localProbes(pool, now));
  if (options.signer) {
    const texts = await canonicalFactTexts(pool);
    const rootHex = Buffer.from(merkleHash(texts.map((text) => utf8ToBytes(text)))).toString('hex');
    const signature = signCommitment('vfl-ledger-root-v1', 'observer-us', 'vfl-ledger-root-v1', rootHex, options.signer);
    const status = await storeCheckpoint(pool, {
      id: `cp${rootHex.slice(0, 20)}`,
      ledgerId: 'observer-us',
      root: rootHex,
      size: texts.length,
      domain: signature.domain,
      sig: signature.sigHex,
      signerPub: signature.signerPubHex,
    });
    report.checkpoint = `${status}:${rootHex}`;
  }
  return report;
}

export function mtsTableUrl(table: string, page: number, size = 500): string {
  const filter = `record_fiscal_year:in:(${YEARS.join(',')})`;
  return `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/${table}?filter=${encodeURIComponent(filter)}&page[number]=${page}&page[size]=${size}`;
}

async function fetchMts(table: string): Promise<{ raw: string; meta: PageMeta }[]> {
  const pages: { raw: string; meta: PageMeta }[] = [];
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page += 1) {
    const url = mtsTableUrl(table, page);
    const response = await fetchBytes(url);
    if (response.status !== 200) throw new Error(`${table} page ${page} HTTP ${response.status}`);
    const raw = new TextDecoder().decode(response.bytes);
    const meta = readPageMeta(raw);
    if (page === 1) totalPages = meta.totalPages;
    pages.push({ raw, meta });
    if (page % 10 === 0) console.log(`${table} page ${page} of ${totalPages}`);
  }
  assertPagesComplete(pages.map((page) => page.meta), pages.reduce((sum, page) => sum + page.meta.count, 0));
  return pages;
}

async function ingestUsa(pool: pg.Pool, now: string, freezeBytes: Uint8Array): Promise<IngestReport['observations'][number]> {
  const searchBody = JSON.stringify({
    filters: {
      time_period: [{ start_date: '2024-10-01', end_date: '2025-09-30' }],
      award_type_codes: ['A', 'B', 'C', 'D'],
      agencies: [{ type: 'awarding', tier: 'toptier', name: 'Department of the Treasury' }],
    },
    fields: ['Award ID', 'Recipient Name', 'Award Amount', 'Awarding Agency', 'generated_internal_id'],
    limit: 25,
    page: 1,
  });
  const search = await fetchBytes('https://api.usaspending.gov/api/v2/search/spending_by_award/', { method: 'POST', body: searchBody });
  if (search.status !== 200) throw new Error(`USAspending award search HTTP ${search.status}`);
  const accountsBody = JSON.stringify({
    filters: {
      time_period: [{ start_date: '2024-10-01', end_date: '2025-09-30' }],
      award_type_codes: ['A', 'B', 'C', 'D'],
      agencies: [{ type: 'awarding', tier: 'toptier', name: 'Department of the Treasury' }],
    },
    limit: 10,
    page: 1,
  });
  const accounts = await fetchBytes('https://api.usaspending.gov/api/v2/search/spending_by_category/federal_account/', { method: 'POST', body: accountsBody });
  const searchText = new TextDecoder().decode(search.bytes);
  const ids = unique(extractQuoted(sliceJsonArray(searchText, 'results'), 'generated_internal_id')).slice(0, 25);
  const details: { id: string; bytes: Uint8Array }[] = [];
  const transactions: { id: string; bytes: Uint8Array }[] = [];
  const subawards: { id: string; bytes: Uint8Array }[] = [];
  for (const id of ids) {
    const detail = await fetchBytes(`https://api.usaspending.gov/api/v2/awards/${encodeURIComponent(id)}/`);
    details.push({ id, bytes: detail.bytes });
    const tx = await fetchBytes('https://api.usaspending.gov/api/v2/transactions/', {
      method: 'POST',
      body: JSON.stringify({ award_id: id, page: 1, limit: 8, sort: 'action_date', order: 'desc' }),
    });
    transactions.push({ id, bytes: tx.bytes });
    const sub = await fetchBytes('https://api.usaspending.gov/api/v2/subawards/', {
      method: 'POST',
      body: JSON.stringify({ award_id: id, page: 1, limit: 5 }),
    });
    subawards.push({ id, bytes: sub.bytes });
  }
  const built = buildUsaObservation({
    freeze: freezeBytes,
    search: search.bytes,
    accounts: accounts.bytes,
    accountsStatus: accounts.status,
    details,
    transactions,
    subawards,
  });
  const stored = await storeObservation(pool, {
    datasetId: 'usaspending-qual-2026-12-03-treasury-fy2025-contracts',
    sourceUrl: 'https://api.usaspending.gov/api/v2/search/spending_by_award/',
    retrievedAt: now,
    parser: 'vfl-usaspending-2',
    mediaType: 'application/json',
    bytes: built.bytes,
    document: { freezeSha256: FREEZE_SHA256, awards: ids.length, releases: built.releases },
    facts: built.facts,
    edges: built.edges,
    comparisons: built.comparisons,
    coverage: built.coverage.map((note) => ({ id: 'pending', jurisdictionId: 'us-federal', datasetId: 'usaspending-qualification', note, fetchedCount: ids.length, totalCount: null, omittedCount: 0 })),
  });
  return { datasetId: 'usaspending-qualification', status: stored.status, facts: built.facts.length, observationId: stored.observationId };
}

export function buildUsaObservation(input: {
  freeze: Uint8Array;
  search: Uint8Array;
  accounts: Uint8Array;
  accountsStatus: number;
  details: { id: string; bytes: Uint8Array }[];
  transactions: { id: string; bytes: Uint8Array }[];
  subawards: { id: string; bytes: Uint8Array }[];
}): { bytes: Uint8Array; observationId: string; facts: ExplorerFact[]; edges: ExplorerEdge[]; comparisons: ExplorerComparison[]; coverage: string[]; releases: number } {
  const decoder = new TextDecoder();
  const searchText = decoder.decode(input.search);
  const detailText = input.details.map((row) => ({ id: row.id, raw: decoder.decode(row.bytes) }));
  const releases = [];
  for (const detail of detailText) {
    if (!detail.raw.includes('generated_unique_award_id')) continue;
    const amount = detail.raw.match(/"total_obligation"\s*:\s*(-?(?:0|[1-9]\d*)(?:\.\d+)?)/)?.[1] ?? null;
    const supplier = detail.raw.match(/"recipient_name"\s*:\s*"([^"\\]*)"/)?.[1] ?? null;
    const description = detail.raw.match(/"description"\s*:\s*"([^"\\]*)"/)?.[1] ?? null;
    const piid = detail.raw.match(/"piid"\s*:\s*"([^"\\]*)"/)?.[1] ?? null;
    releases.push(ocdsFromUsaAward({ internalId: detail.id, piid, description, amount, supplier }));
  }
  const ocdsBytes = utf8ToBytes(JSON.stringify({ releases }));
  const parts = [input.freeze, input.search, input.accounts];
  for (const detail of input.details) {
    parts.push(detail.bytes);
    parts.push(input.transactions.find((row) => row.id === detail.id)?.bytes ?? utf8ToBytes(''));
    parts.push(input.subawards.find((row) => row.id === detail.id)?.bytes ?? utf8ToBytes(''));
  }
  parts.push(ocdsBytes);
  const bytes = concatParts(parts);
  const observationId = sha256Hex(bytes);
  const facts: ExplorerFact[] = [];
  const edges: ExplorerEdge[] = [];
  const coverage = [
    'USAspending qualification is the frozen Treasury FY2025 contract page: 25 awards, 8 transactions each, 5 subaward rows, and 10 federal accounts. It is not the full corpus.',
    'Award Amount, total_obligation, and federal_action_obligation are obligations or deobligations. total_outlay is an outlay. No vendor payment was invented.',
    'Federal account totals cover the filter, not the 25-award sample, and are not linked to those awards.',
    'The observation hash is the stored artifact, including the partial OCDS projection.',
  ];
  if (input.accountsStatus === 200) {
    const parsed = federalAccountFacts(decoder.decode(input.accounts), observationId);
    facts.push(...parsed.facts);
    coverage.push(...parsed.coverage);
  } else coverage.push(`Federal account category HTTP ${input.accountsStatus}. No account rows were invented.`);
  for (const detail of detailText) {
    if (!detail.raw.includes('generated_unique_award_id')) {
      coverage.push(`Award detail for ${detail.id} was not a JSON award. Status body starts ${detail.raw.slice(0, 80)}`);
      continue;
    }
    const parsed = awardDetailFacts(detail.raw, detail.id, observationId);
    facts.push(...parsed.facts);
    edges.push(...parsed.edges);
    coverage.push(...parsed.coverage);
    const primary = parsed.facts.find((fact) => fact.series === 'award:obligation' && fact.recordKind === 'award');
    const tx = input.transactions.find((row) => row.id === detail.id);
    if (tx && primary) {
      const parsedTx = transactionFacts(decoder.decode(tx.bytes), primary.id, detail.id, observationId);
      facts.push(...parsedTx.facts);
      edges.push(...parsedTx.edges);
      coverage.push(...parsedTx.coverage);
    }
    const sub = input.subawards.find((row) => row.id === detail.id);
    if (sub) coverage.push(subawardCoverage(decoder.decode(sub.bytes), detail.id));
  }
  coverage.push(`A partial OCDS 1.1 projection was built for ${releases.length} awards. Missing OCDS fields were omitted. This is not a claim that USAspending publishes OCDS.`);
  return {
    bytes,
    observationId,
    facts: dedupe(facts),
    edges: dedupeEdges(edges),
    comparisons: searchComparisons(searchText, detailText, observationId),
    coverage,
    releases: releases.length,
  };
}

function searchComparisons(searchText: string, details: { id: string; raw: string }[], observationId: string): ExplorerComparison[] {
  const rows = jsonObjects(sliceArray(searchText));
  const out: ExplorerComparison[] = [];
  for (const row of rows) {
    const id = extractQuoted(row, 'generated_internal_id')[0];
    const searchAmount = extractJsonNumberLiteral(row, 'Award Amount')[0];
    const detail = details.find((item) => item.id === id);
    const detailAmount = detail?.raw.match(/"total_obligation"\s*:\s*(-?(?:0|[1-9]\d*)(?:\.\d+)?)/)?.[1];
    if (!id || !searchAmount || !detailAmount) continue;
    const left = money(searchAmount);
    const right = money(detailAmount);
    const compared = compareFigures({
      period: '2025-09-30',
      left: { label: `search Award Amount ${id}`, basis: 'source-reported-obligation', amount: left, sourceId: observationId },
      right: { label: `detail total_obligation ${id}`, basis: 'source-reported-obligation', amount: right, sourceId: observationId },
    });
    out.push({
      id: `c${sha256Hex(utf8ToBytes(`${observationId}|search|${id}`)).slice(0, 24)}`,
      period: '2025-09-30',
      status: compared.status,
      leftLabel: compared.left.label,
      rightLabel: compared.right.label,
      note: `${compared.note} Both figures are obligations. Neither is a payment.`,
      observationId,
    });
  }
  return out;
}

function reconciliations(facts: ExplorerFact[], observationId: string, table: '4' | '5'): ExplorerComparison[] {
  const periods = [...new Set(facts.map((fact) => fact.period).filter((period): period is string => Boolean(period)))];
  const out: ExplorerComparison[] = [];
  for (const period of periods) {
    if (table === '4') {
      out.push(receiptCategoryReconciliation(facts, period, 'fytd:net-receipt:t4', observationId));
      out.push(partitionReconciliation(facts, period, 'fytd:net-receipt:t4', 'Total -- On-Budget', 'Total -- Off-Budget', 'Total -- Receipts', observationId));
      out.push(namedSum(facts, period, 'fytd:gross-receipt:t4', ['Withheld', 'Presidential Election Campaign Fund', 'Other'], 'Total -- Individual Income Taxes', observationId, 'child gross lines'));
    } else {
      out.push(partitionReconciliation(facts, period, 'fytd:net-outlay:t5', 'Total On-Budget', 'Total Off-Budget', 'Total Outlays', observationId));
    }
  }
  return out.filter((row) => row.status !== 'incomplete');
}

function namedSum(facts: ExplorerFact[], period: string, series: string, names: string[], totalName: string, observationId: string, label: string): ExplorerComparison {
  const scoped = facts.filter((fact) => fact.period === period && fact.series === series && fact.figure?.kind === 'exact');
  const parts = names.map((name) => scoped.find((fact) => fact.category === name));
  const total = scoped.find((fact) => fact.category === totalName);
  if (parts.some((fact) => !fact) || !total || total.figure?.kind !== 'exact') {
    return { id: `c${sha256Hex(utf8ToBytes(`missing|${period}|${series}|${label}`)).slice(0, 24)}`, period, status: 'incomplete', leftLabel: label, rightLabel: totalName, note: 'a named line was absent', observationId };
  }
  const sum = parts.reduce<ExactAmount | null>((left, fact) => (fact && fact.figure?.kind === 'exact' ? (left ? addExact(left, fact.figure) : fact.figure) : left), null);
  const compared = compareFigures({
    period,
    left: { label, basis: 'source-reported-aggregate', amount: sum, sourceId: observationId },
    right: { label: totalName, basis: 'source-reported-aggregate', amount: total.figure, sourceId: observationId },
  });
  return {
    id: `c${sha256Hex(utf8ToBytes(`${observationId}|${period}|${series}|${label}`)).slice(0, 24)}`,
    period,
    status: compared.status,
    leftLabel: compared.left.label,
    rightLabel: compared.right.label,
    note: `${compared.note} This check does not replace the published total.`,
    observationId,
  };
}

async function revisionFixture(pool: pg.Pool, now: string): Promise<IngestReport['observations'][number]> {
  let lastId = '';
  let lastStatus = 'created';
  for (const literal of ['10.00', '10.50']) {
    const bytes = utf8ToBytes(`qualification-revision-v1\n${literal}\n`);
    const observationId = sha256Hex(bytes);
    const fact = makeFact({
      naturalKey: 'qualification|revision-demo|sample',
      observationId,
      jurisdictionId: 'qualification-fixture',
      entityId: 'qualification-fixture',
      period: '2026-12-01',
      fiscalYear: '2027',
      basis: 'source-reported-aggregate',
      unit: 'USD',
      category: 'Qualification revision sample',
      categoryRole: 'leaf',
      series: 'fixture:amount',
      eventType: 'receipt',
      recordKind: 'normalized-fact',
      literal,
      figure: money(literal),
      unitNote: 'Qualification fixture. This is not a Treasury revision and it is not evidence of fraud.',
      sourceLocation: 'qualification-revision-fixture',
      parentId: null,
      accountCode: null,
      sequenceLevel: null,
      lineCode: null,
      revisionOf: null,
      flowClass: 'unknown',
    });
    const stored = await storeObservation(pool, {
      datasetId: 'qualification-revision',
      sourceUrl: 'local:qualification-revision-fixture',
      retrievedAt: now,
      parser: 'vfl-qualification-revision-1',
      mediaType: 'text/plain',
      bytes,
      document: { literal, qualification: true },
      facts: [fact],
      edges: [],
      comparisons: literal === '10.50' ? [{
        id: `c${sha256Hex(utf8ToBytes(`${observationId}|revision`)).slice(0, 24)}`,
        period: '2026-12-01',
        status: 'discrepancy',
        leftLabel: 'qualification literal 10.00',
        rightLabel: 'qualification literal 10.50',
        note: 'The later observation reports a different literal for the same natural key. This is a qualification fixture for source revision, not a publisher revision and not a fraud finding.',
        observationId,
      }] : [],
      coverage: [{ id: 'pending', jurisdictionId: 'qualification-fixture', datasetId: 'qualification-revision', note: 'Synthetic revision pair used to exercise revision history.', fetchedCount: 1, totalCount: 1, omittedCount: 0 }],
    });
    lastId = stored.observationId;
    lastStatus = stored.status;
  }
  return { datasetId: 'qualification-revision', status: lastStatus, facts: 1, observationId: lastId };
}

async function localProbes(pool: pg.Pool, now: string): Promise<IngestReport['observations'][number]> {
  const urls = [
    'https://edr.state.fl.us/Content/local-government/data/revenues-expenditures/',
    'https://logerx.myfloridacfo.gov/LogerX/PublicReportsMenu',
    'https://www.sanfordfl.gov/government/departments/financial-services',
  ];
  const notes: string[] = [];
  const bodies: Uint8Array[] = [];
  for (const url of urls) {
    const response = await fetchBytes(url);
    bodies.push(response.bytes.slice(0, 2000));
    const type = response.contentType;
    notes.push(`${url} HTTP ${response.status} ${type}. ${type.includes('html') || response.status >= 400 ? 'This response was not imported as financial facts. Login-gated and HTML landing pages are not datasets.' : 'A non-HTML response was saved as an artifact and was not guessed into a journal.'}`);
  }
  notes.push('No adopted-budget workbook was identified for Sanford or Seminole County from these public pages. EDR workbooks are reported actuals. No budget-to-actual relationship was created.');
  const bytes = concatParts(bodies);
  const observationId = sha256Hex(bytes);
  const stored = await storeObservation(pool, {
    datasetId: 'local-source-probes',
    sourceUrl: urls[0]!,
    retrievedAt: now,
    parser: 'vfl-probe-1',
    mediaType: 'text/plain',
    bytes,
    document: { urls },
    facts: [],
    edges: [],
    comparisons: [],
    coverage: notes.map((note) => ({ id: 'pending', jurisdictionId: 'us-fl-sanford', datasetId: 'local-source-probes', note, fetchedCount: 0, totalCount: null, omittedCount: 0 })),
  });
  return { datasetId: 'local-source-probes', status: stored.status, facts: 0, observationId: stored.observationId };
}

function money(literal: string): ExactAmount | null {
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(literal)) return null;
  const [whole, fraction = ''] = (literal.startsWith('-') ? literal.slice(1) : literal).split('.');
  const negative = literal.startsWith('-');
  const minor = `${negative ? '-' : ''}${whole}${fraction.padEnd(2, '0')}`.replace('-0', '0').replace(/^(-?)0+(?=\d)/, '$1');
  return { kind: 'exact', currency: 'USD', scale: 2, minor: minor === '-0' || minor === '-' ? '0' : minor };
}

function dedupe(facts: ExplorerFact[]): ExplorerFact[] {
  return [...new Map(facts.map((fact) => [fact.id, fact])).values()];
}

function dedupeEdges(edges: ExplorerEdge[]): ExplorerEdge[] {
  return [...new Map(edges.map((edge) => [edge.id, edge])).values()];
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function sliceArray(raw: string): string {
  const match = /"results"\s*:\s*\[/.exec(raw);
  if (!match) return '[]';
  return raw.slice(match.index + match[0].length - 1);
}

function jsonObjects(arrayText: string): string[] {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < arrayText.length; index += 1) {
    const character = arrayText[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{') {
      if (depth === 0) start = index;
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0 && start >= 0) objects.push(arrayText.slice(start, index + 1));
    } else if (character === ']' && depth === 0) break;
  }
  return objects;
}

async function fetchBytes(url: string, init?: { method?: string; body?: string }): Promise<{ status: number; bytes: Uint8Array; contentType: string }> {
  const response = await fetch(url, {
    method: init?.method ?? 'GET',
    headers: { 'user-agent': 'verifiable-fiscal-ledger', ...(init?.body ? { 'content-type': 'application/json' } : {}) },
    body: init?.body,
    signal: AbortSignal.timeout(120000),
  });
  return { status: response.status, bytes: new Uint8Array(await response.arrayBuffer()), contentType: response.headers.get('content-type') ?? '' };
}

function concatParts(parts: Uint8Array[]): Uint8Array {
  const chunks = parts.map((part) => Buffer.concat([Buffer.from(`${part.byteLength}\n`), Buffer.from(part)]));
  return new Uint8Array(Buffer.concat(chunks));
}

const FLORIDA = [
  { fixture: 'seminole-rev.xlsx', url: 'https://edr.state.fl.us/Content/local-government/data/revenues-expenditures/cntyfiscal/seminolecountyrevenues.xlsx' },
  { fixture: 'seminole-exp.xlsx', url: 'https://edr.state.fl.us/Content/local-government/data/revenues-expenditures/cntyfiscal/seminolecountyexpenditures.xlsx' },
  { fixture: 'sanford-rev.xlsx', url: 'https://edr.state.fl.us/Content/local-government/data/revenues-expenditures/munifiscal/sanfordrevenues.xlsx' },
  { fixture: 'sanford-exp.xlsx', url: 'https://edr.state.fl.us/Content/local-government/data/revenues-expenditures/munifiscal/sanfordexpenditures.xlsx' },
];

const startedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (startedDirectly) {
  const url = process.env.VFL_INGEST_URL;
  if (!url) {
    console.error('VFL_INGEST_URL is required');
    process.exit(1);
  }
  const signerHex = process.env.VFL_SIGNING_KEY;
  const signer = signerHex ? Uint8Array.from(Buffer.from(signerHex, 'hex')) : undefined;
  if (signer && signer.length !== 32) {
    console.error('VFL_SIGNING_KEY must be 32 bytes of hex');
    process.exit(1);
  }
  const pool = new pg.Pool({ connectionString: url });
  pool.on('error', () => undefined);
  ingestPhase2(pool, { signer }).then(async (report) => {
    for (const row of report.observations) console.log(`${row.status} ${row.datasetId} facts ${row.facts}`);
    console.log(`checkpoint ${report.checkpoint ?? 'none'}`);
    console.log(`table4 page 1 ${report.table4PageOneSha256 ?? 'none'}`);
    await pool.end();
  }).catch(async (error: unknown) => {
    console.error(error instanceof Error ? error.message : 'ingest failed');
    await pool.end().catch(() => undefined);
    process.exit(1);
  });
}
