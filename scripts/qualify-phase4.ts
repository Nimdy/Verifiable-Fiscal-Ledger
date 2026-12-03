// Isolated Phase IV qualification. It creates and removes only vfl-disposable-phase4.
// It does not open vfl-postgres and it does not replace the operational password files.

import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { utf8ToBytes } from '@noble/hashes/utils';
import { exactAmount } from '../src/money.ts';
import { journalBytes, type JournalEntry } from '../src/accounting.ts';
import { migrate, postJournal } from '../src/pg-ledger.ts';
import { assertDisposableName } from '../src/pg-safety.ts';
import { sha256Hex } from '../src/merkle.ts';
import { makeFact, moneyFromLiteral } from '../src/semantics.ts';
import { storeObservation } from '../src/operations-db.ts';
import { syncSource } from '../src/sync-cli.ts';
import { cursorMayAdvance, sourceDue, type SourceSchedule } from '../src/sync.ts';
import { freshKey, signBody, signCommitment, type SignatureRecord } from '../src/sign.ts';
import type { Policy } from '../src/authority.ts';
import { resumeAdmission, type Admission } from '../src/admission.ts';
import { loadCanonicals, loadEvidence, publishCheckpoint, saveAdmission, tipCheckpoint } from '../src/admission-store.ts';
import { markPublished } from '../src/admission.ts';

const docker = '/mnt/c/Program Files/Docker/Docker/resources/bin/docker.exe';
const container = 'vfl-disposable-phase4';
const volume = 'vfl-disposable-phase4-data';
const port = 5439;
assertDisposableName(container);
assertDisposableName(volume);
if (port === 5436 || port === 5437 || port === 5438) throw new Error('qualification port collided with another fiscal database');

const password = randomBytes(18).toString('hex');
const writerPassword = randomBytes(18).toString('hex');
const readerPassword = randomBytes(18).toString('hex');
const envFile = '/tmp/vfl-phase4.env';
writeFileSync(envFile, `POSTGRES_PASSWORD=${password}\nPOSTGRES_USER=vfl\nPOSTGRES_DB=vfl\n`, { mode: 0o600 });
chmodSync(envFile, 0o600);
const report: Record<string, unknown> = { container, port, operationalUntouched: true };
const signerPath = '/tmp/vfl-phase4-signer.key';
const witnessPath = '/tmp/vfl-phase4-witness.key';
writeFileSync(signerPath, Buffer.from(freshKey().secretKey).toString('hex'), { mode: 0o600 });
writeFileSync(witnessPath, Buffer.from(freshKey().secretKey).toString('hex'), { mode: 0o600 });
const candidate = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
report.candidateRevision = candidate;

execFileSync(docker, ['rm', '-f', container], { stdio: 'ignore' });
execFileSync(docker, ['volume', 'rm', '-f', volume], { stdio: 'ignore' });
execFileSync(docker, ['run', '-d', '--name', container, '--env-file', envFile, '-p', `127.0.0.1:${port}:5432`, '-v', `${volume}:/var/lib/postgresql/data`, 'postgres:16'], { stdio: 'ignore' });

