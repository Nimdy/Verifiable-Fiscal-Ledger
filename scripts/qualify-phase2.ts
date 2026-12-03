// Retired. This file used to delete the operational container and replace its password file.
// It now refuses before any database command. Disposable qualification is test:pg and restore:check.

import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import {
  LOCAL_ANVIL_ACCOUNT,
  LOCAL_ANVIL_URL,
  LOCAL_CHAIN_ID,
  anchorMatches,
  chainId,
  evmRevert,
  evmSnapshot,
  rpc,
  sendCommitment,
  transactionInput,
  utf8DataHex,
} from '../src/anchor.ts';
import { ingestPhase2, mtsTableUrl } from '../src/phase2-ingest.ts';
import { sha256Hex } from '../src/merkle.ts';
import { loadExplorer, markAnchor, storeAnchor } from '../src/operations-db.ts';
import { observerBundle } from '../src/observer-evidence.ts';
import { migrate } from '../src/pg-ledger.ts';
import { refuseOperationalDestruction } from '../src/pg-safety.ts';
import { freshKey } from '../src/sign.ts';

const docker = '/mnt/c/Program Files/Docker/Docker/resources/bin/docker.exe';
const anvilBin = '/tmp/vfl-foundry/anvil';
const chrome = '/home/nimda/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const require = createRequire(import.meta.url);
const { chromium } = require('/tmp/vvp-pw/node_modules/playwright-core');

type Finding = { step: string; ok: boolean; detail: string };
const findings: Finding[] = [];

function note(step: string, ok: boolean, detail: string): void {
  findings.push({ step, ok, detail });
  console.log(`${ok ? 'ok' : 'FAIL'} ${step}: ${detail}`);
}

async function main(): Promise<void> {
  // Historical Phase II qualification removed this container. That path is retired.
  refuseOperationalDestruction('vfl-postgres');
}

function anchorRow(txHash: string, input: string, root: string, status: 'confirmed' | 'duplicate' | 'reorged' | 'rejected-root') {
  return {
    id: `a${txHash.replace(/^0x/, '').slice(0, 24)}`,
    chainId: LOCAL_CHAIN_ID,
    txHash,
    root,
    domain: 'vfl-anchor-v1',
    txInput: input,
    status,
    blockNumber: null,
  };
}

async function browse(publicPort: number, seminoleId: string, awardPath: string): Promise<Finding[]> {
  mkdirSync('evidence/browser', { recursive: true });
  const local: Finding[] = [];
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
  try {
    for (const viewport of [{ width: 1280, height: 800, label: 'desktop' }, { width: 390, height: 844, label: 'mobile' }]) {
      const page = await browser.newPage({ viewport });
      const errors: string[] = [];
      page.on('pageerror', (error: Error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${publicPort}/`, { waitUntil: 'domcontentloaded' });
      const overview = await page.locator('main').innerText();
      local.push({ step: `${viewport.label} overview`, ok: overview.includes('4500.00 USD') && overview.includes('not added together') && overview.includes('PostgreSQL'), detail: errors.join('; ') || 'harbor and reader text present' });
      await page.goto(`http://127.0.0.1:${publicPort}/flows?jurisdiction=us-federal&series=fytd:net-receipt:t4&role=`, { waitUntil: 'domcontentloaded' });
      const flows = await page.locator('main').innerText();
      local.push({ step: `${viewport.label} federal receipts`, ok: flows.includes('Total -- Individual Income Taxes') && flows.includes('Total -- Receipts') && flows.includes('not a sum of the category rows'), detail: flows.includes('Total -- Receipts') ? 'categories visible' : 'missing' });
      await page.screenshot({ path: `evidence/browser/phase2-${viewport.label}.png`, fullPage: false });
      await page.goto(`http://127.0.0.1:${publicPort}/flows?jurisdiction=us-fl-seminole-county&series=row-total&role=leaf`, { waitUntil: 'domcontentloaded' });
      const localGov = await page.locator('main').innerText();
      local.push({ step: `${viewport.label} seminole`, ok: localGov.includes('Seminole'), detail: localGov.includes('Seminole') ? 'county workspace visible' : 'missing' });
      await page.goto(`http://127.0.0.1:${publicPort}/facts/${seminoleId}`, { waitUntil: 'domcontentloaded' });
      const factText = await page.locator('main').innerText();
      local.push({ step: `${viewport.label} seminole fact`, ok: factText.includes('Ad Valorem Taxes') && factText.includes('232721050') && factText.includes('Canonical text'), detail: factText.includes('232721050') ? 'stored general-fund literal' : 'literal missing' });
      const awardDoc = await page.goto(`http://127.0.0.1:${publicPort}/awards/${encodeURIComponent(awardPath)}`, { waitUntil: 'domcontentloaded' });
      const awardText = await page.locator('main').innerText();
      local.push({ step: `${viewport.label} award drill-down`, ok: awardDoc?.status() === 200 && awardText.includes('No vendor payment') && awardText.includes('Transactions'), detail: awardText.slice(0, 160) });
      await page.goto(`http://127.0.0.1:${publicPort}/flows?jurisdiction=us-federal&view=relationships`, { waitUntil: 'domcontentloaded' });
      const graph = await page.locator('main').innerText();
      local.push({ step: `${viewport.label} no pooled-tax edge`, ok: /Documented edges from aggregate federal receipt lines to awards: 0/.test(graph), detail: 'relationship sentence checked' });
      await page.goto(`http://127.0.0.1:${publicPort}/expenditures`, { waitUntil: 'domcontentloaded' });
      const spent = await page.locator('main').innerText();
      local.push({ step: `${viewport.label} persisted journal`, ok: spent.includes('op-browser-1') && spent.includes('investigation-lead'), detail: spent.includes('investigation-lead') ? 'lead visible' : 'lead missing' });
      const box = await page.locator('nav a').first().boundingBox();
      local.push({ step: `${viewport.label} tap target`, ok: Boolean(box && box.height >= 44), detail: `height ${box?.height ?? 0}` });
      await page.close();
    }
  } finally {
    await browser.close();
  }
  for (const row of local) console.log(`${row.ok ? 'ok' : 'FAIL'} ${row.step}: ${row.detail}`);
  return local;
}

async function postJournal(port: number, key: string, reverses: string): Promise<string> {
  const body = new URLSearchParams({ memo: 'browser synthetic receipt', payee: 'synthetic-payee', amount: '25.00', appropriation: '10000.00', idempotencyKey: key, effectiveOn: '2026-12-01', reverses });
  const response = await fetch(`http://127.0.0.1:${port}/api/journals`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body });
  return response.text();
}

function startProcess(script: string, env: Record<string, string>): Promise<{ port: number; stop: () => Promise<void> }> {
  const childEnv = { ...process.env, ...env };
  delete childEnv.VFL_SIGNING_KEY;
  delete childEnv.VFL_DATABASE_URL;
  if (script.includes('public')) {
    delete childEnv.VFL_WRITER_URL;
    delete childEnv.VFL_INGEST_URL;
    delete childEnv.VFL_PROPOSER_KEY;
    delete childEnv.VFL_APPROVER_KEY;
  }
  const child = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', script], { env: childEnv, stdio: ['ignore', 'pipe', 'pipe'] });
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => reject(new Error(`${script} did not listen\n${buffer}`)), 120000);
    child.stdout?.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const match = buffer.match(/listening 127\.0\.0\.1:(\d+)/);
      if (!match) return;
      clearTimeout(timer);
      resolve({
        port: Number(match[1]),
        stop: () => new Promise((done) => {
          child.once('exit', () => done());
          child.kill('SIGTERM');
        }),
      });
    });
    child.stderr?.on('data', (chunk: Buffer) => { buffer += chunk.toString('utf8'); });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`${script} exited ${code}\n${buffer}`));
    });
  });
}

