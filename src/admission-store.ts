// Database reads and publication for an admission. This module does not hold a key.
// The caller passes a checkpoint and a witness that were produced elsewhere.

import { createHash } from 'node:crypto';
import pg from 'pg';
import { type Admission, type EvidenceLeaf } from './admission.ts';
import type { Checkpoint, WitnessStatement } from './witness.ts';
import type { SignatureRecord } from './sign.ts';

export async function loadCanonicals(pool: pg.Pool, through: number): Promise<string[]> {
  const result = await pool.query<{ canonical: string }>('SELECT canonical FROM ledger_leaves WHERE position <= $1 ORDER BY position', [through]);
  return result.rows.map((row) => row.canonical);
}

export async function loadEvidence(pool: pg.Pool, from: number, through: number): Promise<{ leaves: EvidenceLeaf[]; artifacts: Map<string, Uint8Array> }> {
  const rows = await pool.query<{ position: number; fact_id: string; canonical: string; body_sha256: string; observation_id: string; content_sha256: string }>(
    `SELECT l.position, l.fact_id, l.canonical, l.body_sha256, f.observation_id, o.content_sha256
     FROM ledger_leaves l
     JOIN facts f ON f.id = l.fact_id
     JOIN observations o ON o.id = f.observation_id
     WHERE l.position BETWEEN $1 AND $2
     ORDER BY l.position`,
    [from, through],
  );
  const ids = [...new Set(rows.rows.map((row) => row.observation_id))];
  const artifacts = new Map<string, Uint8Array>();
  if (ids.length > 0) {
    const bytes = await pool.query<{ id: string; bytes: Buffer }>(
      `SELECT o.id, a.bytes
       FROM observations o
       JOIN artifacts a ON a.content_sha256 = o.content_sha256
       WHERE o.id = ANY($1::text[])`,
      [ids],
    );
    for (const row of bytes.rows) artifacts.set(row.id, new Uint8Array(row.bytes));
  }
  const leaves = rows.rows.map((row) => ({
    position: Number(row.position),
    factId: row.fact_id,
    canonical: row.canonical,
    bodySha256: row.body_sha256,
    observationId: row.observation_id,
    artifactSha256: row.content_sha256,
  }));
  return { leaves, artifacts };
}

export async function tipCheckpoint(pool: pg.Pool): Promise<{ size: number; root: string; seq: number; signature: SignatureRecord } | null> {
  const result = await pool.query<{ root: string; size: number; domain: string; sig: string; signer_pub: string; ledger_id: string }>(
    'SELECT root, size, domain, sig, signer_pub, ledger_id FROM checkpoints ORDER BY size DESC LIMIT 1',
  );
  const row = result.rows[0];
  if (!row) return null;
  const count = await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM checkpoints');
  return {
    size: Number(row.size),
    root: row.root,
    seq: count.rows[0]?.count ?? 1,
    signature: {
      domain: 'vfl-ledger-root-v1',
      ledgerId: row.ledger_id,
      schema: 'vfl-ledger-root-v1',
      bodySha256: row.root,
      sigHex: row.sig,
      signerPubHex: row.signer_pub,
    },
  };
}

export async function saveAdmission(pool: pg.Pool, admission: Admission): Promise<void> {
  await pool.query(
    `INSERT INTO admissions (id, ledger_id, from_position, through_position, status, previous_size, previous_root, previous_seq, root, checkpoint_json, witness_json, rejection, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, root = EXCLUDED.root, checkpoint_json = EXCLUDED.checkpoint_json, witness_json = EXCLUDED.witness_json, rejection = EXCLUDED.rejection, updated_at = EXCLUDED.updated_at`,
    [admission.id, admission.ledgerId, admission.fromPosition, admission.throughPosition, admission.status, admission.previousSize, admission.previousRoot, admission.previousSeq, admission.root, admission.checkpoint ? JSON.stringify(admission.checkpoint) : null, admission.witness ? JSON.stringify(admission.witness) : null, admission.rejection, new Date().toISOString()],
  );
}

export async function publishCheckpoint(pool: pg.Pool, checkpoint: Checkpoint, witness: WitnessStatement): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const id = `cp${checkpoint.root.slice(0, 22)}`;
    await client.query(
      `INSERT INTO checkpoints (id, ledger_id, root, size, domain, sig, signer_pub)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (root) DO NOTHING`,
      [id, checkpoint.ledgerId, checkpoint.root, checkpoint.size, checkpoint.signature.domain, checkpoint.signature.sigHex, checkpoint.signature.signerPubHex],
    );
    await client.query(
      `INSERT INTO witnesses (id, ledger_id, seq, size, root, sig, witness_pub)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (root) DO NOTHING`,
      [`w${witness.root.slice(0, 22)}`, witness.ledgerId, witness.seq, witness.size, witness.root, witness.sigHex, witness.witnessPubHex],
    );
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* already closed */ }
    throw error;
  } finally {
    client.release();
  }
}

export function admissionId(dataset: string, through: number): string {
  return `a${createHash('sha256').update(`${dataset}|${through}`).digest('hex').slice(0, 24)}`;
}