try {
  await ready();
  const admin = new pg.Client({ host: '127.0.0.1', port, user: 'vfl', password, database: 'vfl' });
  await admin.connect();
  await migrate(admin as unknown as pg.PoolClient);
  await createRole(admin, 'vfl_writer', writerPassword);
  await createRole(admin, 'vfl_reader', readerPassword);
  await admin.query('GRANT CONNECT ON DATABASE vfl TO vfl_writer, vfl_reader');
  await admin.query('GRANT USAGE ON SCHEMA public TO vfl_writer, vfl_reader');
  await admin.query('GRANT SELECT, INSERT ON observations, artifacts, facts, edges, comparisons, coverage, change_events, ledger_leaves, checkpoints, sync_runs, alerts, watchlists, journals, idempotency, log_leaves, reviews, policy_keys, anchors TO vfl_writer');
  await admin.query('GRANT SELECT, INSERT, UPDATE ON sync_cursors, admissions TO vfl_writer');
  await admin.query('GRANT SELECT, INSERT ON witnesses TO vfl_writer');
  await admin.query('GRANT SELECT ON ALL TABLES IN SCHEMA public TO vfl_reader');
  await admin.end();

  const writerUrl = `postgres://vfl_writer:${encodeURIComponent(writerPassword)}@127.0.0.1:${port}/vfl`;
  const readerUrl = `postgres://vfl_reader:${encodeURIComponent(readerPassword)}@127.0.0.1:${port}/vfl`;
  const writer = new pg.Pool({ connectionString: writerUrl });
  const reader = new pg.Pool({ connectionString: readerUrl });
  writer.on('error', () => undefined);
  reader.on('error', () => undefined);

  report.unauthorizedRejected = await privilegeDenied(writer, 'DELETE FROM facts WHERE false') && await privilegeDenied(reader, 'INSERT INTO facts (id) VALUES ($1)', ['nope']);
  report.signerRefusedWriter = refusal('scripts/admit-sign.ts', ['--from=1', '--through=1'], { VFL_WRITER_URL: 'postgres://vfl_writer:refused@127.0.0.1:9/nope' });
  report.witnessRefusedSignerKey = refusal('scripts/admit-witness.ts', ['--in=/tmp/vfl-phase4-a-signed.json'], { VFL_SIGNING_KEY_FILE: signerPath });
  report.publicRefusedSigningKey = refusal('src/public-server.ts', [], { VFL_SIGNING_KEY: 'refused', VFL_PORT: '8893' });

  const proposer = freshKey();
  const approver = freshKey();
  const ledgerId = 'phase4-synthetic';
  const policy: Policy = {
    schema: 'vfl-policy-v1',
    id: 'phase4-policy',
    ledgerId,
    signers: [
      { publicKey: proposer.publicKey, operations: ['propose-journal'] },
      { publicKey: approver.publicKey, operations: ['approve-journal'] },
    ],
    separation: [['propose-journal', 'approve-journal']],
  };
  const entry: JournalEntry = {
    schema: 'vfl-journal-v1', id: 'phase4-journal', ledgerId, jurisdictionId: 'phase4-city', effectiveOn: '2026-06-01', recordedAt: '2026-06-02', policyId: policy.id, corrects: null, reverses: null, memo: 'phase4 synthetic qualification',
    postings: [
      { accountId: 'cash', fundId: 'general', side: 'debit', amount: exactAmount('USD', 2, '2500') },
      { accountId: 'revenue', fundId: 'general', side: 'credit', amount: exactAmount('USD', 2, '2500') },
    ],
  };
  const proposal = signBody('vfl-journal-entry-v1', ledgerId, 'vfl-journal-v1', journalBytes(entry), proposer.secretKey);
  const acceptance = signCommitment('vfl-acceptance-v1', ledgerId, 'vfl-acceptance-v1', proposal.bodySha256, approver.secretKey);
  const posted = await postJournal(writer, { policy, idempotencyKey: 'phase4-journal', entry, proposal, acceptance });
  report.syntheticJournal = posted.status;

  await storeFacts(writer, 'phase4-batch-a', 'alpha source', '10.00');
  run('scripts/admit-sign.ts', ['--id=phase4-a', '--from=1', '--through=1', '--previous-size=0', '--out=/tmp/vfl-phase4-a-signed.json', `--key=${signerPath}`], readerUrl);
  report.resumedInitial = (await resumeFile('/tmp/vfl-phase4-a-signed.json', reader, unusedSignature())).status;
  run('scripts/admit-witness.ts', ['--in=/tmp/vfl-phase4-a-signed.json', '--out=/tmp/vfl-phase4-a-witnessed.json', `--key=${witnessPath}`], readerUrl);
  await publish('/tmp/vfl-phase4-a-witnessed.json', writer);

  await storeFacts(writer, 'phase4-batch-b', 'beta source', '12.00');
  run('scripts/admit-sign.ts', ['--id=phase4-b', '--from=2', '--through=2', '--out=/tmp/vfl-phase4-b-signed.json', `--key=${signerPath}`], readerUrl);
  const interrupted = JSON.parse(readFileSync('/tmp/vfl-phase4-b-signed.json', 'utf8')) as Admission;
  report.interruptedAfterSign = interrupted.status;
  const tipForResume = await tipCheckpoint(reader);
  if (!tipForResume) throw new Error('the first checkpoint was not visible to the reader');
  const resumed = await resumeFile('/tmp/vfl-phase4-b-signed.json', reader, tipForResume.signature);
  report.resumedAfterInterruption = resumed.status;
  if (resumed.status !== 'signed') throw new Error(resumed.rejection ?? 'interrupted batch did not resume');
  run('scripts/admit-witness.ts', ['--in=/tmp/vfl-phase4-b-signed.json', '--out=/tmp/vfl-phase4-b-witnessed.json', `--key=${witnessPath}`], readerUrl);
  await publish('/tmp/vfl-phase4-b-witnessed.json', writer);

  const source: SourceSchedule = {
    id: 'phase4-sync', table: 'mts_table_2', tableNumber: '2', cadence: 'monthly', minIntervalHours: 24, pageSize: 10, enabled: true, keyPrefix: 'mts|t2|',
    expectedAmountFields: ['current_month_budget_amt', 'current_fytd_budget_amt', 'prior_fytd_budget_amt', 'current_year_budget_est_amt', 'next_year_budget_est_amt'],
    note: 'Phase IV controlled source',
  };
  const syncs: string[] = [];
  syncs.push(await syncSource(writer, source, fetchOf([page([row('Q1', '10.00')])])));
  const cursorAfterNew = await cursor(writer);
  const due = await writer.query<{ updated_at: string }>('SELECT updated_at FROM sync_cursors WHERE source_id = $1', ['phase4-sync']);
  const cursorUpdatedAt = due.rows[0]?.updated_at ?? null;
  report.scheduleNotDue = sourceDue({ enabled: true, minIntervalHours: 24, cursorUpdatedAt, now: cursorUpdatedAt ?? new Date().toISOString() }) === false;
  report.scheduleDueAfterInterval = sourceDue({ enabled: true, minIntervalHours: 24, cursorUpdatedAt, now: new Date(Date.parse(cursorUpdatedAt ?? new Date().toISOString()) + 25 * 60 * 60 * 1000).toISOString() });
  syncs.push(await syncSource(writer, source, fetchOf([page([row('Q1', '10.00')])])));
  syncs.push(await syncSource(writer, source, fetchOf([page([row('Q1', '11.00')])], 429)));
  const beforeFailure = await cursor(writer);
  const factsBeforeFailure = await count(writer, 'facts');
  syncs.push(await syncSource(writer, source, async () => new Response('no', { status: 500 })));
  syncs.push(await syncSource(writer, source, async () => { throw new Error('interrupted'); }));
  syncs.push(await syncSource(writer, source, async () => new Response('not-json', { status: 200 })));
  let pageCalls = 0;
  syncs.push(await syncSource(writer, source, async () => {
    pageCalls += 1;
    if (pageCalls === 1) return new Response(page([row('Q9', '1.00')], 2, 2), { status: 200 });
    return new Response('cut', { status: 500 });
  }));
  const afterFailure = await cursor(writer);
  const factsAfterFailure = await count(writer, 'facts');
  report.cursorHeld = beforeFailure === afterFailure && factsBeforeFailure === factsAfterFailure && cursorMayAdvance('failed') === false && cursorMayAdvance('unavailable') === false;
  syncs.push(await syncSource(writer, source, fetchOf([page([{ ...row('Q2', '4.00'), unexpected_amt: '9.00' }])])));
  syncs.push(await syncSource(writer, source, fetchOf([page([row('Q2', '4.00')])])));
  const beforeDup = await count(writer, 'facts');
  const parallel = await Promise.all([
    syncSource(writer, source, fetchOf([page([row('Q4', '8.00')])])),
    syncSource(writer, source, fetchOf([page([row('Q4', '8.00')])])),
  ]);
  syncs.push(...parallel);
  const q4 = await writer.query<{ count: number }>("SELECT count(*)::int AS count FROM facts WHERE natural_key LIKE '%|Q4|%'");
  report.duplicateExecution = { dispositions: parallel, q4Facts: q4.rows[0]?.count ?? 0, factsGrewOnce: (await count(writer, 'facts')) > beforeDup };
  report.syncDispositions = syncs;
  report.cursorAfterFirst = cursorAfterNew;
  report.changeEvents = (await writer.query<{ kind: string; count: number }>('SELECT kind, count(*)::int AS count FROM change_events GROUP BY kind ORDER BY kind')).rows;
  report.schemaDrift = (await writer.query<{ schema_fingerprint: string }>('SELECT schema_fingerprint FROM sync_runs WHERE schema_fingerprint LIKE \'drift:%\' LIMIT 3')).rows;
  report.withdrawn = (await writer.query<{ count: number }>("SELECT count(*)::int AS count FROM change_events WHERE kind = 'withdrawn'")).rows[0]?.count ?? 0;
  report.q9Facts = (await writer.query<{ count: number }>("SELECT count(*)::int AS count FROM facts WHERE natural_key LIKE '%|Q9|%'")).rows[0]?.count ?? 0;

  const tip = await tipCheckpoint(reader);
  const leafCount = await count(reader, 'ledger_leaves');
  if (!tip || leafCount <= tip.size) throw new Error('successful sync did not append leaves after the signed prefix');
  run('scripts/admit-sign.ts', [`--id=phase4-sync`, `--from=${tip.size + 1}`, `--through=${leafCount}`, '--out=/tmp/vfl-phase4-sync-signed.json', `--key=${signerPath}`], readerUrl);
  const syncResumed = await resumeFile('/tmp/vfl-phase4-sync-signed.json', reader, tip.signature);
  if (syncResumed.status !== 'signed') throw new Error(syncResumed.rejection ?? 'sync batch did not resume');
  run('scripts/admit-witness.ts', ['--in=/tmp/vfl-phase4-sync-signed.json', '--out=/tmp/vfl-phase4-sync-witnessed.json', `--key=${witnessPath}`], readerUrl);
  await publish('/tmp/vfl-phase4-sync-witnessed.json', writer);
  report.syncCheckpointSize = leafCount;

  const factsBeforeRestart = await count(writer, 'facts');
  const leavesBeforeRestart = await count(writer, 'ledger_leaves');
  const checkpointsBeforeRestart = await count(writer, 'checkpoints');
  await writer.end();
  await reader.end();
  execFileSync(docker, ['restart', container], { stdio: 'ignore' });
  await ready();
  const after = new pg.Pool({ connectionString: readerUrl });
  after.on('error', () => undefined);
  report.restartPreserved = leavesBeforeRestart === await count(after, 'ledger_leaves') && checkpointsBeforeRestart === await count(after, 'checkpoints');
  execFileSync(docker, ['exec', container, 'pg_dump', '-U', 'vfl', '-d', 'vfl', '-Fc', '--no-owner', '--no-acl', '-f', '/tmp/vfl-phase4.dump'], { stdio: 'ignore' });
  execFileSync(docker, ['exec', container, 'createdb', '-U', 'vfl', 'vfl_phase4_restore'], { stdio: 'ignore' });
  execFileSync(docker, ['exec', container, 'pg_restore', '--no-owner', '--no-acl', '--exit-on-error', '-U', 'vfl', '-d', 'vfl_phase4_restore', '/tmp/vfl-phase4.dump'], { stdio: 'ignore' });
  const restored = new pg.Client({ host: '127.0.0.1', port, user: 'vfl', password, database: 'vfl_phase4_restore' });
  await restored.connect();
  const restoredFacts = await restored.query<{ count: number }>('SELECT count(*)::int AS count FROM facts');
  const restoredLeaves = await restored.query<{ count: number }>('SELECT count(*)::int AS count FROM ledger_leaves');
  await restored.end();
  report.restoredFacts = restoredFacts.rows[0]?.count;
  report.restoredLeaves = restoredLeaves.rows[0]?.count;
  report.restoreMatches = report.restoredFacts === factsBeforeRestart && report.restoredLeaves === leavesBeforeRestart;

  const prefixLeaves = await after.query<{ canonical: string }>('SELECT canonical FROM ledger_leaves ORDER BY position LIMIT 2');
  const allLeaves = await after.query<{ canonical: string }>('SELECT canonical FROM ledger_leaves ORDER BY position');
  const prefixBundle = bundleFrom(prefixLeaves.rows, readFileSync('/tmp/vfl-phase4-b-witnessed.json', 'utf8'), readFileSync('/tmp/vfl-phase4-a-signed.json', 'utf8'));
  const syncBundle = bundleFrom(allLeaves.rows, readFileSync('/tmp/vfl-phase4-sync-witnessed.json', 'utf8'), readFileSync('/tmp/vfl-phase4-b-witnessed.json', 'utf8'));
  writeFileSync('/tmp/vfl-phase4-bundle.json', JSON.stringify(prefixBundle));
  writeFileSync('/tmp/vfl-phase4-sync-bundle.json', JSON.stringify(syncBundle));
  const verified = spawnSync('verifier/.venv/bin/python', ['verifier/vfl_verify.py', '/tmp/vfl-phase4-bundle.json'], { encoding: 'utf8' });
  const verifiedSync = spawnSync('verifier/.venv/bin/python', ['verifier/vfl_verify.py', '/tmp/vfl-phase4-sync-bundle.json'], { encoding: 'utf8' });
  report.offlineVerifier = verified.status === 0 ? verified.stdout.trim() : redact(verified.stdout || verified.stderr);
  report.syncOfflineVerifier = verifiedSync.status === 0 ? verifiedSync.stdout.trim() : redact(verifiedSync.stdout || verifiedSync.stderr);
  const keys = await after.query<{ signer_pub: string; witness_pub: string }>(
    `SELECT c.signer_pub, w.witness_pub FROM checkpoints c JOIN witnesses w ON w.root = c.root ORDER BY c.size DESC LIMIT 1`,
  );
  report.keysDiffer = Boolean(keys.rows[0] && keys.rows[0].signer_pub !== keys.rows[0].witness_pub);
  const server = await publicProbe(readerUrl, '8892', candidate);
  const restarted = await publicProbe(readerUrl, '8892', candidate);
  const unidentified = await publicProbe(readerUrl, '8894', 'abc');
  report.publicProbe = server;
  report.serviceRestart = restarted.signerKeyLoaded === false && restarted.databaseRole === 'reader';
  report.unidentifiedRevision = unidentified.revision === 'unidentified' && unidentified.revisionSource === 'unidentified';
  await after.end();
  const q4Facts = (report.duplicateExecution as { q4Facts?: number }).q4Facts;
  report.ok = report.unauthorizedRejected === true
    && report.signerRefusedWriter === true
    && report.witnessRefusedSignerKey === true
    && report.publicRefusedSigningKey === true
    && report.syntheticJournal === 'created'
    && report.interruptedAfterSign === 'signed'
    && report.resumedAfterInterruption === 'signed'
    && report.cursorHeld === true
    && report.scheduleNotDue === true
    && report.withdrawn > 0
    && q4Facts === 3
    && report.q9Facts === 0
    && Array.isArray(report.schemaDrift) && report.schemaDrift.length > 0
    && report.restartPreserved === true
    && report.restoreMatches === true
    && verified.status === 0
    && verifiedSync.status === 0
    && report.keysDiffer === true
    && server.signerKeyLoaded === false
    && server.databaseRole === 'reader'
    && server.revision === candidate
    && report.serviceRestart === true
    && report.unidentifiedRevision === true;
} catch (error) {
  report.ok = false;
  report.error = redact(error instanceof Error ? error.stack ?? error.message : String(error));
} finally {
  try { execFileSync(docker, ['rm', '-f', container], { stdio: 'ignore' }); } catch { /* disposable */ }
  try { execFileSync(docker, ['volume', 'rm', '-f', volume], { stdio: 'ignore' }); } catch { /* disposable */ }
  const running = execFileSync(docker, ['ps', '--filter', 'name=^vfl-postgres$', '--format', '{{.Names}}'], { encoding: 'utf8' });
  report.operationalContainerRunning = running.includes('vfl-postgres');
  if (!running.includes('vfl-postgres')) report.ok = false;
}
mkdirSync('evidence/phase4', { recursive: true });
writeFileSync('evidence/phase4/isolated-qualification.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify({ ok: report.ok, sync: report.syncDispositions, restoredFacts: report.restoredFacts, error: report.error ?? null }));
if (report.ok !== true) process.exitCode = 1;

function redact(text: string): string {
  return text.replace(/postgres:\/\/\S+/g, 'postgres://redacted').split(password).join('[redacted]').split(writerPassword).join('[redacted]').split(readerPassword).join('[redacted]');
}

async function ready(): Promise<void> {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      execFileSync(docker, ['exec', container, 'pg_isready', '-U', 'vfl', '-d', 'vfl'], { stdio: 'ignore' });
      return;
    } catch {
      if (attempt === 39) throw new Error('disposable database did not become ready');
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

async function createRole(client: pg.Client, name: string, rolePassword: string): Promise<void> {
  const formatted = await client.query<{ sql: string }>("SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', $1::text, $2::text) AS sql", [name, rolePassword]);
  const sql = formatted.rows[0]?.sql;
  if (!sql?.startsWith('CREATE ROLE')) throw new Error('role statement was not built');
  await client.query(sql);
}

async function privilegeDenied(pool: pg.Pool, sql: string, params: unknown[] = []): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    try {
      await client.query(sql, params);
      await client.query('ROLLBACK');
      return false;
    } catch (error) {
      const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: string }).code) : '';
      await client.query('ROLLBACK');
      return code === '42501';
    }
  } finally {
    client.release();
  }
}

