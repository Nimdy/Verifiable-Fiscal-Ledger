// Read-only custom-format dump of vfl-postgres.
// Does not remove the container, does not write a password file, and refuses to overwrite an existing dump.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { OPERATIONAL_CONTAINER } from '../src/pg-safety.ts';

const docker = '/mnt/c/Program Files/Docker/Docker/resources/bin/docker.exe';
const dumpPath = 'data/backups/vfl-operational-2026-12-03-after-sync.dump';
const remote = '/tmp/vfl-after-sync.dump';
const evidencePath = 'evidence/phase3/after-sync-backup.json';

if (existsSync(dumpPath)) throw new Error(`refusing to overwrite ${dumpPath}`);
const running = execFileSync(docker, ['ps', '--filter', `name=^${OPERATIONAL_CONTAINER}$`, '--format', '{{.Names}} {{.Ports}}'], { encoding: 'utf8' });
if (!running.includes(OPERATIONAL_CONTAINER) || !running.includes('127.0.0.1:5436')) {
  throw new Error('operational container is not bound to 127.0.0.1:5436');
}

function sql(query: string): string {
  return execFileSync(docker, ['exec', OPERATIONAL_CONTAINER, 'psql', '-U', 'vfl', '-d', 'vfl', '-tAc', query], { encoding: 'utf8' }).trim();
}

const before = {
  facts: Number(sql('SELECT count(*) FROM facts')),
  leaves: Number(sql('SELECT count(*) FROM ledger_leaves')),
  changeEvents: Number(sql('SELECT count(*) FROM change_events')),
};

execFileSync(docker, ['exec', OPERATIONAL_CONTAINER, 'pg_dump', '-U', 'vfl', '-d', 'vfl', '-Fc', '--no-owner', '--no-acl', '-f', remote], { stdio: 'ignore' });
mkdirSync('data/backups', { recursive: true });
execFileSync(docker, ['cp', `${OPERATIONAL_CONTAINER}:${remote}`, dumpPath], { stdio: 'ignore' });
execFileSync(docker, ['exec', OPERATIONAL_CONTAINER, 'rm', '-f', remote], { stdio: 'ignore' });

const dump = readFileSync(dumpPath);
const afterFacts = Number(sql('SELECT count(*) FROM facts'));
if (afterFacts !== before.facts) throw new Error('fact count changed during the read-only dump');
const still = execFileSync(docker, ['ps', '--filter', `name=^${OPERATIONAL_CONTAINER}$`, '--format', '{{.Names}}'], { encoding: 'utf8' });
if (!still.includes(OPERATIONAL_CONTAINER)) throw new Error('operational container disappeared during backup');

const manifest = {
  generatedAt: new Date().toISOString(),
  dump: dumpPath,
  sha256: createHash('sha256').update(dump).digest('hex'),
  bytes: dump.byteLength,
  format: 'pg_dump custom',
  container: OPERATIONAL_CONTAINER,
  bind: '127.0.0.1:5436',
  facts: before.facts,
  leaves: before.leaves,
  changeEvents: before.changeEvents,
  gitignored: true,
  doesNotReplace: 'data/backups/vfl-operational-2026-12-03.dump',
  note: 'Read-only dump after Monthly Treasury Statement tables 2 and 6 and the printed budget admission. The container was not removed. This file is not committed.',
};
mkdirSync('evidence/phase3', { recursive: true });
writeFileSync(evidencePath, JSON.stringify(manifest, null, 2));
console.log(`backup facts ${before.facts} leaves ${before.leaves} bytes ${dump.byteLength}`);
