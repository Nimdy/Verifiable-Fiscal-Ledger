import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import pg from 'pg';
import type { Policy } from '../src/authority.ts';
import { migrate, postJournal } from '../src/pg-ledger.ts';
import { exactAmount } from '../src/money.ts';
import { freshKey, signBody, signCommitment } from '../src/sign.ts';
import { journalBytes, type JournalEntry } from '../src/accounting.ts';
import { assertDisposableName } from '../src/pg-safety.ts';

const docker = '/mnt/c/Program Files/Docker/Docker/resources/bin/docker.exe';
const ledgerId = 'pg-lab';
const container = 'vfl-disposable-pg-test';
const volume = 'vfl-disposable-pg-test-data';
const port = 5437;
const envFile = '/tmp/vfl-pg-test.env';

test('postgres commits journals atomically and enforces least privilege', async () => {
  const superPassword = randomBytes(18).toString('hex');
  const writerPassword = randomBytes(18).toString('hex');
  const readerPassword = randomBytes(18).toString('hex');
  assertDisposableName(container);
  assertDisposableName(volume);
  writeFileSync(envFile, `POSTGRES_PASSWORD=${superPassword}\nPOSTGRES_USER=vfl\nPOSTGRES_DB=vfl\n`, { mode: 0o600 });
  chmodSync(envFile, 0o600);
  try { execFileSync(docker, ['rm', '-f', container], { stdio: 'ignore' }); } catch { /* no previous disposable container */ }
  try { execFileSync(docker, ['volume', 'rm', '-f', volume], { stdio: 'ignore' }); } catch { /* no previous disposable volume */ }
  execFileSync(docker, ['run', '-d', '--name', container, '--env-file', envFile, '-p', `127.0.0.1:${port}:5432`, '-v', `${volume}:/var/lib/postgresql/data`, 'postgres:16'], { stdio: 'ignore' });
  await waitReady();
  await waitForLogin(superPassword);

  const admin = quietPool(new pg.Pool({ host: '127.0.0.1', port, user: 'vfl', password: superPassword, database: 'vfl' }));
  let writer: pg.Pool | undefined;
  let reader: pg.Pool | undefined;
  try {
  const adminClient = await admin.connect();
  await migrate(adminClient);
  await createRole(adminClient, 'vfl_writer', writerPassword);
  await createRole(adminClient, 'vfl_reader', readerPassword);
  await adminClient.query('GRANT CONNECT ON DATABASE vfl TO vfl_writer, vfl_reader');
  await adminClient.query('GRANT USAGE ON SCHEMA public TO vfl_writer, vfl_reader');
  await adminClient.query('GRANT SELECT, INSERT ON journals, idempotency, log_leaves, reviews TO vfl_writer');
  await adminClient.query('GRANT SELECT ON journals, idempotency, log_leaves, reviews, schema_migrations TO vfl_reader');
  adminClient.release();

  const proposer = freshKey();
  const approver = freshKey();
  const policy: Policy = {
    schema: 'vfl-policy-v1',
    id: 'pg-policy',
    ledgerId,
    signers: [
      { publicKey: proposer.publicKey, operations: ['propose-journal'] },
      { publicKey: approver.publicKey, operations: ['approve-journal'] },
    ],
    separation: [['propose-journal', 'approve-journal']],
  };
  writer = quietPool(new pg.Pool({ host: '127.0.0.1', port, user: 'vfl_writer', password: writerPassword, database: 'vfl' }));
  const entry = sample('pg-1', '2500');
  const first = await postSigned(writer, policy, proposer.secretKey, approver.secretKey, 'pg-key-1', entry);
  const replay = await postSigned(writer, policy, proposer.secretKey, approver.secretKey, 'pg-key-1', entry);
  assert.equal(first.status, 'created');
  assert.equal(replay.status, 'replay');
  assert.equal(replay.position, first.position);
  await assert.rejects(postSigned(writer, policy, proposer.secretKey, approver.secretKey, 'pg-key-1', sample('pg-2', '2600')), /different payload/);
  const concurrent = await Promise.all([
    postSigned(writer, policy, proposer.secretKey, approver.secretKey, 'pg-key-2', sample('pg-3', '100')),
    postSigned(writer, policy, proposer.secretKey, approver.secretKey, 'pg-key-2', sample('pg-3', '100')),
  ]);
  assert.equal(concurrent.filter((row) => row.status === 'created').length, 1);
  assert.equal(concurrent.filter((row) => row.status === 'replay').length, 1);
  const leaves = await writer.query('SELECT count(*)::int AS count FROM log_leaves');
  assert.equal(leaves.rows[0].count, 2);

  const stranger = freshKey();
  await assert.rejects(postSigned(writer, policy, stranger.secretKey, approver.secretKey, 'pg-key-3', sample('pg-4', '100')), /not authorized/);
  const absent = await writer.query('SELECT count(*)::int AS count FROM journals WHERE id = $1', ['pg-4']);
  assert.equal(absent.rows[0].count, 0);

  const dropped = await writer.connect();
  await dropped.query('BEGIN');
  await dropped.query(`INSERT INTO journals (id, ledger_id, body_sha256, canonical, proposal_sig, proposal_pub, acceptance_sig, acceptance_pub)
    VALUES ('rolled-back', 'pg-lab', $1, '{}', $2, $3, $2, $3)`, ['11'.repeat(32), '22'.repeat(64), '33'.repeat(32)]);
  dropped.release(true);
  const rolled = await writer.query('SELECT count(*)::int AS count FROM journals WHERE id = $1', ['rolled-back']);
  assert.equal(rolled.rows[0].count, 0);

  reader = quietPool(new pg.Pool({ host: '127.0.0.1', port, user: 'vfl_reader', password: readerPassword, database: 'vfl' }));
  const visible = await reader.query('SELECT count(*)::int AS count FROM journals');
  assert.equal(visible.rows[0].count, 2);
  await assert.rejects(reader.query(`INSERT INTO journals (id, ledger_id, body_sha256, canonical, proposal_sig, proposal_pub, acceptance_sig, acceptance_pub) VALUES ('nope', 'pg-lab', 'aa', '{}', 'bb', 'cc', 'bb', 'cc')`));
  await assert.rejects(writer.query(`UPDATE journals SET canonical = '{}' WHERE id = 'pg-1'`));
  await assert.rejects(writer.query(`DELETE FROM journals WHERE id = 'pg-1'`));
  const wrong = new pg.Client({ host: '127.0.0.1', port, user: 'vfl_writer', password: 'wrong-password', database: 'vfl' });
  wrong.on('error', () => undefined);
  await assert.rejects(wrong.connect());
  await wrong.end().catch(() => undefined);

  await holdAndKill(writerPassword);
  const killed = await writer.query(`SELECT count(*)::int AS count FROM journals WHERE id = 'killed-row'`);
  assert.equal(killed.rows[0].count, 0);

  execFileSync(docker, ['restart', container], { stdio: 'ignore' });
  await waitReady();
  await waitForLogin(superPassword);
  const afterRestart = await queryCount(writer, 'SELECT count(*)::int AS count FROM journals');
  assert.equal(afterRestart, 2);

  const dump = execFileSync(docker, ['exec', container, 'pg_dump', '-U', 'vfl', '-d', 'vfl', '--no-owner'], { encoding: 'utf8' });
  assert.equal(dump.includes(Buffer.from(proposer.secretKey).toString('hex')), false);
  assert.equal(dump.includes('killed-row'), false);
  execFileSync(docker, ['exec', container, 'psql', '-U', 'vfl', '-d', 'postgres', '-c', 'DROP DATABASE IF EXISTS vfl_restore']);
  execFileSync(docker, ['exec', container, 'psql', '-U', 'vfl', '-d', 'postgres', '-c', 'CREATE DATABASE vfl_restore']);
  execFileSync(docker, ['exec', '-i', container, 'psql', '-U', 'vfl', '-d', 'vfl_restore'], { input: dump, stdio: ['pipe', 'ignore', 'ignore'] });
  const restored = await admin.query('SELECT count(*)::int AS count FROM journals');
  const restoreClient = new pg.Client({ host: '127.0.0.1', port, user: 'vfl', password: superPassword, database: 'vfl_restore' });
  await restoreClient.connect();
  const restoreCount = await restoreClient.query('SELECT count(*)::int AS count FROM journals');
  assert.equal(restoreCount.rows[0].count, restored.rows[0].count);
  await restoreClient.end();

  console.log('postgres qualification passed');
  } finally {
    await writer?.end();
    await reader?.end();
    await admin.end();
    assertDisposableName(container);
    assertDisposableName(volume);
    try { execFileSync(docker, ['rm', '-f', container], { stdio: 'ignore' }); } catch { /* disposable container already gone */ }
    try { execFileSync(docker, ['volume', 'rm', '-f', volume], { stdio: 'ignore' }); } catch { /* disposable volume already gone */ }
  }
});

