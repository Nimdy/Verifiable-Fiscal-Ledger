// Operator process. It holds the writer credential and the signing keys.
// The public server does not. A posted journal is synthetic: no funds move.
// An administrator migrates the database before this process starts. The writer cannot create tables.

import { createHash } from 'node:crypto';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { journalBytes, type JournalEntry } from './accounting.ts';
import type { Policy } from './authority.ts';
import { exactFromDecimalLiteral, parseMinor } from './money.ts';
import { postJournal } from './pg-ledger.ts';
import { storePolicyKey } from './operations-db.ts';
import { signBody, signCommitment } from './sign.ts';

const ledgerId = 'operator-lab';

export function startOperator(port: number): Promise<{ port: number; close: () => Promise<void> }> {
  const writerUrl = process.env.VFL_WRITER_URL;
  const proposerHex = process.env.VFL_PROPOSER_KEY;
  const approverHex = process.env.VFL_APPROVER_KEY;
  if (!writerUrl || !proposerHex || !approverHex) throw new Error('the operator needs a writer URL and two signing keys');
  const proposer = hexToBytes(proposerHex);
  const approver = hexToBytes(approverHex);
  const pool = new pg.Pool({ connectionString: writerUrl });
  pool.on('error', () => undefined);
  const policy: Policy = {
    schema: 'vfl-policy-v1',
    id: 'operator-policy',
    ledgerId,
    signers: [
      { publicKey: publicHex(proposer), operations: ['propose-journal'] },
      { publicKey: publicHex(approver), operations: ['approve-journal'] },
    ],
    separation: [['propose-journal', 'approve-journal']],
  };
  const ready = (async () => {
    await storePolicyKey(pool, ledgerId, policy.signers[0]!.publicKey, 'propose-journal');
    await storePolicyKey(pool, ledgerId, policy.signers[1]!.publicKey, 'approve-journal');
  })();
  const server = createServer((request, response) => {
    ready.then(() => handle(pool, policy, proposer, approver, request, response)).catch((error: unknown) => {
      send(response, 500, 'text/plain', error instanceof Error ? error.message : 'operator failed');
    });
  });
  return new Promise((resolve, reject) => {
    server.listen(port, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('no listening port'));
        return;
      }
      resolve({
        port: address.port,
        close: async () => {
          await pool.end();
          await new Promise<void>((done, error) => server.close((cause) => (cause ? error(cause) : done())));
        },
      });
    });
  });
}

async function handle(pool: pg.Pool, policy: Policy, proposer: Uint8Array, approver: Uint8Array, request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://127.0.0.1');
  if (request.method === 'GET' && url.pathname === '/') {
    send(response, 200, 'text/html; charset=utf-8', form());
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/health') {
    send(response, 200, 'application/json', JSON.stringify({ ok: true, process: 'operator', signerKeyLoaded: true, bind: '127.0.0.1' }));
    return;
  }
  if (request.method !== 'POST' || url.pathname !== '/api/journals') {
    send(response, 404, 'text/plain', 'not found');
    return;
  }
  const body = await readBody(request);
  const fields = new URLSearchParams(body);
  const memo = fields.get('memo')?.trim() ?? '';
  const amount = fields.get('amount')?.trim() ?? '';
  const key = fields.get('idempotencyKey')?.trim() ?? '';
  const appropriation = fields.get('appropriation')?.trim() || '10000.00';
  const payee = fields.get('payee')?.trim() || 'synthetic-payee';
  if (memo.length < 3 || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,80}$/.test(key)) {
    send(response, 400, 'text/plain', 'a memo and an idempotency key are required');
    return;
  }
  let exact;
  let cap;
  try {
    exact = exactFromDecimalLiteral('USD', 2, amount);
    cap = exactFromDecimalLiteral('USD', 2, appropriation);
  } catch {
    send(response, 400, 'text/plain', 'amount must be a canonical decimal');
    return;
  }
  if (parseMinor(exact.minor) > parseMinor(cap.minor)) {
    send(response, 422, 'text/plain', 'outside the encoded amount. This is not a legal conclusion.');
    return;
  }
  const entry: JournalEntry = {
    schema: 'vfl-journal-v1',
    id: `op-${key}`,
    ledgerId,
    jurisdictionId: 'operator-lab',
    effectiveOn: fields.get('effectiveOn') || '2026-12-01',
    recordedAt: '2026-12-02',
    policyId: 'operator-policy',
    corrects: null,
    reverses: fields.get('reverses')?.trim() || null,
    memo: `${memo} payee ${payee}. Synthetic journal. No funds were transmitted.`,
    postings: [
      { accountId: 'cash', fundId: 'general', side: 'debit', amount: exact },
      { accountId: 'revenue', fundId: 'general', side: 'credit', amount: exact },
    ],
  };
  if (entry.reverses && !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,80}$/.test(entry.reverses)) {
    send(response, 400, 'text/plain', 'bad reversal link');
    return;
  }
  if (entry.reverses) {
    const target = await pool.query('SELECT id FROM journals WHERE id = $1', [entry.reverses]);
    if (!target.rowCount) {
      send(response, 422, 'text/plain', 'the journal being reversed is not in this ledger');
      return;
    }
    entry.postings = [
      { accountId: 'revenue', fundId: 'general', side: 'debit', amount: exact },
      { accountId: 'cash', fundId: 'general', side: 'credit', amount: exact },
    ];
    entry.memo = `Reversal of ${entry.reverses}. ${entry.memo}`;
  }
  const bytes = journalBytes(entry);
  const proposal = signBody('vfl-journal-entry-v1', ledgerId, 'vfl-journal-v1', bytes, proposer);
  const acceptance = signCommitment('vfl-acceptance-v1', ledgerId, 'vfl-acceptance-v1', proposal.bodySha256, approver);
  const posted = await postJournal(pool, { policy, idempotencyKey: key, entry, proposal, acceptance });
  const lead = entry.reverses ? null : await duplicateLead(pool, entry, payee, exact.minor);
  const leadText = lead ? `<p>Investigation lead: ${lead}. This is not a finding of fraud or corruption.</p>` : '';
  const reversalText = entry.reverses ? '<p>This reversal swaps the cash and revenue sides. The two journals net. No funds were transmitted.</p>' : '';
  send(response, posted.status === 'created' ? 201 : 200, 'text/html; charset=utf-8', `<!doctype html><html><body><p>Journal ${posted.status}. Position ${posted.position}. No funds were transmitted.</p>${reversalText}${leadText}<p><a href="/">Back</a></p></body></html>`);
}

