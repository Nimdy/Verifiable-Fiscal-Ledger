// Writer inserts and reader selects for observer records.
// This module does not hold a signing key. Historical rows are not updated.

import { createHash } from 'node:crypto';
import pg from 'pg';
import { utf8ToBytes } from '@noble/hashes/utils';
import { admitBatch, reconciliationChange, reportingGap, type ChangeEvent } from './changes.ts';
import { sha256Hex } from './merkle.ts';
import { verifySignature, type SignatureRecord } from './sign.ts';
import {
  edgeId,
  explorerFactBytes,
  type CoverageNote,
  type ExplorerAnchor,
  type ExplorerCheckpoint,
  type ExplorerComparison,
  type ExplorerEdge,
  type ExplorerFact,
  type ExplorerView,
  type PersistedJournal,
  type PolicyKeyRecord,
  type SourceObservation,
} from './semantics.ts';

export async function storeObservation(pool: pg.Pool, input: {
  datasetId: string;
  sourceUrl: string;
  retrievedAt: string;
  parser: string;
  mediaType: string;
  bytes: Uint8Array;
  document: unknown;
  facts: ExplorerFact[];
  edges: ExplorerEdge[];
  comparisons: ExplorerComparison[];
  coverage: CoverageNote[];
  complete?: boolean;
  keyPrefix?: string | null;
}): Promise<{ status: 'created' | 'duplicate'; observationId: string }> {
  const contentSha256 = sha256Hex(input.bytes);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(84215046)');
    const inserted = await client.query(
      `INSERT INTO observations (id, content_sha256, dataset_id, source_url, retrieved_at, document, parser)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (content_sha256) DO NOTHING
       RETURNING id`,
      [contentSha256, contentSha256, input.datasetId, input.sourceUrl, input.retrievedAt, JSON.stringify(input.document), input.parser],
    );
    if (!inserted.rowCount) {
      await client.query('COMMIT');
      return { status: 'duplicate', observationId: contentSha256 };
    }
    await client.query(
      'INSERT INTO artifacts (content_sha256, media_type, bytes) VALUES ($1, $2, $3) ON CONFLICT (content_sha256) DO NOTHING',
      [contentSha256, input.mediaType, Buffer.from(input.bytes)],
    );
    const prior = await client.query<{ natural_key: string; id: string; literal: string | null }>(
      `SELECT DISTINCT ON (f.natural_key) f.natural_key, f.id, f.literal
       FROM facts f
       JOIN observations o ON o.id = f.observation_id
       WHERE NOT EXISTS (SELECT 1 FROM facts newer WHERE newer.revision_of = f.id)
       ORDER BY f.natural_key, o.retrieved_at DESC, f.id DESC`,
    );
    const priorByKey = new Map(prior.rows.map((row) => [row.natural_key, { id: row.id, literal: row.literal }]));
    if (input.facts.some((fact) => fact.observationId !== contentSha256) || input.edges.some((edge) => edge.observationId !== contentSha256)) {
      throw new Error('fact observation id does not match the artifact');
    }
    const leafState = await client.query<{ leaves: number; facts: number }>('SELECT (SELECT count(*)::int FROM ledger_leaves) AS leaves, (SELECT count(*)::int FROM facts) AS facts');
    if ((leafState.rows[0]?.facts ?? 0) > 0 && (leafState.rows[0]?.leaves ?? 0) === 0) {
      throw new Error('ledger leaves are not backfilled; refusing to append a continuity gap');
    }
    const admitted = admitBatch(input.facts, priorByKey, input.retrievedAt, {
      complete: input.complete === true,
      keyPrefix: input.keyPrefix ?? null,
      observationId: contentSha256,
    });
    const idMap = new Map<string, string>();
    for (const fact of input.facts) {
      const earlier = priorByKey.get(fact.naturalKey);
      if (earlier && earlier.literal === fact.literal) idMap.set(fact.id, earlier.id);
    }
    const edges = input.edges.map((edge) => {
      const fromFact = idMap.get(edge.fromFact) ?? edge.fromFact;
      const toFact = idMap.get(edge.toFact) ?? edge.toFact;
      return { ...edge, fromFact, toFact, id: edgeId(fromFact, toFact, edge.flow, edge.observationId) };
    });
    const priorComparisons = await client.query<{ period: string; left_label: string; right_label: string; status: string }>(
      'SELECT DISTINCT ON (period, left_label, right_label) period, left_label, right_label, status FROM comparisons ORDER BY period, left_label, right_label, id DESC',
    );
    const events = admitted.events.slice();
    const comparisons = input.comparisons.map((row) => ({ ...row, observationId: contentSha256 }));
    for (const row of comparisons) {
      const priorStatus = priorComparisons.rows.find((item) => item.period === row.period && item.left_label === row.leftLabel && item.right_label === row.rightLabel)?.status;
      const event = reconciliationChange(row, priorStatus, input.retrievedAt);
      if (event) events.push(event);
    }
    const coverage = input.coverage.map((row) => ({ ...row, id: coverageId(contentSha256, row) }));
    for (const note of coverage) {
      const event = reportingGap(note, input.retrievedAt);
      if (event) events.push(event);
    }
    const insertedFacts = await insertFacts(client, admitted.facts);
    await appendLeaves(client, admitted.facts.filter((fact) => insertedFacts.has(fact.id)));
    await insertEdges(client, edges);
    await insertComparisons(client, comparisons);
    await insertCoverage(client, coverage);
    await insertChangeEvents(client, events);
    await client.query('COMMIT');
    return { status: 'created', observationId: contentSha256 };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* the connection may already be dead */ }
    throw error;
  } finally {
    client.release();
  }
}