async function postSigned(pool: pg.Pool, policy: Policy, proposer: Uint8Array, approver: Uint8Array, key: string, entry: JournalEntry) {
  const bytes = journalBytes(entry);
  const proposal = signBody('vfl-journal-entry-v1', ledgerId, 'vfl-journal-v1', bytes, proposer);
  const acceptance = signCommitment('vfl-acceptance-v1', ledgerId, 'vfl-acceptance-v1', proposal.bodySha256, approver);
  return postJournal(pool, { policy, idempotencyKey: key, entry, proposal, acceptance });
}

function sample(id: string, minor: string): JournalEntry {
  const amount = exactAmount('USD', 2, minor);
  return {
    schema: 'vfl-journal-v1',
    id,
    ledgerId,
    jurisdictionId: 'pg-city',
    effectiveOn: '2026-06-01',
    recordedAt: '2026-06-02',
    policyId: 'pg-policy',
    corrects: null,
    reverses: null,
    memo: 'postgres qualification',
    postings: [
      { accountId: 'cash', fundId: 'general', side: 'debit', amount },
      { accountId: 'revenue', fundId: 'general', side: 'credit', amount },
    ],
  };
}

function quietPool(pool: pg.Pool): pg.Pool {
  pool.on('error', () => undefined);
  return pool;
}

