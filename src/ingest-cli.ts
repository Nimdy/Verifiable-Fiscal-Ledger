// Fetch public sources and preserve the response bytes.
// A page is not a complete dataset. Observer facts are not journal entries.

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fiscalRecord } from './domain.ts';
import { observe, sha256Hex, type Observation } from './evidence.ts';
import {
  extractJsonInt,
  INGEST_PARSER_VERSION,
  readFirstSheet,
  spreadsheetFacts,
  treasuryDebtFacts,
  usaSpendingAwardFacts,
} from './ingest.ts';

const retrievedAt = new Date().toISOString();

type Attempt = { source: string; url: string; status: number | null; contentType: string | null; note: string };

async function main(): Promise<void> {
  mkdirSync('data/observations', { recursive: true });
  mkdirSync('data/facts', { recursive: true });
  mkdirSync('data/artifacts', { recursive: true });
  mkdirSync('evidence/public-sources', { recursive: true });
  const attempts: Attempt[] = [];
  await treasury(attempts);
  await usaspending(attempts);
  await census(attempts);
  await landing('florida-cfo', 'Florida Department of Financial Services', 'https://www.myfloridacfo.com/transparency/', attempts, 'The public page is HTML. No unauthenticated bulk financial file was identified from this response.');
  await landing('florida-edr', 'Florida Office of Economic and Demographic Research', 'https://edr.state.fl.us/Content/local-government/data/revenues-expenditures/', attempts, 'The public page is HTML and describes a download interface. No stable bulk file URL was identified from this response.');
  writeFileSync('evidence/public-sources/attempts.json', `${JSON.stringify({ retrievedAt, attempts }, null, 2)}\n`);
  console.log(`ingest finished ${retrievedAt} attempts=${attempts.length}`);
}

async function treasury(attempts: Attempt[]): Promise<void> {
  const url = 'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?sort=-record_date&page[number]=1&page[size]=2';
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  const bytes = new Uint8Array(await response.arrayBuffer());
  const raw = new TextDecoder().decode(bytes);
  attempts.push({ source: 'treasury-debt-to-the-penny', url, status: response.status, contentType: response.headers.get('content-type'), note: 'page size 2' });
  if (!response.ok) return;
  const total = extractJsonInt(raw, 'total-count');
  const count = extractJsonInt(raw, 'count');
  const parsed = treasuryDebtFacts(raw, 'pending');
  const rejected = parsed.filter((fact) => fact.figure?.kind !== 'exact').length;
  const seen = observe({
    publisher: 'U.S. Department of the Treasury, Fiscal Data',
    origin: url,
    datasetId: 'treasury-debt-to-the-penny',
    retrievedAt,
    period: null,
    request: { 'page[number]': '1', 'page[size]': '2', sort: '-record_date' },
    pagination: { page: 1, pageSize: 2, totalCount: total, fetchedCount: count ?? 0 },
    sourceVersion: 'v2',
    bytes,
    parserVersion: INGEST_PARSER_VERSION,
    mappingVersion: 'treasury-debt-v1',
    recordCount: parsed.length,
    rejectedCount: rejected,
    coverageGap: `fetched ${count ?? 0} of ${total ?? 'unknown'} source rows on this page. Field names inside meta labels and format samples are not amounts. The response is not the whole dataset. Amounts are source-reported stocks, not expenditures.`,
    status: 'partial',
  });
  const facts = parsed.map((fact) => fiscalRecord({ ...fact, sourceIds: [seen.observation.id] }));
  persist(seen.observation, seen.publicBytes, facts);
}