async function expectDenied(pool: pg.Pool, sql: string): Promise<void> {
  try {
    await pool.query(sql);
    note(`denied ${sql.slice(0, 40)}`, false, 'the statement was allowed');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'denied';
    note(`denied ${sql.slice(0, 40)}`, /permission denied/i.test(message), message.split('\n')[0] ?? 'denied');
  }
}

async function assertRejects(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  try {
    await promise;
    note('chain identity mismatch', false, 'a wrong chain id was accepted');
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    note('chain identity mismatch', pattern.test(message), message);
  }
}

async function oneId(pool: pg.Pool, sql: string): Promise<string> {
  const result = await pool.query<{ id: string }>(sql);
  const id = result.rows[0]?.id;
  if (!id) throw new Error(`no row for ${sql.slice(0, 80)}`);
  return id;
}

async function count(pool: pg.Pool, sql: string): Promise<number> {
  const result = await pool.query<{ count: number }>(sql);
  return result.rows[0]!.count;
}

function quiet(pool: pg.Pool): pg.Pool {
  pool.on('error', () => undefined);
  return pool;
}

async function createRole(client: pg.PoolClient, name: string, password: string): Promise<void> {
  const sql = await client.query<{ role: string }>('SELECT format(\'CREATE ROLE %I LOGIN PASSWORD %L\', $1::text, $2::text) AS role', [name, password]);
  await client.query(sql.rows[0]!.role);
}

async function waitReady(): Promise<void> {
  refuseOperationalDestruction('vfl-postgres');
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      execFileSync(docker, ['exec', 'vfl-postgres', 'pg_isready', '-U', 'vfl', '-d', 'vfl'], { stdio: 'ignore' });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error('postgres did not become ready');
}

async function waitForLogin(password: string): Promise<void> {
  refuseOperationalDestruction('vfl-postgres');
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const client = new pg.Client({ host: '127.0.0.1', port: 5436, user: 'vfl', password, database: 'vfl' });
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

async function waitForChain(): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      await chainId(LOCAL_ANVIL_URL);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  throw new Error('anvil did not answer');
}

async function waitForTx(txHash: string): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const receipt = await rpc(LOCAL_ANVIL_URL, 'eth_getTransactionReceipt', [txHash]);
    if (receipt) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('invalid-root transaction was not mined');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'qualification failed');
  process.exit(1);
});