function refusal(script: string, args: string[], extra: NodeJS.ProcessEnv): boolean {
  const child = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', script, ...args], {
    encoding: 'utf8',
    timeout: 20000,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...extra },
  });
  return child.status !== 0;
}

function run(script: string, args: string[], readerUrl: string): void {
  const child = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', script, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, VFL_READER_URL: readerUrl },
  });
  if (child.status !== 0) throw new Error(redact(child.stderr || child.stdout || `${script} failed`));
}

async function publish(path: string, pool: pg.Pool): Promise<void> {
  const admission = markPublished(JSON.parse(readFileSync(path, 'utf8')) as Admission);
  if (!admission.checkpoint || !admission.witness) throw new Error('missing witness');
  await publishCheckpoint(pool, admission.checkpoint, admission.witness);
  await saveAdmission(pool, admission);
}

async function resumeFile(path: string, pool: pg.Pool, previous: SignatureRecord): Promise<Admission> {
  const saved = JSON.parse(readFileSync(path, 'utf8')) as Admission;
  const canonicals = await loadCanonicals(pool, saved.throughPosition);
  const evidence = await loadEvidence(pool, saved.fromPosition, saved.throughPosition);
  return resumeAdmission(saved, canonicals, evidence.leaves, evidence.artifacts, previous);
}

