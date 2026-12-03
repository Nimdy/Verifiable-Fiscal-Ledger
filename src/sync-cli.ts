// Manual synchronization. Schedules live in config. No external scheduler is started.
// A failed or incomplete fetch does not delete facts and does not withdraw keys.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { storeCursor, storeObservation, storeSyncRun } from './operations-db.ts';
import { sha256Hex } from './merkle.ts';
import { assertPagesComplete, mtsFacts, observeAmountFields, readPageMeta, type PageMeta } from './mts.ts';
import { backoffMs, pageDelayMs, schemaDrift, shouldRetry, sleep, syncDisposition, type SourceSchedule, type SyncDisposition } from './sync.ts';
import { utf8ToBytes } from '@noble/hashes/utils';

type FetchResult = { raws: string[]; status: number | null; complete: boolean; note: string; totalCount: number | null };

export async function syncSource(pool: pg.Pool, source: SourceSchedule, fetchImpl: typeof fetch = fetch): Promise<SyncDisposition> {
  const startedAt = new Date().toISOString();
  const finished = () => new Date().toISOString();
  try {
    return await syncOnce(pool, source, fetchImpl, startedAt, finished);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'sync failed';
    await storeSyncRun(pool, run(source.id, startedAt, finished(), 'failed', `${message} No stored fact was deleted.`, null, null)).catch(() => undefined);
    return 'failed';
  }
}

async function syncOnce(pool: pg.Pool, source: SourceSchedule, fetchImpl: typeof fetch, startedAt: string, finished: () => string): Promise<SyncDisposition> {
  const fetched = await fetchPages(source, fetchImpl);
  if (!fetched.complete) {
    const disposition = syncDisposition({
      reachable: fetched.status !== null && fetched.status !== 404,
      httpStatus: fetched.status,
      pagesComplete: false,
      bytesMatchPrior: false,
      stored: false,
    });
    await storeSyncRun(pool, run(source.id, startedAt, finished(), disposition, `${fetched.note} No stored fact was deleted.`, fetched.raws.length, null));
    return disposition === 'updated' ? 'failed' : disposition;
  }
  const bytes = utf8ToBytes(fetched.raws.join('\n'));
  const hash = sha256Hex(bytes);
  const drift = schemaDrift(source.expectedAmountFields, observeAmountFields(fetched.raws.join('\n')));
  const fingerprint = drift.length === 0 ? 'stable' : `drift:${drift.join(',')}`;
  const existing = await pool.query('SELECT 1 FROM observations WHERE content_sha256 = $1', [hash]);
  if (existing.rowCount) {
    await storeCursor(pool, source.id, newestDate(fetched.raws), hash, finished());
    await storeSyncRun(pool, run(source.id, startedAt, finished(), 'unchanged', 'The artifact bytes match a stored observation. No fact was replaced.', fetched.totalCount, fingerprint));
    return 'unchanged';
  }
  const parsed = mtsFacts(fetched.raws, hash, source.tableNumber);
  const dates = [...new Set(parsed.facts.map((fact) => fact.period).filter((period): period is string => Boolean(period)))].sort();
  const stored = await storeObservation(pool, {
    datasetId: source.id,
    sourceUrl: `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/${source.table}`,
    retrievedAt: startedAt,
    parser: 'vfl-mts-sync-1',
    mediaType: 'application/json',
    bytes,
    document: { source: source.id, pages: fetched.raws.length, drift },
    facts: parsed.facts,
    edges: [],
    comparisons: [],
    coverage: [{
      id: 'pending',
      jurisdictionId: 'us-federal',
      datasetId: source.id,
      note: `${source.note} Statement dates ${dates[0] ?? 'none'} through ${dates.at(-1) ?? 'none'}. Parsed rows ${parsed.parsedRows}, kept ${parsed.keptRows}, omitted ${parsed.omittedRows}. ${drift.length ? `Unrecognized amount fields were not stored: ${drift.join(', ')}.` : 'Amount fields matched the allow-list.'}`,
      fetchedCount: parsed.keptRows,
      totalCount: fetched.totalCount,
      omittedCount: parsed.omittedRows,
    }],
    complete: true,
    keyPrefix: source.keyPrefix,
  });
  if (stored.status === 'duplicate') {
    await storeCursor(pool, source.id, newestDate(fetched.raws), hash, finished());
    await storeSyncRun(pool, run(source.id, startedAt, finished(), 'unchanged', 'The artifact bytes match a stored observation. No fact was replaced.', fetched.totalCount, fingerprint));
    return 'unchanged';
  }
  await storeCursor(pool, source.id, dates.at(-1) ?? null, hash, finished());
  await storeSyncRun(pool, run(source.id, startedAt, finished(), 'updated', `Stored ${parsed.facts.length} facts. ${fingerprint === 'stable' ? 'Schema matched.' : fingerprint}`, parsed.facts.length, fingerprint));
  return 'updated';
}

