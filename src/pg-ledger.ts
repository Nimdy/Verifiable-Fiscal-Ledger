// PostgreSQL persistence. The caller passes signatures. This module does not hold a signing key.
// The journal, the idempotency row, and the transparency leaf commit in one transaction.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { journalBytes, type JournalEntry } from './accounting.ts';
import { assertAuthority, type Operation, type Policy } from './authority.ts';
import { sha256Hex } from './merkle.ts';
import { verifySignature, type SignatureRecord } from './sign.ts';

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../db');

export async function migrate(client: pg.PoolClient): Promise<void> {
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  for (const version of ['001_init.sql', '002_reviews.sql', '003_operations.sql', '004_continuity.sql', '005_admissions.sql']) {
    const existing = await client.query('SELECT 1 FROM schema_migrations WHERE version = $1', [version]);
    if (existing.rowCount) continue;
    const sql = readFileSync(join(migrationsDir, version), 'utf8');
    await client.query('BEGIN');
    try {
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [version]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  }
}

export async function postJournal(pool: pg.Pool, input: {
  policy: Policy;
  idempotencyKey: string;
  entry: JournalEntry;
  proposal: SignatureRecord;
  acceptance: SignatureRecord;
}): Promise<{ status: 'created' | 'replay'; bodySha256: string; position: number }> {
  if (input.policy.ledgerId !== input.entry.ledgerId) throw new Error('policy ledger does not match the entry');
  const bytes = journalBytes(input.entry);
  const bodySha256 = sha256Hex(bytes);
  if (!verifySignature(input.proposal) || input.proposal.domain !== 'vfl-journal-entry-v1' || input.proposal.bodySha256 !== bodySha256) {
    throw new Error('journal proposal rejected');
  }
  if (!verifySignature(input.acceptance) || input.acceptance.domain !== 'vfl-acceptance-v1' || input.acceptance.bodySha256 !== bodySha256) {
    throw new Error('acceptance rejected');
  }
  assertAuthority(input.policy, input.proposal.signerPubHex, 'propose-journal', []);
  const approverAlso: Operation[] = input.acceptance.signerPubHex === input.proposal.signerPubHex ? ['propose-journal'] : [];
  assertAuthority(input.policy, input.acceptance.signerPubHex, 'approve-journal', approverAlso);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serializes appends. The writer role has INSERT and SELECT only, so it cannot take a table lock that requires UPDATE.
    await client.query('SELECT pg_advisory_xact_lock(84215045)');
    const prior = await client.query<{ body_sha256: string; journal_id: string }>('SELECT body_sha256, journal_id FROM idempotency WHERE idempotency_key = $1', [input.idempotencyKey]);
    if (prior.rowCount) {
      await client.query('ROLLBACK');
      if (prior.rows[0]?.body_sha256 !== bodySha256) throw new Error('idempotency key reused with a different payload');
      const found = await pool.query<{ position: number }>('SELECT position FROM log_leaves WHERE body_sha256 = $1', [bodySha256]);
      return { status: 'replay', bodySha256, position: Number(found.rows[0]?.position) };
    }
    const next = await client.query<{ position: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS position FROM log_leaves');
    const position = Number(next.rows[0]?.position);
    await client.query(
      'INSERT INTO idempotency (idempotency_key, body_sha256, journal_id) VALUES ($1, $2, $3)',
      [input.idempotencyKey, bodySha256, input.entry.id],
    );
    await client.query(
      `INSERT INTO journals (id, ledger_id, body_sha256, canonical, proposal_sig, proposal_pub, acceptance_sig, acceptance_pub)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [input.entry.id, input.entry.ledgerId, bodySha256, new TextDecoder().decode(bytes), input.proposal.sigHex, input.proposal.signerPubHex, input.acceptance.sigHex, input.acceptance.signerPubHex],
    );
    await client.query('INSERT INTO log_leaves (position, body_sha256, payload) VALUES ($1, $2, $3)', [position, bodySha256, bytes]);
    await client.query('COMMIT');
    return { status: 'created', bodySha256, position };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* the connection may already be dead */ }
    if (isUniqueViolation(error)) {
      const again = await pool.query<{ body_sha256: string }>('SELECT body_sha256 FROM idempotency WHERE idempotency_key = $1', [input.idempotencyKey]);
      if (again.rows[0]?.body_sha256 === bodySha256) {
        const found = await pool.query<{ position: number }>('SELECT position FROM log_leaves WHERE body_sha256 = $1', [bodySha256]);
        return { status: 'replay', bodySha256, position: Number(found.rows[0]?.position) };
      }
      if (again.rowCount) throw new Error('idempotency key reused with a different payload');
    }
    throw error;
  } finally {
    client.release();
  }
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === '23505';
}