export async function storeCheckpoint(pool: pg.Pool, checkpoint: ExplorerCheckpoint): Promise<'created' | 'duplicate'> {
  const result = await pool.query(
    `INSERT INTO checkpoints (id, ledger_id, root, size, domain, sig, signer_pub)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (root) DO NOTHING`,
    [checkpoint.id, checkpoint.ledgerId, checkpoint.root, checkpoint.size, checkpoint.domain, checkpoint.sig, checkpoint.signerPub],
  );
  return result.rowCount ? 'created' : 'duplicate';
}

export async function storeAnchor(pool: pg.Pool, anchor: ExplorerAnchor): Promise<void> {
  await pool.query(
    `INSERT INTO anchors (id, chain_id, tx_hash, root, domain, tx_input, status, block_number)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [anchor.id, anchor.chainId, anchor.txHash, anchor.root, anchor.domain, anchor.txInput, anchor.status, anchor.blockNumber],
  );
}

export async function markAnchor(pool: pg.Pool, txHash: string, status: ExplorerAnchor['status']): Promise<void> {
  await pool.query('UPDATE anchors SET status = $2 WHERE tx_hash = $1', [txHash, status]);
}

export async function storePolicyKey(pool: pg.Pool, ledgerId: string, publicKey: string, operation: string): Promise<void> {
  await pool.query(
    `INSERT INTO policy_keys (ledger_id, public_key, operation) VALUES ($1, $2, $3)
     ON CONFLICT DO NOTHING`,
    [ledgerId, publicKey, operation],
  );
}

export async function loadExplorer(pool: pg.Pool): Promise<ExplorerView> {
  const [facts, edges, comparisons, coverage, anchors, checkpointRows, witnessRows, journals, reviews, changes, syncRuns, leaves, policyKeys, sourceObservations] = await Promise.all([
    pool.query<{ document: string }>('SELECT document FROM facts ORDER BY id'),
    pool.query<ExplorerEdge>('SELECT id, from_fact AS "fromFact", to_fact AS "toFact", class, flow, note, observation_id AS "observationId" FROM edges ORDER BY id'),
    pool.query<ExplorerComparison>('SELECT id, period, status, left_label AS "leftLabel", right_label AS "rightLabel", note, observation_id AS "observationId" FROM comparisons ORDER BY id'),
    pool.query<CoverageNote>('SELECT id, jurisdiction_id AS "jurisdictionId", dataset_id AS "datasetId", note, fetched_count AS "fetchedCount", total_count AS "totalCount", omitted_count AS "omittedCount" FROM coverage ORDER BY id'),
    pool.query<ExplorerAnchor>('SELECT id, chain_id AS "chainId", tx_hash AS "txHash", root, domain, tx_input AS "txInput", status, block_number AS "blockNumber" FROM anchors ORDER BY id'),
    pool.query<ExplorerCheckpoint>('SELECT id, ledger_id AS "ledgerId", root, size, domain, sig, signer_pub AS "signerPub" FROM checkpoints ORDER BY size, id'),
    pool.query<{ id: string; ledgerId: string; seq: number; size: number; root: string; sig: string; witnessPub: string }>('SELECT id, ledger_id AS "ledgerId", seq, size, root, sig, witness_pub AS "witnessPub" FROM witnesses ORDER BY size, id'),
    pool.query<{ id: string; ledger_id: string; body_sha256: string; canonical: string; proposal_sig: string; proposal_pub: string; acceptance_sig: string; acceptance_pub: string }>(
      'SELECT id, ledger_id, body_sha256, canonical, proposal_sig, proposal_pub, acceptance_sig, acceptance_pub FROM journals ORDER BY id',
    ),
    pool.query<{ id: string; anomaly_id: string; explanation: string }>('SELECT id, anomaly_id, explanation FROM reviews ORDER BY id'),
    pool.query<{ id: string; kind: string; natural_key: string; old_fact_id: string | null; new_fact_id: string | null; old_literal: string | null; new_literal: string | null; difference_minor: string | null; effective_on: string | null; observed_at: string; period: string | null; observation_id: string | null; note: string }>(
      'SELECT id, kind, natural_key, old_fact_id, new_fact_id, old_literal, new_literal, difference_minor, effective_on, observed_at, period, observation_id, note FROM change_events ORDER BY observed_at, id',
    ),
    pool.query<{ id: string; source_id: string; started_at: string; finished_at: string | null; disposition: string; note: string; fetched_count: number | null; schema_fingerprint: string | null }>(
      'SELECT id, source_id, started_at, finished_at, disposition, note, fetched_count, schema_fingerprint FROM sync_runs ORDER BY started_at DESC',
    ),
    pool.query<{ fact_id: string; canonical: string }>('SELECT fact_id, canonical FROM ledger_leaves ORDER BY position'),
    pool.query<PolicyKeyRecord>('SELECT ledger_id AS "ledgerId", public_key AS "publicKey", operation FROM policy_keys ORDER BY ledger_id, operation'),
    pool.query<SourceObservation>('SELECT id, dataset_id AS "datasetId", source_url AS "sourceUrl", content_sha256 AS "contentSha256", retrieved_at AS "retrievedAt" FROM observations ORDER BY id'),
  ]);
  return {
    persistence: 'postgresql-reader',
    facts: facts.rows.map((row) => JSON.parse(row.document) as ExplorerFact),
    edges: edges.rows,
    comparisons: comparisons.rows,
    coverage: coverage.rows.map((row) => ({
      ...row,
      fetchedCount: Number(row.fetchedCount),
      totalCount: row.totalCount === null ? null : Number(row.totalCount),
      omittedCount: Number(row.omittedCount),
    })),
    sourceObservations: sourceObservations.rows,
    policyKeys: policyKeys.rows,
    anchors: anchors.rows,
    checkpoint: checkpointRows.rows[0] ? { ...checkpointRows.rows[0], size: Number(checkpointRows.rows[0].size) } : null,
    checkpoints: checkpointRows.rows.map((row) => ({ ...row, size: Number(row.size) })),
    witnesses: witnessRows.rows.map((row) => ({ ...row, seq: Number(row.seq), size: Number(row.size) })),
    journals: journals.rows.map((row) => journalView(row)),
    reviews: reviews.rows.map((row) => ({ id: row.id, anomalyId: row.anomaly_id, explanation: row.explanation })),
    changes: changes.rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      naturalKey: row.natural_key,
      oldFactId: row.old_fact_id,
      newFactId: row.new_fact_id,
      oldLiteral: row.old_literal,
      newLiteral: row.new_literal,
      differenceMinor: row.difference_minor,
      effectiveOn: row.effective_on,
      observedAt: row.observed_at,
      period: row.period,
      observationId: row.observation_id,
      note: row.note,
    })),
    syncRuns: syncRuns.rows.map((row) => ({
      id: row.id,
      sourceId: row.source_id,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
      disposition: row.disposition,
      note: row.note,
      fetchedCount: row.fetched_count === null ? null : Number(row.fetched_count),
      schemaFingerprint: row.schema_fingerprint,
    })),
    leafCanonicals: leaves.rows.map((row) => row.canonical),
    leafFactIds: leaves.rows.map((row) => row.fact_id),
  };
}

export async function canonicalFactTexts(pool: pg.Pool): Promise<string[]> {
  const result = await pool.query<{ canonical: string }>('SELECT canonical FROM facts ORDER BY id');
  return result.rows.map((row) => row.canonical);
}

function journalView(row: { id: string; ledger_id: string; body_sha256: string; canonical: string; proposal_sig: string; proposal_pub: string; acceptance_sig: string; acceptance_pub: string }): PersistedJournal {
  const parsed = JSON.parse(row.canonical) as { memo?: string; effectiveOn?: string };
  const proposal: SignatureRecord = {
    domain: 'vfl-journal-entry-v1',
    ledgerId: row.ledger_id,
    schema: 'vfl-journal-v1',
    bodySha256: row.body_sha256,
    sigHex: row.proposal_sig,
    signerPubHex: row.proposal_pub,
  };
  const acceptance: SignatureRecord = {
    domain: 'vfl-acceptance-v1',
    ledgerId: row.ledger_id,
    schema: 'vfl-acceptance-v1',
    bodySha256: row.body_sha256,
    sigHex: row.acceptance_sig,
    signerPubHex: row.acceptance_pub,
  };
  const digest = sha256Hex(utf8ToBytes(row.canonical));
  return {
    id: row.id,
    ledgerId: row.ledger_id,
    memo: parsed.memo ?? '',
    effectiveOn: parsed.effectiveOn ?? '',
    bodySha256: row.body_sha256,
    verified: digest === row.body_sha256 && verifySignature(proposal) && verifySignature(acceptance),
    canonical: row.canonical,
  };
}

async function insertFacts(client: pg.PoolClient, facts: ExplorerFact[]): Promise<Set<string>> {
  const inserted = new Set<string>();
  for (const chunk of chunks(facts, 100)) {
    const values: unknown[] = [];
    const rows = chunk.map((fact, index) => {
      const canonical = explorerFactBytes(fact);
      const base = index * 13;
      values.push(
        fact.id,
        fact.naturalKey,
        fact.observationId,
        fact.jurisdictionId,
        fact.fiscalYear,
        fact.series,
        fact.categoryRole,
        fact.eventType,
        fact.literal,
        JSON.stringify(fact),
        canonical,
        sha256Hex(utf8ToBytes(canonical)),
        fact.revisionOf,
      );
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13})`;
    });
    const result = await client.query<{ id: string }>(
      `INSERT INTO facts (id, natural_key, observation_id, jurisdiction_id, fiscal_year, series, category_role, event_type, literal, document, canonical, body_sha256, revision_of)
       VALUES ${rows.join(', ')}
       ON CONFLICT (id) DO NOTHING
       RETURNING id`,
      values,
    );
    for (const row of result.rows) inserted.add(row.id);
  }
  return inserted;
}

