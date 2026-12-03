// Writer inserts and reader selects for observer records.
// This module does not hold a signing key. Historical rows are not updated.

import { createHash } from 'node:crypto';
import pg from 'pg';
import { utf8ToBytes } from '@noble/hashes/utils';
import { sha256Hex } from './merkle.ts';
import { verifySignature, type SignatureRecord } from './sign.ts';
import {
  explorerFactBytes,
  linkRevision,
  type CoverageNote,
  type ExplorerAnchor,
  type ExplorerCheckpoint,
  type ExplorerComparison,
  type ExplorerEdge,
  type ExplorerFact,
  type ExplorerView,
  type PersistedJournal,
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
      'SELECT DISTINCT ON (natural_key) natural_key, id, literal FROM facts ORDER BY natural_key, id DESC',
    );
    const priorByKey = new Map(prior.rows.map((row) => [row.natural_key, { id: row.id, literal: row.literal }]));
    if (input.facts.some((fact) => fact.observationId !== contentSha256) || input.edges.some((edge) => edge.observationId !== contentSha256)) {
      throw new Error('fact observation id does not match the artifact');
    }
    const facts = input.facts.map((fact) => linkRevision(fact, priorByKey.get(fact.naturalKey)));
    await insertFacts(client, facts);
    await insertEdges(client, input.edges);
    await insertComparisons(client, input.comparisons.map((row) => ({ ...row, observationId: contentSha256 })));
    await insertCoverage(client, input.coverage.map((row) => ({ ...row, id: coverageId(contentSha256, row) })));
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
  const [facts, edges, comparisons, coverage, anchors, checkpoint, journals, reviews] = await Promise.all([
    pool.query<{ document: string }>('SELECT document FROM facts ORDER BY id'),
    pool.query<ExplorerEdge>('SELECT id, from_fact AS "fromFact", to_fact AS "toFact", class, flow, note, observation_id AS "observationId" FROM edges ORDER BY id'),
    pool.query<ExplorerComparison>('SELECT id, period, status, left_label AS "leftLabel", right_label AS "rightLabel", note, observation_id AS "observationId" FROM comparisons ORDER BY id'),
    pool.query<CoverageNote>('SELECT id, jurisdiction_id AS "jurisdictionId", dataset_id AS "datasetId", note, fetched_count AS "fetchedCount", total_count AS "totalCount", omitted_count AS "omittedCount" FROM coverage ORDER BY id'),
    pool.query<ExplorerAnchor>('SELECT id, chain_id AS "chainId", tx_hash AS "txHash", root, domain, tx_input AS "txInput", status, block_number AS "blockNumber" FROM anchors ORDER BY id'),
    pool.query<ExplorerCheckpoint>('SELECT id, ledger_id AS "ledgerId", root, size, domain, sig, signer_pub AS "signerPub" FROM checkpoints ORDER BY id DESC LIMIT 1'),
    pool.query<{ id: string; ledger_id: string; body_sha256: string; canonical: string; proposal_sig: string; proposal_pub: string; acceptance_sig: string; acceptance_pub: string }>(
      'SELECT id, ledger_id, body_sha256, canonical, proposal_sig, proposal_pub, acceptance_sig, acceptance_pub FROM journals ORDER BY id',
    ),
    pool.query<{ id: string; anomaly_id: string; explanation: string }>('SELECT id, anomaly_id, explanation FROM reviews ORDER BY id'),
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
    anchors: anchors.rows,
    checkpoint: checkpoint.rows[0] ? { ...checkpoint.rows[0], size: Number(checkpoint.rows[0].size) } : null,
    journals: journals.rows.map((row) => journalView(row)),
    reviews: reviews.rows.map((row) => ({ id: row.id, anomalyId: row.anomaly_id, explanation: row.explanation })),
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

async function insertFacts(client: pg.PoolClient, facts: ExplorerFact[]): Promise<void> {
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
    await client.query(
      `INSERT INTO facts (id, natural_key, observation_id, jurisdiction_id, fiscal_year, series, category_role, event_type, literal, document, canonical, body_sha256, revision_of)
       VALUES ${rows.join(', ')}
       ON CONFLICT (id) DO NOTHING`,
      values,
    );
  }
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