async function createRole(client: pg.PoolClient, name: string, password: string): Promise<void> {
  const sql = await client.query<{ role: string }>('SELECT format(\'CREATE ROLE %I LOGIN PASSWORD %L\', $1::text, $2::text) AS role', [name, password]);
  await client.query(sql.rows[0]!.role);
}

async function waitForLogin(password: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const client = new pg.Client({ host: '127.0.0.1', port, user: 'vfl', password, database: 'vfl' });
    try {
      await client.connect();
      await client.end();
      return;
    } catch {
      await client.end().catch(() => undefined);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error('postgres login did not succeed');
}

async function queryCount(pool: pg.Pool, sql: string): Promise<number> {
  let last: unknown;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      const result = await pool.query<{ count: number }>(sql);
      return result.rows[0]!.count;
    } catch (error) {
      last = error;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  throw last;
}

async function waitReady(): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      execFileSync(docker, ['exec', container, 'pg_isready', '-U', 'vfl', '-d', 'vfl'], { stdio: 'ignore' });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error('postgres did not become ready');
}

function holdAndKill(writerPassword: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/pg-hold.mjs'], {
      cwd: process.cwd(),
      env: { ...process.env, VFL_WRITER_URL: `postgres://vfl_writer:${encodeURIComponent(writerPassword)}@127.0.0.1:${port}/vfl` },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('hold process did not reach the open transaction'));
    }, 10000);
    child.stdout?.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
      if (output.includes('HOLDING')) {
        clearTimeout(timer);
        child.kill('SIGKILL');
      }
    });
    child.on('exit', () => resolve());
    child.on('error', reject);
  });
}
