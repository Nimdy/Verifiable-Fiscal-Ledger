// Admit each contiguous dataset range after the latest signed checkpoint.
// The signer and the witness are separate processes. Neither receives a writer URL.
// This script publishes only after both files verify. It does not delete facts.

import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chmodSync } from 'node:fs';
import pg from 'pg';
import { markPublished, resumeAdmission, type Admission } from '../src/admission.ts';
import { admissionId, loadCanonicals, loadEvidence, publishCheckpoint, saveAdmission, tipCheckpoint } from '../src/admission-store.ts';
import { freshKey } from '../src/sign.ts';

if (process.env.VFL_SIGNING_KEY) throw new Error('the publisher does not take a signing key from the environment');

const writerUrl = readFileSync('/tmp/vfl-writer.url', 'utf8').trim();
const readerUrl = readFileSync('/tmp/vfl-reader.url', 'utf8').trim();
ensureKey('/tmp/vfl-observer-signer.key');
ensureKey('/tmp/vfl-observer-witness.key');
const pool = new pg.Pool({ connectionString: writerUrl });
pool.on('error', () => undefined);
const beforeFacts = await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM facts');
const published: { id: string; size: number; root: string; resumedFrom: string }[] = [];
let guard = 0;
while (guard < 12) {
  guard += 1;
  const recovered = await recoverPending(pool, readerUrl);
  for (const item of recovered) published.push(item);
  const tip = await tipCheckpoint(pool);
  if (!tip) throw new Error('admission requires an existing signed checkpoint');
  const range = await nextRange(pool, tip.size);
  if (!range) break;
  const signedPath = `/tmp/vfl-admission-${range.hi}-signed.json`;
  const witnessedPath = `/tmp/vfl-admission-${range.hi}-witnessed.json`;
  runSigner(readerUrl, range, signedPath);
  const signed = JSON.parse(readFileSync(signedPath, 'utf8')) as Admission;
  await saveAdmission(pool, signed);
  const canonicals = await loadCanonicals(pool, signed.throughPosition);
  const evidence = await loadEvidence(pool, signed.fromPosition, signed.throughPosition);
  const resumed = resumeAdmission(signed, canonicals, evidence.leaves, evidence.artifacts, tip.signature);
  if (resumed.status !== 'signed') throw new Error(resumed.rejection ?? 'signed admission did not resume');
  runWitness(readerUrl, signedPath, witnessedPath);
  const witnessed = JSON.parse(readFileSync(witnessedPath, 'utf8')) as Admission;
  const ready = markPublished(witnessed);
  if (!ready.checkpoint || !ready.witness) throw new Error('publication is missing a signature');
  await publishCheckpoint(pool, ready.checkpoint, ready.witness);
  await saveAdmission(pool, ready);
  published.push({ id: ready.id, size: ready.throughPosition, root: ready.root ?? '', resumedFrom: 'signed' });
  console.log(`published ${range.dataset} through ${ready.throughPosition}`);
}
const facts = await pool.query<{ count: number }>('SELECT count(*)::int AS count FROM facts');
if (facts.rows[0]?.count !== beforeFacts.rows[0]?.count) throw new Error('fact count changed during admission');
mkdirSync('evidence/phase4', { recursive: true });
writeFileSync('evidence/phase4/admission.json', JSON.stringify({
  generatedAt: new Date().toISOString(),
  facts: facts.rows[0]?.count,
  published,
  note: 'Each batch was signed by a process that held only the reader role and the signer key, then witnessed by a different process. The publisher did not recompute a blind root. Facts were not deleted.',
}, null, 2));
await pool.end();
if (published.length === 0) console.log('no unsigned suffix remained');

function ensureKey(path: string): void {
  try {
    readFileSync(path);
  } catch {
    writeFileSync(path, Buffer.from(freshKey().secretKey).toString('hex'), { mode: 0o600 });
  }
  chmodSync(path, 0o600);
}