async function usaspending(attempts: Attempt[]): Promise<void> {
  const url = 'https://api.usaspending.gov/api/v2/search/spending_by_award/';
  const body = {
    filters: { time_period: [{ start_date: '2024-10-01', end_date: '2024-10-31' }], award_type_codes: ['A'] },
    fields: ['Award ID', 'Recipient Name', 'Award Amount'],
    limit: 5,
    page: 1,
  };
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const bytes = new Uint8Array(await response.arrayBuffer());
  const raw = new TextDecoder().decode(bytes);
  attempts.push({ source: 'usaspending-spending-by-award', url, status: response.status, contentType: response.headers.get('content-type'), note: 'BPA page limit 5 for October 2024' });
  if (!response.ok) return;
  const parsed = usaSpendingAwardFacts(raw, 'pending');
  const seen = observe({
    publisher: 'USAspending.gov',
    origin: url,
    datasetId: 'usaspending-spending-by-award',
    retrievedAt,
    period: '2024-10',
    request: { limit: '5', page: '1', start_date: '2024-10-01', end_date: '2024-10-31', award_type_codes: 'A' },
    pagination: { page: 1, pageSize: 5, totalCount: null, fetchedCount: parsed.facts.length },
    sourceVersion: 'api-v2',
    bytes,
    parserVersion: INGEST_PARSER_VERSION,
    mappingVersion: 'usaspending-award-v1',
    recordCount: parsed.facts.length,
    rejectedCount: parsed.rejected,
    coverageGap: 'limit 5 for one award type and one month. Award amounts are not disbursements. The page does not establish dataset completeness. Amount literals were taken from the raw JSON text.',
    status: 'partial',
  });
  const facts = parsed.facts.map((fact) => fiscalRecord({ ...fact, sourceIds: [seen.observation.id] }));
  persist(seen.observation, seen.publicBytes, facts);
}

async function census(attempts: Attempt[]): Promise<void> {
  const url = 'https://www2.census.gov/programs-surveys/gov-finances/tables/2024/unitrr_lcltable24.xlsx';
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  const bytes = new Uint8Array(await response.arrayBuffer());
  attempts.push({ source: 'census-2024-unit-response', url, status: response.status, contentType: response.headers.get('content-type'), note: 'small public workbook' });
  if (!response.ok) return;
  const hash = sha256Hex(bytes);
  const cells = readFirstSheet(bytes);
  const seen = observe({
    publisher: 'U.S. Census Bureau',
    origin: url,
    datasetId: 'census-gov-finances-2024-unit-response',
    retrievedAt,
    period: '2024',
    request: {},
    pagination: { page: null, pageSize: null, totalCount: null, fetchedCount: cells.length },
    sourceVersion: '2024-unitrr-lcltable',
    bytes,
    parserVersion: INGEST_PARSER_VERSION,
    mappingVersion: 'census-xlsx-v1',
    recordCount: cells.filter((cell) => cell.type === 'number-literal').length,
    rejectedCount: 0,
    coverageGap: 'One published workbook, the 2024 local unit response-rate table. Spreadsheet number literals are preserved and are not exact currency amounts. This file is not the Annual Survey microdata.',
    status: 'partial',
  });
  const facts = spreadsheetFacts(cells, seen.observation.id, 'census-2024-unit-response');
  void hash;
  persist(seen.observation, seen.publicBytes, facts);
}

async function landing(datasetId: string, publisher: string, url: string, attempts: Attempt[], note: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  const bytes = new Uint8Array(await response.arrayBuffer());
  attempts.push({ source: datasetId, url, status: response.status, contentType: response.headers.get('content-type'), note });
  const seen = observe({
    publisher,
    origin: url,
    datasetId,
    retrievedAt,
    period: null,
    request: {},
    pagination: { page: 1, pageSize: null, totalCount: null, fetchedCount: 0 },
    sourceVersion: null,
    bytes,
    parserVersion: INGEST_PARSER_VERSION,
    mappingVersion: 'html-landing-v1',
    recordCount: 0,
    rejectedCount: 0,
    coverageGap: note,
    status: 'unavailable',
  });
  persist(seen.observation, seen.publicBytes, []);
}

function persist(observation: Observation, bytes: Uint8Array | null, facts: ReturnType<typeof treasuryDebtFacts>): void {
  const stem = `${observation.datasetId}-${observation.contentSha256.slice(0, 12)}`;
  writeFileSync(join('data/observations', `${stem}.json`), `${JSON.stringify(observation, null, 2)}\n`);
  writeFileSync(join('evidence/public-sources', `${stem}.json`), `${JSON.stringify(observation, null, 2)}\n`);
  if (bytes && observation.publication === 'public') {
    writeFileSync(join('data/artifacts', `${observation.contentSha256}.bin`), bytes);
    writeFileSync(join('evidence/public-sources', `${stem}.bin`), bytes);
  }
  for (const fact of facts) {
    writeFileSync(join('data/facts', `${fact.id}.json`), `${JSON.stringify(fact)}\n`);
    writeFileSync(join('evidence/public-sources', `fact-${fact.id}.json`), `${JSON.stringify(fact)}\n`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'ingest failed');
  process.exit(1);
});
