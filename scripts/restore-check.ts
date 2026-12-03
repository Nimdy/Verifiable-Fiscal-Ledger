// Restore the operational backup into a disposable database.
// This script does not remove vfl-postgres and does not replace /tmp/vfl-pg.env.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { assertDisposableName } from '../src/pg-safety.ts';

const docker = '/mnt/c/Program Files/Docker/Docker/resources/bin/docker.exe';
const container = 'vfl-disposable-restore';
const volume = 'vfl-disposable-restore-data';
const port = 5438;
const envFile = '/tmp/vfl-restore.env';
const manifestFlag = process.argv.indexOf('--manifest');
const manifest = manifestFlag >= 0
  ? JSON.parse(readFileSync(process.argv[manifestFlag + 1] ?? '', 'utf8')) as {
      dump: string; sha256: string; bytes: number; facts: number; leaves?: number;
    }
  : null;
const dumpPath = manifest?.dump ?? 'data/backups/vfl-operational-2026-12-03.dump';
const expectedSha = manifest?.sha256 ?? '69e425971a7d82670573606563c5972d72d352908b9871f5aec760edfd9d66a4';
const expectedBytes = manifest?.bytes ?? 9946968;
const expectedFacts = manifest?.facts ?? 44511;
const expectedLeaves = manifest?.leaves ?? null;
const evidenceFlag = process.argv.indexOf('--evidence');
const evidencePath = evidenceFlag >= 0
  ? (process.argv[evidenceFlag + 1] ?? '')
  : manifest ? 'evidence/phase3/after-sync-restore.json' : 'evidence/phase3/restore-qualification.json';
if (!evidencePath.startsWith('evidence/')) throw new Error('restore evidence stays under evidence/');

assertDisposableName(container);
assertDisposableName(volume);
if (port === 5436) throw new Error('restore port collided with the operational database');

const dump = readFileSync(dumpPath);
const sha = createHash('sha256').update(dump).digest('hex');
if (sha !== expectedSha || dump.byteLength !== expectedBytes) {
  throw new Error(`backup bytes do not match the recorded manifest (${dump.byteLength} bytes)`);
}

const password = randomBytes(18).toString('hex');
writeFileSync(envFile, `POSTGRES_PASSWORD=${password}\nPOSTGRES_USER=vfl\nPOSTGRES_DB=vfl\n`, { mode: 0o600 });
chmodSync(envFile, 0o600);

function disposable(args: string[], input?: Buffer): void {
  assertDisposableName(container);
  execFileSync(docker, args, input ? { input, stdio: ['pipe', 'ignore', 'pipe'] } : { stdio: 'ignore' });
}

disposable(['rm', '-f', container]);
disposable(['volume', 'rm', '-f', volume]);
disposable(['run', '-d', '--name', container, '--env-file', envFile, '-p', `127.0.0.1:${port}:5432`, '-v', `${volume}:/var/lib/postgresql/data`, 'postgres:16']);

try {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      execFileSync(docker, ['exec', container, 'pg_isready', '-U', 'vfl', '-d', 'vfl'], { stdio: 'ignore' });
      break;
    } catch {
      if (attempt === 39) throw new Error('disposable restore database did not become ready');
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  execFileSync(docker, ['cp', dumpPath, `${container}:/tmp/vfl-restore.dump`], { stdio: 'ignore' });
  try {
    execFileSync(docker, ['exec', container, 'pg_restore', '--no-owner', '--no-acl', '--exit-on-error', '-U', 'vfl', '-d', 'vfl', '/tmp/vfl-restore.dump'], { stdio: 'pipe' });
  } catch (error) {
    const stderr = error instanceof Error && 'stderr' in error ? String((error as { stderr?: Buffer }).stderr ?? '') : '';
    if (!/already exists/.test(stderr)) throw error;
  }
  const client = new pg.Client({ host: '127.0.0.1', port, user: 'vfl', password, database: 'vfl' });
  await client.connect();
  const facts = await client.query<{ count: number }>('SELECT count(*)::int AS count FROM facts');
  const leafCount = expectedLeaves === null ? null : (await client.query<{ count: number }>('SELECT count(*)::int AS count FROM ledger_leaves')).rows[0]?.count ?? null;
  const journals = await client.query<{ id: string }>('SELECT id FROM journals ORDER BY id');
  const anchors = await client.query<{ status: string }>('SELECT status FROM anchors ORDER BY status');
  const jurisdictions = await client.query<{ jurisdiction_id: string; count: number }>('SELECT jurisdiction_id, count(*)::int AS count FROM facts GROUP BY 1 ORDER BY 1');
  await client.end();
  const journalIds = journals.rows.map((row) => row.id);
  const anchorStatuses = anchors.rows.map((row) => row.status);
  const ok = facts.rows[0]?.count === expectedFacts
    && (expectedLeaves === null || leafCount === expectedLeaves)
    && ['op-browser-1', 'op-browser-2', 'op-browser-3'].every((id) => journalIds.includes(id))
    && ['confirmed', 'duplicate', 'rejected-root', 'reorged'].every((status) => anchorStatuses.includes(status));
  mkdirSync('evidence/phase3', { recursive: true });
  writeFileSync(evidencePath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    dump: dumpPath,
    sha256: sha,
    bytes: dump.byteLength,
    restoredFacts: facts.rows[0]?.count,
    expectedFacts,
    restoredLeaves: leafCount,
    expectedLeaves,
    journals: journalIds,
    anchors: anchorStatuses,
    jurisdictions: jurisdictions.rows,
    operationalContainerUntouched: true,
    ok,
  }, null, 2));
  console.log(`restore facts ${facts.rows[0]?.count} leaves ${leafCount ?? 'n/a'} ok ${ok}`);
  if (!ok) process.exitCode = 1;
} finally {
  assertDisposableName(container);
  assertDisposableName(volume);
  try { execFileSync(docker, ['rm', '-f', container], { stdio: 'ignore' }); } catch { /* disposable */ }
  try { execFileSync(docker, ['volume', 'rm', '-f', volume], { stdio: 'ignore' }); } catch { /* disposable */ }
  const running = execFileSync(docker, ['ps', '--filter', 'name=^vfl-postgres$', '--format', '{{.Names}}'], { encoding: 'utf8' });
  if (!running.includes('vfl-postgres')) {
    console.error('operational container is not running after the disposable restore');
    process.exitCode = 1;
  }
}