async function fetchPages(source: SourceSchedule, fetchImpl: typeof fetch): Promise<FetchResult> {
  const raws: string[] = [];
  const metas: PageMeta[] = [];
  let totalPages = 1;
  for (let page = 1; page <= totalPages; page += 1) {
    const url = mtsUrl(source, page);
    let status: number | null = null;
    let raw = '';
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        const response = await fetchImpl(url, { headers: { 'user-agent': 'verifiable-fiscal-ledger' }, signal: AbortSignal.timeout(120000) });
        status = response.status;
        if (shouldRetry(response.status) && attempt < 3) {
          await sleep(backoffMs(attempt));
          continue;
        }
        raw = response.status === 200 ? await response.text() : '';
        break;
      } catch {
        status = null;
        if (attempt < 3) {
          await sleep(backoffMs(attempt));
          continue;
        }
        return { raws, status: null, complete: false, note: `unavailable while fetching page ${page}.`, totalCount: null };
      }
    }
    if (status !== 200) {
      return { raws, status, complete: false, note: `page ${page} returned HTTP ${status ?? 'none'}.`, totalCount: null };
    }
    const meta = readPageMeta(raw);
    if (page === 1) {
      totalPages = meta.totalPages;
      if (totalPages > 20) {
        return { raws: [], status: 200, complete: false, note: `incomplete: ${totalPages} pages exceeds the bounded sync cap of 20. Nothing was stored.`, totalCount: meta.totalCount };
      }
    }
    raws.push(raw);
    metas.push(meta);
    await sleep(pageDelayMs());
  }
  try {
    assertPagesComplete(metas, metas.reduce((sum, meta) => sum + meta.count, 0));
  } catch (error) {
    return { raws, status: 200, complete: false, note: `incomplete: ${error instanceof Error ? error.message : 'page check failed'}. Nothing was stored.`, totalCount: metas[0]?.totalCount ?? null };
  }
  return { raws, status: 200, complete: true, note: '', totalCount: metas[0]?.totalCount ?? null };
}

function mtsUrl(source: SourceSchedule, page: number): string {
  const filter = 'record_fiscal_year:in:(2025,2026,2027)';
  return `https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/${source.table}?filter=${encodeURIComponent(filter)}&page[number]=${page}&page[size]=${source.pageSize}`;
}

function newestDate(raws: string[]): string | null {
  const dates = [...raws.join('\n').matchAll(/"record_date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/g)].map((match) => match[1]!).sort();
  return dates.at(-1) ?? null;
}

function run(sourceId: string, startedAt: string, finishedAt: string, disposition: SyncDisposition, note: string, fetchedCount: number | null, schemaFingerprint: string | null) {
  const id = `s${createHash('sha256').update(`${sourceId}|${startedAt}|${disposition}`).digest('hex').slice(0, 24)}`;
  return { id, sourceId, startedAt, finishedAt, disposition, note, fetchedCount, schemaFingerprint };
}

function selectedSources(argv: string[]): SourceSchedule[] {
  const file = JSON.parse(readFileSync('config/sync-schedules.json', 'utf8')) as { sources: SourceSchedule[] };
  const names = argv.filter((arg) => !arg.startsWith('-'));
  return names.length === 0 ? file.sources.filter((source) => source.enabled) : file.sources.filter((source) => names.includes(source.id));
}

const startedDirectly = process.argv[1]?.endsWith('sync-cli.ts') || process.argv[1]?.endsWith('sync-cli.js');
if (startedDirectly) {
  const url = readFileSync('/tmp/vfl-writer.url', 'utf8').trim();
  const pool = new pg.Pool({ connectionString: url });
  pool.on('error', () => undefined);
  const sources = selectedSources(process.argv.slice(2));
  if (sources.length === 0) {
    console.error('no matching sync source');
    process.exit(1);
  }
  let failed = false;
  for (const source of sources) {
    try {
      const disposition = await syncSource(pool, source);
      console.log(`${disposition} ${source.id}`);
      if (disposition === 'failed' || disposition === 'unavailable' || disposition === 'incomplete') failed = true;
    } catch (error) {
      failed = true;
      const startedAt = new Date().toISOString();
      await storeSyncRun(pool, run(source.id, startedAt, new Date().toISOString(), 'failed', `${error instanceof Error ? error.message : 'sync failed'} No stored fact was deleted.`, null, null)).catch(() => undefined);
      console.log(`failed ${source.id}`);
    }
  }
  await pool.end();
  if (failed) process.exit(1);
}