function unusedSignature(): SignatureRecord {
  return { domain: 'vfl-ledger-root-v1', ledgerId: 'observer-us', schema: 'vfl-ledger-root-v1', bodySha256: '', sigHex: '', signerPubHex: '' };
}

async function storeFacts(pool: pg.Pool, datasetId: string, text: string, literal: string): Promise<void> {
  const bytes = utf8ToBytes(text);
  const observationId = sha256Hex(bytes);
  const money = moneyFromLiteral(literal, false);
  const fact = makeFact({
    naturalKey: `phase4|${datasetId}`, observationId, jurisdictionId: 'qualification-phase4', entityId: 'phase4', period: '2026-10-31', fiscalYear: '2027', basis: 'source-reported-aggregate', unit: money.unit, category: datasetId, categoryRole: 'leaf', series: 'phase4', eventType: 'receipt', recordKind: 'normalized-fact', literal: money.literal, figure: money.figure, unitNote: 'qualification fixture', sourceLocation: datasetId, parentId: null, accountCode: null, sequenceLevel: null, lineCode: '1', revisionOf: null, flowClass: 'aggregate-flow',
  });
  await storeObservation(pool, {
    datasetId, sourceUrl: 'https://example.invalid/phase4', retrievedAt: new Date().toISOString(), parser: 'vfl-phase4', mediaType: 'text/plain', bytes, document: { datasetId }, facts: [fact], edges: [], comparisons: [], coverage: [], complete: false, keyPrefix: null,
  });
}