async function duplicateLead(pool: pg.Pool, entry: JournalEntry, payee: string, minor: string): Promise<string | null> {
  const peers = await pool.query<{ id: string; canonical: string }>('SELECT id, canonical FROM journals WHERE ledger_id = $1 AND id <> $2', [entry.ledgerId, entry.id]);
  const matches = peers.rows.filter((row) => sameCashReceipt(row.canonical, entry.effectiveOn, payee, minor));
  if (matches.length === 0) return null;
  const names = matches.map((row) => row.id).sort().join(', ');
  const explanation = `Journals ${entry.id} and ${names} debit cash for the same payee, amount, and effective date under different idempotency keys.`;
  const id = `dup-${createHash('sha256').update(`${entry.id}|${names}`).digest('hex').slice(0, 24)}`;
  await pool.query(
    `INSERT INTO reviews (id, anomaly_id, explanation, determination) VALUES ($1, 'duplicate-payment', $2, 'investigation-lead') ON CONFLICT DO NOTHING`,
    [id, explanation],
  );
  return explanation;
}

function sameCashReceipt(canonical: string, effectiveOn: string, payee: string, minor: string): boolean {
  const parsed = JSON.parse(canonical) as { effectiveOn?: string; memo?: string; postings?: { accountId?: string; side?: string; amount?: { minor?: string } }[] };
  if (parsed.effectiveOn !== effectiveOn || !parsed.memo?.includes(`payee ${payee}`) || parsed.memo.startsWith('Reversal of ')) return false;
  return Boolean(parsed.postings?.some((row) => row.accountId === 'cash' && row.side === 'debit' && row.amount?.minor === minor));
}

function form(): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Operator journal</title>
  <style>body{font:16px/1.4 Georgia,serif;margin:1rem}label,button,input{display:block;margin:.4rem 0;min-height:44px;font:inherit}button{padding:.5rem 1rem}</style></head>
  <body><h1>Synthetic journal</h1><p>This posts a balanced journal to PostgreSQL. No bank is contacted and no funds move.</p>
  <form method="post" action="/api/journals">
  <label>Memo <input name="memo" required value="browser synthetic receipt"></label>
  <label>Payee <input name="payee" value="synthetic-payee"></label>
  <label>Amount <input name="amount" required value="25.00"></label>
  <label>Appropriation <input name="appropriation" value="10000.00"></label>
  <label>Idempotency key <input name="idempotencyKey" required value="browser-1"></label>
  <label>Effective date <input name="effectiveOn" value="2026-12-01"></label>
  <label>Reverses <input name="reverses" value=""></label>
  <button type="submit">Post journal</button></form></body></html>`;
}

function publicHex(secret: Uint8Array): string {
  return bytesToHex(ed25519.getPublicKey(secret));
}

function hexToBytes(hex: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error('signing key must be 32 bytes of hex');
  return Uint8Array.from(Buffer.from(hex, 'hex'));
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

function send(response: ServerResponse, status: number, type: string, body: string): void {
  response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  response.end(body);
}

const startedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (startedDirectly) {
  startOperator(Number(process.env.VFL_OPERATOR_PORT ?? '8891')).then((server) => {
    console.log(`operator listening 127.0.0.1:${server.port}`);
  }).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'operator failed');
    process.exit(1);
  });
}
