// Start, stop, or restart the public reader on 127.0.0.1:8890.
// A healthy listener is deployed only when its health revision is the candidate git revision.
// This script signals only a process whose command line is this repository's public server.

import { execFileSync, spawn } from 'node:child_process';
import { closeSync, openSync, readFileSync } from 'node:fs';

const repo = '/home/nimda/projects/Verifiable-Fiscal-Ledger';
const port = 8890;
const command = process.argv[2] ?? 'status';
const revision = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (!/^[0-9a-f]{40}$/.test(revision)) throw new Error('candidate revision is not a git hash');

if (command === 'status') {
  const health = await readHealth();
  console.log(JSON.stringify({ listening: Boolean(listener()), revision: health?.revision ?? null, candidate: revision, deployed: health?.revision === revision }));
} else if (command === 'stop') {
  stopListener();
  console.log('stopped');
} else if (command === 'start' || command === 'restart') {
  const current = await readHealth();
  if (command === 'start' && current?.revision === revision && current.signerKeyLoaded === false && current.databaseRole === 'reader') {
    console.log(`already-deployed ${revision}`);
  } else {
    if (listener()) stopListener();
    startListener();
    const health = await waitForRevision(revision);
    console.log(`deployed ${health.revision} role ${health.databaseRole}`);
  }
} else {
  throw new Error('use status, start, stop, or restart');
}

function listener(): { pid: number; command: string } | null {
  const text = execFileSync('ss', ['-ltnp'], { encoding: 'utf8' });
  const line = text.split('\n').find((row) => row.includes(`127.0.0.1:${port}`));
  const match = line?.match(/pid=(\d+)/);
  if (!match) return null;
  const pid = Number(match[1]);
  const commandText = execFileSync('ps', ['-o', 'cmd=', '-p', String(pid)], { encoding: 'utf8' });
  if (!commandText.includes('Verifiable-Fiscal-Ledger') || !commandText.includes('public-server.ts')) {
    throw new Error(`port ${port} is not the fiscal public server`);
  }
  return { pid, command: commandText.trim() };
}

function stopListener(): void {
  const current = listener();
  if (!current) return;
  process.kill(current.pid, 'SIGTERM');
  const parent = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(current.pid)], { encoding: 'utf8' }).trim());
  if (Number.isFinite(parent) && parent > 1) {
    const parentCmd = execFileSync('ps', ['-o', 'cmd=', '-p', String(parent)], { encoding: 'utf8' });
    if (parentCmd.includes('Verifiable-Fiscal-Ledger') && parentCmd.includes('public-server.ts')) process.kill(parent, 'SIGTERM');
  }
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (!execFileSync('ss', ['-ltn'], { encoding: 'utf8' }).includes(`127.0.0.1:${port}`)) return;
    execFileSync('sleep', ['0.2']);
  }
  throw new Error('the fiscal reader did not release port 8890');
}

function startListener(): void {
  const readerUrl = readFileSync('/tmp/vfl-reader.url', 'utf8').trim();
  if (!/\/\/vfl_reader:/i.test(readerUrl)) throw new Error('the public reader URL is not the vfl_reader role');
  const log = openSync('/tmp/vfl-public.log', 'a');
  const child = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/public-server.ts'], {
    cwd: repo,
    detached: true,
    stdio: ['ignore', log, log],
    env: {
      PATH: process.env.PATH,
      HOME: process.env.HOME,
      NVM_DIR: process.env.NVM_DIR,
      VFL_DATA: '/tmp/vfl-public-empty',
      VFL_PORT: String(port),
      VFL_READER_URL: readerUrl,
      VFL_REVISION: revision,
    },
  });
  child.unref();
  closeSync(log);
}

async function waitForRevision(expected: string): Promise<{ revision: string; databaseRole: string; signerKeyLoaded: boolean }> {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    const health = await readHealth();
    if (health?.revision === expected && health.databaseRole === 'reader' && health.signerKeyLoaded === false) return health;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('the restarted reader did not report the candidate revision');
}

async function readHealth(): Promise<{ revision?: string; databaseRole?: string; signerKeyLoaded?: boolean } | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    if (!response.ok) return null;
    return await response.json() as { revision?: string; databaseRole?: string; signerKeyLoaded?: boolean };
  } catch {
    return null;
  }
}