async function appendLeaves(client: pg.PoolClient, facts: ExplorerFact[]): Promise<void> {
  if (facts.length === 0) return;
  const current = await client.query<{ max: number }>('SELECT COALESCE(MAX(position), 0)::int AS max FROM ledger_leaves');
  let position = current.rows[0]?.max ?? 0;
  for (const fact of facts) {
    position += 1;
    const canonical = explorerFactBytes(fact);
    await client.query(
      'INSERT INTO ledger_leaves (position, fact_id, canonical, body_sha256) VALUES ($1, $2, $3, $4)',
      [position, fact.id, canonical, sha256Hex(utf8ToBytes(canonical))],
    );
  }
}

async function insertChangeEvents(client: pg.PoolClient, events: ChangeEvent[]): Promise<void> {
  for (const chunk of chunks(events, 80)) {
    const values: unknown[] = [];
    const rows = chunk.map((event, index) => {
      const base = index * 13;
      values.push(event.id, event.kind, event.naturalKey, event.oldFactId, event.newFactId, event.oldLiteral, event.newLiteral, event.differenceMinor, event.effectiveOn, event.observedAt, event.period, event.observationId, event.note);
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11}, $${base + 12}, $${base + 13})`;
    });
    await client.query(
      `INSERT INTO change_events (id, kind, natural_key, old_fact_id, new_fact_id, old_literal, new_literal, difference_minor, effective_on, observed_at, period, observation_id, note)
       VALUES ${rows.join(', ')}
       ON CONFLICT (id) DO NOTHING`,
      values,
    );
  }
}

export async function storeSyncRun(pool: pg.Pool, run: {
  id: string;
  sourceId: string;
  startedAt: string;
  finishedAt: string;
  disposition: string;
  note: string;
  fetchedCount: number | null;
  schemaFingerprint: string | null;
}): Promise<void> {
  await pool.query(
    `INSERT INTO sync_runs (id, source_id, started_at, finished_at, disposition, note, fetched_count, schema_fingerprint)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (id) DO NOTHING`,
    [run.id, run.sourceId, run.startedAt, run.finishedAt, run.disposition, run.note, run.fetchedCount, run.schemaFingerprint],
  );
}

export async function storeCursor(pool: pg.Pool, sourceId: string, cursor: string | null, contentSha256: string | null, updatedAt: string): Promise<void> {
  await pool.query(
    `INSERT INTO sync_cursors (source_id, cursor, content_sha256, updated_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (source_id) DO UPDATE SET cursor = EXCLUDED.cursor, content_sha256 = EXCLUDED.content_sha256, updated_at = EXCLUDED.updated_at`,
    [sourceId, cursor, contentSha256, updatedAt],
  );
}

async function insertEdges(client: pg.PoolClient, edges: ExplorerEdge[]): Promise<void> {
  for (const edge of edges) {
    await client.query(
      `INSERT INTO edges (id, from_fact, to_fact, class, flow, note, observation_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [edge.id, edge.fromFact, edge.toFact, edge.class, edge.flow, edge.note, edge.observationId],
    );
  }
}

async function insertComparisons(client: pg.PoolClient, rows: ExplorerComparison[]): Promise<void> {
  for (const row of rows) {
    await client.query(
      `INSERT INTO comparisons (id, period, status, left_label, right_label, note, observation_id) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [row.id, row.period, row.status, row.leftLabel, row.rightLabel, row.note, row.observationId],
    );
  }
}

async function insertCoverage(client: pg.PoolClient, rows: CoverageNote[]): Promise<void> {
  for (const row of rows) {
    await client.query(
      `INSERT INTO coverage (id, jurisdiction_id, dataset_id, note, fetched_count, total_count, omitted_count) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [row.id, row.jurisdictionId, row.datasetId, row.note, row.fetchedCount, row.totalCount, row.omittedCount],
    );
  }
}

function coverageId(observationId: string, row: CoverageNote): string {
  const digest = createHash('sha256').update(`${observationId}|${row.datasetId}|${row.note}`).digest('hex').slice(0, 24);
  return `g${digest}`;
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
}
