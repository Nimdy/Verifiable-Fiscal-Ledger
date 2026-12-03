// Apply continuity tables to the operational database and backfill the leaf log.
// Does not delete facts, does not remove vfl-postgres, and does not print the password.

import { readFileSync } from 'node:fs';
import pg from 'pg';
import { rootOf } from '../src/continuity.ts';
import { migrate } from '../src/pg-ledger.ts';

const env = readFileSync('/tmp/vfl-pg.env', 'utf8');
const password = env.match(/^POSTGRES_PASSWORD=(.*)$/m)?.[1];
if (!password) throw new Error('operational password file is unreadable');

const client = new pg.Client({ host: '127.0.0.1', port: 5436, user: 'vfl', password, database: 'vfl' });
await client.connect();
const before = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM facts');
await migrate(client);
await client.query('GRANT SELECT ON change_events, sync_cursors, sync_runs, alerts, watchlists, ledger_leaves TO vfl_reader');
await client.query('GRANT SELECT, INSERT ON change_events, sync_runs, alerts, watchlists, ledger_leaves TO vfl_writer');
await client.query('GRANT SELECT, INSERT, UPDATE ON sync_cursors TO vfl_writer');
await client.query('GRANT SELECT ON admissions, witnesses TO vfl_reader');
await client.query('GRANT SELECT ON observations, artifacts, facts, checkpoints, anchors TO vfl_reader');
await client.query('GRANT SELECT ON observations, artifacts, facts, checkpoints TO vfl_writer');
await client.query('GRANT SELECT, INSERT, UPDATE ON admissions TO vfl_writer');
await client.query('GRANT SELECT, INSERT ON witnesses TO vfl_writer');
const leaves = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM ledger_leaves');
if ((leaves.rows[0]?.count ?? 0) === 0) {
  await client.query(`INSERT INTO ledger_leaves (position, fact_id, canonical, body_sha256)
    SELECT row_number() OVER (ORDER BY id)::int, id, canonical, body_sha256 FROM facts`);
}
const after = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM facts');
const canonicals = await client.query<{ canonical: string }>('SELECT canonical FROM ledger_leaves ORDER BY position');
const checkpoint = await client.query<{ root: string; size: number }>('SELECT root, size FROM checkpoints ORDER BY size LIMIT 1');
const texts = canonicals.rows.map((row) => row.canonical);
const retained = checkpoint.rows[0];
const prefix = retained ? texts.slice(0, Number(retained.size)) : [];
const prefixMatches = Boolean(retained) && rootOf(prefix) === retained.root;
const fixture = await client.query<{ id: string; literal: string | null; natural_key: string; observation_id: string }>(
  `SELECT id, literal, natural_key, observation_id FROM facts WHERE jurisdiction_id = 'qualification-fixture' ORDER BY literal`,
);
if (fixture.rows.length >= 2) {
  const earlier = fixture.rows.find((row) => row.literal === '10.00');
  const later = fixture.rows.find((row) => row.literal === '10.50');
  if (earlier && later) {
    const id = `c${(await import('node:crypto')).createHash('sha256').update(`${earlier.natural_key}|${earlier.id}|${later.id}|revised|fixture`).digest('hex').slice(0, 24)}`;
    await client.query(
      `INSERT INTO change_events (id, kind, natural_key, old_fact_id, new_fact_id, old_literal, new_literal, difference_minor, effective_on, observed_at, period, observation_id, note)
       VALUES ($1, 'revised', $2, $3, $4, '10.00', '10.50', '50', '2026-12-01', $5, '2026-12-01', $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [id, earlier.natural_key, earlier.id, later.id, new Date().toISOString(), later.observation_id, 'Qualification fixture revision from literal 10.00 to 10.50. This is not a publisher revision, not a second execution, and not a fraud finding.'],
    );
  }
}
console.log(`facts ${before.rows[0]?.count} -> ${after.rows[0]?.count}; leaves ${texts.length}; retained checkpoint matches ${prefixMatches}`);
if (before.rows[0]?.count !== after.rows[0]?.count || !prefixMatches) process.exitCode = 1;
await client.end();