async function recoverPending(pool: pg.Pool, readerUrl: string): Promise<{ id: string; size: number; root: string; resumedFrom: string }[]> {
  const pending = await pool.query<{
    id: string; ledger_id: string; from_position: number; through_position: number; status: Admission['status'];
    previous_size: number; previous_root: string; previous_seq: number; root: string | null;
    checkpoint_json: string | null; witness_json: string | null; rejection: string | null;
  }>(
    `SELECT id, ledger_id, from_position, through_position, status, previous_size, previous_root, previous_seq, root, checkpoint_json, witness_json, rejection
     FROM admissions WHERE status IN ('signed', 'witnessed') ORDER BY through_position`,
  );
  const recovered: { id: string; size: number; root: string; resumedFrom: string }[] = [];
  for (const row of pending.rows) {
    const admission: Admission = {
      id: row.id,
      ledgerId: row.ledger_id,
      fromPosition: Number(row.from_position),
      throughPosition: Number(row.through_position),
      status: row.status,
      previousSize: Number(row.previous_size),
      previousRoot: row.previous_root,
      previousSeq: Number(row.previous_seq),
      root: row.root,
      checkpoint: row.checkpoint_json ? JSON.parse(row.checkpoint_json) : null,
      witness: row.witness_json ? JSON.parse(row.witness_json) : null,
      rejection: row.rejection,
    };
    if (!admission.checkpoint) throw new Error(`admission ${admission.id} has no checkpoint to recover`);
    const stored = await pool.query('SELECT 1 FROM checkpoints WHERE root = $1', [admission.checkpoint.root]);
    const witnessed = await pool.query('SELECT 1 FROM witnesses WHERE root = $1', [admission.checkpoint.root]);
    if ((stored.rowCount ?? 0) > 0 && (witnessed.rowCount ?? 0) > 0) {
      await saveAdmission(pool, { ...admission, status: 'published' });
      continue;
    }
    let readySource = admission;
    if (admission.status === 'signed' || !admission.witness) {
      const signedPath = `/tmp/vfl-admission-${admission.throughPosition}-signed.json`;
      const witnessedPath = `/tmp/vfl-admission-${admission.throughPosition}-witnessed.json`;
      writeFileSync(signedPath, JSON.stringify(admission));
      runWitness(readerUrl, signedPath, witnessedPath);
      readySource = JSON.parse(readFileSync(witnessedPath, 'utf8')) as Admission;
    }
    const ready = markPublished(readySource);
    if (!ready.checkpoint || !ready.witness) throw new Error('recovery is missing a signature');
    await publishCheckpoint(pool, ready.checkpoint, ready.witness);
    await saveAdmission(pool, ready);
    recovered.push({ id: ready.id, size: ready.throughPosition, root: ready.root ?? '', resumedFrom: admission.status });
    console.log(`recovered ${admission.id} through ${ready.throughPosition}`);
  }
  return recovered;
}

async function nextRange(pool: pg.Pool, tip: number): Promise<{ dataset: string; lo: number; hi: number } | null> {
  const result = await pool.query<{ dataset: string; lo: number; hi: number; count: number }>(
    `SELECT o.dataset_id AS dataset, min(l.position)::int AS lo, max(l.position)::int AS hi, count(*)::int AS count
     FROM ledger_leaves l
     JOIN facts f ON f.id = l.fact_id
     JOIN observations o ON o.id = f.observation_id
     WHERE l.position > $1
     GROUP BY o.dataset_id
     ORDER BY min(l.position)
     LIMIT 1`,
    [tip],
  );
  const row = result.rows[0];
  if (!row) return null;
  if (Number(row.lo) !== tip + 1 || Number(row.hi) - Number(row.lo) + 1 !== Number(row.count)) {
    throw new Error(`unsigned leaves after ${tip} are not one contiguous dataset range`);
  }
  return { dataset: row.dataset, lo: Number(row.lo), hi: Number(row.hi) };
}

function runSigner(readerUrl: string, range: { dataset: string; lo: number; hi: number }, out: string): void {
  const child = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/admit-sign.ts', `--id=${admissionId(range.dataset, range.hi)}`, `--from=${range.lo}`, `--through=${range.hi}`, `--out=${out}`, '--key=/tmp/vfl-observer-signer.key'], {
    env: childEnv(readerUrl),
    encoding: 'utf8',
  });
  if (child.status !== 0) throw new Error(redact(child.stderr || child.stdout || 'signer failed'));
  console.log(redact(child.stdout).trim());
}

function runWitness(readerUrl: string, input: string, out: string): void {
  const child = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/admit-witness.ts', `--in=${input}`, `--out=${out}`, '--key=/tmp/vfl-observer-witness.key'], {
    env: childEnv(readerUrl),
    encoding: 'utf8',
  });
  if (child.status !== 0) throw new Error(redact(child.stderr || child.stdout || 'witness failed'));
  console.log(redact(child.stdout).trim());
}

function childEnv(readerUrl: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    NVM_DIR: process.env.NVM_DIR,
    VFL_READER_URL: readerUrl,
  };
}

function redact(text: string): string {
  return text.replace(/postgres:\/\/\S+/g, 'postgres://redacted');
}