function row(id: string, amount: string): Record<string, string> {
  return {
    record_date: '2026-10-31', record_fiscal_year: '2027', classification_desc: `Qualification ${id}`, data_type_cd: 'D', sequence_level_nbr: '1', line_code_nbr: '1', classification_id: id, parent_id: 'null', record_type_cd: 'F',
    current_month_budget_amt: amount, current_fytd_budget_amt: amount, prior_fytd_budget_amt: '1.00', current_year_budget_est_amt: 'null', next_year_budget_est_amt: 'null',
  };
}

function page(rows: Record<string, string>[], totalCount = rows.length, totalPages = 1): string {
  return JSON.stringify({ data: rows, meta: { count: rows.length, 'total-count': totalCount, 'total-pages': totalPages } });
}

function fetchOf(pages: string[], firstStatus = 200): typeof fetch {
  let calls = 0;
  return (async () => {
    calls += 1;
    if (calls === 1 && firstStatus !== 200) return new Response('slow', { status: firstStatus });
    const index = firstStatus === 200 ? calls - 1 : calls - 2;
    return new Response(pages[Math.max(0, index)] ?? pages[0], { status: 200 });
  }) as typeof fetch;
}

async function cursor(pool: pg.Pool): Promise<string | null> {
  const result = await pool.query<{ content_sha256: string | null }>('SELECT content_sha256 FROM sync_cursors WHERE source_id = $1', ['phase4-sync']);
  return result.rows[0]?.content_sha256 ?? null;
}

