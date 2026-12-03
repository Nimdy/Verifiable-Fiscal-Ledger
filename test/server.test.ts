import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createState, startServer } from '../src/public-server.ts';

test('the public server serves the workspaces and refuses a signing key', async () => {
  process.env.VFL_SIGNING_KEY = 'not-a-real-key';
  assert.throws(() => createState('data'), /refuses a signing key/);
  delete process.env.VFL_SIGNING_KEY;
  process.env.VFL_WRITER_URL = 'postgres://vfl_writer:x@127.0.0.1:5436/vfl';
  assert.throws(() => createState('data'), /refuses a writer credential/);
  delete process.env.VFL_WRITER_URL;
  process.env.VFL_READER_URL = 'postgres://vfl:x@127.0.0.1:5436/vfl';
  assert.throws(() => createState('data'), /refuses a writer credential/);
  delete process.env.VFL_READER_URL;
  delete process.env.VFL_DATABASE_URL;
  const dataDir = mkdtempSync(join(tmpdir(), 'vfl-public-'));
  const server = await startServer(0, dataDir);
  const base = `http://127.0.0.1:${server.port}`;
  const overview = await fetch(`${base}/`);
  const html = await overview.text();
  assert.equal(overview.status, 200);
  assert.match(html, /4500\.00 USD/);
  assert.match(html, /synthetic/i);
  assert.match(html, /No public observations are loaded/);
  assert.equal(html.includes('33085391759486.58'), false);
  const filtered = await fetch(`${base}/expenditures?q=refund&fund=general`);
  assert.match(await filtered.text(), /synthetic refund/);
  const health = await fetch(`${base}/api/health`);
  const body = await health.json() as { signerKeyLoaded: boolean; databaseOpenedByPublicProcess: boolean };
  assert.equal(body.signerKeyLoaded, false);
  assert.equal(body.databaseOpenedByPublicProcess, false);
  const review = await fetch(`${base}/api/reviews`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ anomalyId: 'duplicate-payment', explanation: 'same payee and amount on one date', determination: 'fraud' }),
  });
  assert.equal(review.status, 400);
  const accepted = await fetch(`${base}/api/reviews`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ anomalyId: 'duplicate-payment', explanation: 'same payee and amount on one date' }),
  });
  assert.equal(accepted.status, 201);
  const adversary = await fetch(`${base}/adversary?kind=truncation`);
  assert.match(await adversary.text(), /truncation against a witnessed checkpoint/);
  const missing = await fetch(`${base}/missing`);
  assert.equal(missing.status, 404);
  const favicon = await fetch(`${base}/favicon.ico`);
  assert.equal(favicon.status, 204);
  const evidence = await fetch(`${base}/api/evidence`);
  const bundle = await evidence.json() as { schema: string; label: string; leaves: string[] };
  assert.equal(bundle.schema, 'vfl-evidence-bundle-v1');
  assert.equal(bundle.label, 'synthetic');
  assert.equal(bundle.leaves.length, 10);
  await server.close();
});
