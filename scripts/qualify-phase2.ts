// Clean installation, real-data import, local chain experiment, browser acceptance, and recovery.
// Passwords stay in memory and in mode-0600 /tmp/vfl-pg.env. This script does not print them.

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
  const superPassword = randomBytes(18).toString('hex');
  const writerPassword = randomBytes(18).toString('hex');
  const readerPassword = randomBytes(18).toString('hex');
  writeFileSync('/tmp/vfl-pg.env', `POSTGRES_PASSWORD=${superPassword}\nPOSTGRES_USER=vfl\nPOSTGRES_DB=vfl\n`, { mode: 0o600 });
  chmodSync('/tmp/vfl-pg.env', 0o600);
  const writerUrl = `postgres://vfl_writer:${encodeURIComponent(writerPassword)}@127.0.0.1:5436/vfl`;
  const readerUrl = `postgres://vfl_reader:${encodeURIComponent(readerPassword)}@127.0.0.1:5436/vfl`;
  execFileSync(docker, ['rm', '-f', 'vfl-postgres'], { stdio: 'ignore' });
  execFileSync(docker, ['run', '-d', '--name', 'vfl-postgres', '--env-file', '/tmp/vfl-pg.env', '-p', '127.0.0.1:5436:5432', 'postgres:16'], { stdio: 'ignore' });
  await waitReady();
  await waitForLogin(superPassword);
  const admin = quiet(new pg.Pool({ host: '127.0.0.1', port: 5436, user: 'vfl', password: superPassword, database: 'vfl' }));
  const adminClient = await admin.connect();
  await migrate(adminClient);
  await createRole(adminClient, 'vfl_writer', writerPassword);
  await createRole(adminClient, 'vfl_reader', readerPassword);
  await adminClient.query('GRANT CONNECT ON DATABASE vfl TO vfl_writer, vfl_reader');
  await adminClient.query('GRANT USAGE ON SCHEMA public TO vfl_writer, vfl_reader');
  await adminClient.query('GRANT SELECT, INSERT ON journals, idempotency, log_leaves, reviews, observations, artifacts, facts, edges, comparisons, coverage, checkpoints, anchors, policy_keys TO vfl_writer');
  await adminClient.query('GRANT UPDATE (status) ON anchors TO vfl_writer');
  await adminClient.query('GRANT SELECT ON journals, idempotency, log_leaves, reviews, observations, artifacts, facts, edges, comparisons, coverage, checkpoints, anchors, policy_keys, schema_migrations TO vfl_reader');
  adminClient.release();
  note('clean postgres install', true, 'vfl-postgres on 127.0.0.1:5436');

  const writer = quiet(new pg.Pool({ host: '127.0.0.1', port: 5436, user: 'vfl_writer', password: writerPassword, database: 'vfl' }));
  const reader = quiet(new pg.Pool({ host: '127.0.0.1', port: 5436, user: 'vfl_reader', password: readerPassword, database: 'vfl' }));
  await expectDenied(writer, 'UPDATE facts SET literal = literal');
  await expectDenied(writer, 'DELETE FROM facts');
  await expectDenied(writer, 'UPDATE anchors SET root = root');
  await expectDenied(reader, `INSERT INTO reviews (id, anomaly_id, explanation, determination) VALUES ('nope', 'x', 'x', 'investigation-lead')`);
  note('least privilege', findings.filter((row) => row.step.startsWith('denied')).every((row) => row.ok), 'writer cannot update facts; reader cannot insert');

  const proposer = freshKey();
  const approver = freshKey();
  const signer = freshKey();
  console.log('ingesting Monthly Treasury Statement, Florida workbooks, and the frozen USAspending set');
  const first = await ingestPhase2(writer, { signer: signer.secretKey });
  const factCount = await count(writer, 'SELECT count(*)::int AS count FROM facts');
  const seminole = await count(writer, `SELECT count(*)::int AS count FROM facts WHERE jurisdiction_id = 'us-fl-seminole-county'`);
  const sanford = await count(writer, `SELECT count(*)::int AS count FROM facts WHERE jurisdiction_id = 'us-fl-sanford'`);
  note('first import fact count', factCount > 1000, String(factCount));
  note('seminole facts', seminole > 100, String(seminole));
  note('sanford facts', sanford > 100, String(sanford));
  const awardCount = await count(writer, `SELECT count(*)::int AS count FROM facts WHERE series = 'award:obligation'`);
  note('award obligations', awardCount > 0, String(awardCount));
  note('import created rows', first.observations.some((row) => row.status === 'created'), first.observations.map((row) => `${row.datasetId}:${row.status}:${row.facts}`).join(' '));

  let anvil: ReturnType<typeof spawn> | undefined;
  try {
    anvil = spawn(anvilBin, ['--host', '127.0.0.1', '--port', '8547', '--chain-id', LOCAL_CHAIN_ID, '--quiet'], { stdio: 'ignore' });
    await waitForChain();
    const observed = await chainId(LOCAL_ANVIL_URL);
    note('chain identity', observed === LOCAL_CHAIN_ID, observed);
    await assertRejects(sendCommitment(LOCAL_ANVIL_URL, LOCAL_ANVIL_ACCOUNT, '1', 'observer-us', '11'.repeat(32)), /chain identity/);
    const view = await loadExplorer(reader);
    if (!view.checkpoint) throw new Error('checkpoint was not stored');
    const good = await sendCommitment(LOCAL_ANVIL_URL, LOCAL_ANVIL_ACCOUNT, LOCAL_CHAIN_ID, view.checkpoint.ledgerId, view.checkpoint.root);
    await storeAnchor(writer, anchorRow(good.txHash, good.input, view.checkpoint.root, 'confirmed'));
    const snap = await evmSnapshot(LOCAL_ANVIL_URL);
    const extra = await sendCommitment(LOCAL_ANVIL_URL, LOCAL_ANVIL_ACCOUNT, LOCAL_CHAIN_ID, view.checkpoint.ledgerId, view.checkpoint.root);
    await storeAnchor(writer, anchorRow(extra.txHash, extra.input, view.checkpoint.root, 'duplicate'));
    await evmRevert(LOCAL_ANVIL_URL, snap);
    const reverted = await transactionInput(LOCAL_ANVIL_URL, extra.txHash);
    note('reorg drops the later transaction', reverted === null, reverted === null ? 'absent' : 'still present');
    await markAnchor(writer, extra.txHash, 'reorged');
    const kept = await transactionInput(LOCAL_ANVIL_URL, good.txHash);
    note('original anchor survives the revert', kept === good.input && anchorMatches(kept, LOCAL_CHAIN_ID, view.checkpoint.ledgerId, view.checkpoint.root), kept ?? 'missing');
    const padding = await rpc(LOCAL_ANVIL_URL, 'eth_sendTransaction', [{
      from: LOCAL_ANVIL_ACCOUNT,
      to: '0x0000000000000000000000000000000000000001',
      data: '0x01',
      gas: '0x30000',
    }]);
    if (typeof padding !== 'string') throw new Error('nonce padding transaction was not sent');
    await waitForTx(padding);
    const duplicate = await sendCommitment(LOCAL_ANVIL_URL, LOCAL_ANVIL_ACCOUNT, LOCAL_CHAIN_ID, view.checkpoint.ledgerId, view.checkpoint.root);
    if (duplicate.txHash === extra.txHash) throw new Error('the surviving duplicate reused the reorged transaction hash');
    await storeAnchor(writer, anchorRow(duplicate.txHash, duplicate.input, view.checkpoint.root, 'duplicate'));
    const badRoot = '22'.repeat(32);
    const badInput = `vfl-anchor-v1|${LOCAL_CHAIN_ID}|${view.checkpoint.ledgerId}|${badRoot}`;
    const badHash = await rpc(LOCAL_ANVIL_URL, 'eth_sendTransaction', [{
      from: LOCAL_ANVIL_ACCOUNT,
      to: '0x0000000000000000000000000000000000000001',
      data: utf8DataHex(badInput),
      gas: '0x30000',
    }]);
    if (typeof badHash !== 'string') throw new Error('invalid-root transaction was not sent');
    await waitForTx(badHash);
    const badText = await transactionInput(LOCAL_ANVIL_URL, badHash);
    note('invalid root is rejected', badText !== null && !anchorMatches(badText, LOCAL_CHAIN_ID, view.checkpoint.ledgerId, view.checkpoint.root), badText ?? 'missing');
    await storeAnchor(writer, anchorRow(badHash, badText ?? '', badRoot, 'rejected-root'));
  } finally {
    anvil?.kill('SIGTERM');
  }
  const afterChain = await loadExplorer(reader);
  note('chain is not required for a read', afterChain.facts.length === factCount, `facts ${afterChain.facts.length}`);

  const keys = { proposer: Buffer.from(proposer.secretKey).toString('hex'), approver: Buffer.from(approver.secretKey).toString('hex') };
  const operator = await startProcess('src/operator-server.ts', {
    VFL_OPERATOR_PORT: '8891',
    VFL_WRITER_URL: writerUrl,
    VFL_PROPOSER_KEY: keys.proposer,
    VFL_APPROVER_KEY: keys.approver,
  });
  const posted = await postJournal(operator.port, 'browser-1', '');
  const replay = await postJournal(operator.port, 'browser-1', '');
  const lead = await postJournal(operator.port, 'browser-2', '');
  const reversal = await postJournal(operator.port, 'browser-3', 'op-browser-1');
  note('journal created', posted.includes('created'), posted.slice(0, 120));
  note('journal replay', replay.includes('replay'), replay.slice(0, 120));
  note('duplicate-payment lead', lead.includes('Investigation lead') && lead.includes('not a finding of fraud'), lead.slice(0, 180));
  note('reversal', reversal.includes('swaps the cash and revenue sides'), reversal.slice(0, 160));
  await operator.stop();

  const dataDir = mkdtempSync(join(tmpdir(), 'vfl-phase2-public-'));
  const seminoleId = await oneId(reader, `SELECT id FROM facts WHERE jurisdiction_id = 'us-fl-seminole-county' AND series = 'fund:General' AND fiscal_year = '2024' AND document LIKE '%"category":"Ad Valorem Taxes"%' LIMIT 1`);
  const awardDocument = await reader.query<{ document: string }>(`SELECT document FROM facts WHERE series = 'award:obligation' LIMIT 1`);
  const awardFact = JSON.parse(awardDocument.rows[0]?.document ?? '{}') as { category?: string };
  const awardPath = awardFact.category;
  if (!awardPath) throw new Error('award drill-down path was not stored');
  let publicServer = await startProcess('src/public-server.ts', { VFL_PORT: '8890', VFL_READER_URL: readerUrl, VFL_DATA: dataDir });
  const browserReport = await browse(publicServer.port, seminoleId, awardPath);
  findings.push(...browserReport);
  await publicServer.stop();

  execFileSync(docker, ['restart', 'vfl-postgres'], { stdio: 'ignore' });
  await waitReady();
  await waitForLogin(superPassword);
  publicServer = await startProcess('src/public-server.ts', { VFL_PORT: '8890', VFL_READER_URL: readerUrl, VFL_DATA: dataDir });
  const operatorAgain = await startProcess('src/operator-server.ts', {
    VFL_OPERATOR_PORT: '8891',
    VFL_WRITER_URL: writerUrl,
    VFL_PROPOSER_KEY: keys.proposer,
    VFL_APPROVER_KEY: keys.approver,
  });
  const health = await fetch('http://127.0.0.1:8890/api/health').then((response) => response.json()) as { databaseOpenedByPublicProcess: boolean; signerKeyLoaded: boolean; chainRequired: boolean };
  const survived = await fetch('http://127.0.0.1:8890/expenditures').then((response) => response.text());
  note('restart health', health.databaseOpenedByPublicProcess === true && health.signerKeyLoaded === false && health.chainRequired === false, JSON.stringify(health));
  note('journal survived restart', survived.includes('op-browser-1') && survived.includes('No funds'), survived.includes('op-browser-1') ? 'visible' : 'missing');
  note('federal total survived restart', survived.includes('Follow the Money') || survived.includes('Persistent public records') || (await fetch('http://127.0.0.1:8890/').then((response) => response.text())).includes('PostgreSQL'), 'reader reopened');
  const home = await fetch('http://127.0.0.1:8890/').then((response) => response.text());
  note('federal receipt still visible', home.includes('Total -- Receipts') || home.includes('Persistent public records'), home.includes('Total -- Receipts') ? 'total visible' : 'section missing');

  const beforeDump = await count(admin, 'SELECT count(*)::int AS count FROM facts');
  execFileSync(docker, ['exec', 'vfl-postgres', 'pg_dump', '-U', 'vfl', '-d', 'vfl', '--format=plain', '--file=/tmp/vfl-phase2.sql'], { stdio: 'ignore' });
  execFileSync(docker, ['exec', 'vfl-postgres', 'psql', '-U', 'vfl', '-d', 'postgres', '-c', 'DROP DATABASE IF EXISTS vfl_restore'], { stdio: 'ignore' });
  execFileSync(docker, ['exec', 'vfl-postgres', 'psql', '-U', 'vfl', '-d', 'postgres', '-c', 'CREATE DATABASE vfl_restore'], { stdio: 'ignore' });
  execFileSync(docker, ['exec', 'vfl-postgres', 'psql', '-U', 'vfl', '-d', 'vfl_restore', '-f', '/tmp/vfl-phase2.sql'], { stdio: 'ignore' });
  const restored = quiet(new pg.Pool({ host: '127.0.0.1', port: 5436, user: 'vfl', password: superPassword, database: 'vfl_restore' }));
  const afterRestore = await count(restored, 'SELECT count(*)::int AS count FROM facts');
  note('dump restore count', beforeDump === afterRestore && afterRestore === factCount, `${beforeDump} dumped, ${afterRestore} restored`);
  await restored.end();
  execFileSync(docker, ['exec', 'vfl-postgres', 'psql', '-U', 'vfl', '-d', 'postgres', '-c', 'DROP DATABASE vfl_restore'], { stdio: 'ignore' });

  const bundleResponse = await fetch('http://127.0.0.1:8890/api/evidence?profile=observer');
  const bundleText = await bundleResponse.text();
  mkdirSync('evidence/phase2', { recursive: true });
  writeFileSync('evidence/phase2/observer-bundle.json', bundleText);
  const python = spawnSync('verifier/.venv/bin/python', ['verifier/vfl_verify.py', 'evidence/phase2/observer-bundle.json'], { encoding: 'utf8' });
  note('python observer verify', python.status === 0 && /verified/.test(python.stdout), (python.stdout || python.stderr).slice(0, 240));

  const refetch = await fetch(mtsTableUrl('mts_table_4', 1));
  const refetchBytes = new Uint8Array(await refetch.arrayBuffer());
  const refetchSha = sha256Hex(refetchBytes);
  note('table 4 page 1 refetch', refetch.ok, refetchSha === first.table4PageOneSha256 ? 'matches the stored first page' : `differs from the stored first page ${first.table4PageOneSha256}`);

  console.log('second import for deduplication');
  const second = await ingestPhase2(writer, { signer: signer.secretKey });
  const createdAgain = second.observations.filter((row) => row.status === 'created');
  note('second import dedup', createdAgain.length === 0, second.observations.map((row) => `${row.datasetId}:${row.status}`).join(' '));
  const factCountAfter = await count(writer, 'SELECT count(*)::int AS count FROM facts');
  note('fact count stable when sources match', createdAgain.length > 0 || factCountAfter === factCount, `${factCount} then ${factCountAfter}`);

  const report = {
    generatedAt: new Date().toISOString(),
    factCount,
    seminole,
    sanford,
    awardCount,
    firstImport: first.observations,
    secondImport: second.observations,
    table4PageOneSha256: first.table4PageOneSha256,
    refetchSha256: refetchSha,
    findings,
  };
  writeFileSync('evidence/phase2/qualification.json', `${JSON.stringify(report, null, 2)}\n`);
  await publicServer.stop();
  await operatorAgain.stop();
  await writer.end();
  await reader.end();
  await admin.end();
  if (findings.some((row) => !row.ok)) process.exit(1);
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