async function count(pool: pg.Pool, table: 'facts' | 'ledger_leaves' | 'checkpoints'): Promise<number> {
  const result = await pool.query<{ count: number }>(`SELECT count(*)::int AS count FROM ${table}`);
  return result.rows[0]?.count ?? 0;
}

function bundleFrom(rows: { canonical: string }[], witnessedJson: string, earlierJson: string): unknown {
  const witnessed = JSON.parse(witnessedJson) as { checkpoint: unknown; witness: unknown };
  const earlier = JSON.parse(earlierJson) as { checkpoint: unknown };
  return {
    schema: 'vfl-evidence-bundle-v1',
    ledgerId: 'observer-us',
    leaves: rows.map((row) => Buffer.from(row.canonical, 'utf8').toString('hex')),
    checkpoint: witnessed.checkpoint,
    witness: witnessed.witness,
    earlier: { checkpoint: earlier.checkpoint },
  };
}

async function publicProbe(readerUrl: string, listenPort: string, revision: string): Promise<{ signerKeyLoaded: boolean; databaseRole: string; revision: string; revisionSource: string }> {
  mkdirSync('/tmp/vfl-phase4-empty', { recursive: true });
  const logPath = `/tmp/vfl-phase4-public-${listenPort}.log`;
  const log = openSync(logPath, 'w');
  const child = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/public-server.ts'], {
    cwd: '/home/nimda/projects/Verifiable-Fiscal-Ledger',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, VFL_PORT: listenPort, VFL_DATA: '/tmp/vfl-phase4-empty', VFL_READER_URL: readerUrl, VFL_REVISION: revision },
    stdio: ['ignore', log, log],
  });
  try {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      if (child.exitCode !== null) throw new Error(`disposable public reader on ${listenPort} exited ${child.exitCode}: ${readFileSync(logPath, 'utf8').slice(0, 800)}`);
      try {
        return await fetch(`http://127.0.0.1:${listenPort}/api/health`).then((response) => response.json()) as { signerKeyLoaded: boolean; databaseRole: string; revision: string; revisionSource: string };
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
    throw new Error(`disposable public reader on ${listenPort} did not answer: ${readFileSync(logPath, 'utf8').slice(0, 800)}`);
  } finally {
    child.kill('SIGTERM');
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const listening = execFileSync('ss', ['-ltn'], { encoding: 'utf8' }).includes(`127.0.0.1:${listenPort}`);
      if (!listening) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}
