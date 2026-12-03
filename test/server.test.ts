import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { rootOf } from '../src/continuity.ts';
import { exploreVerification } from '../src/explore-render.ts';
import { createState, startServer } from '../src/public-server.ts';
import { renderPage } from '../src/render.ts';
import type { ExplorerCheckpoint, ExplorerView } from '../src/semantics.ts';
import { loadSnapshot } from '../src/snapshot.ts';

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
  const emptyReview = await fetch(`${base}/reconciliation?review=recorded`);
  const emptyReviewHtml = await emptyReview.text();
  assert.equal(emptyReviewHtml.includes('Review note recorded'), false);
  assert.match(emptyReviewHtml, /No review notes are stored/);
  const fileJurisdictions = await fetch(`${base}/jurisdictions`);
  const fileJurisdictionHtml = await fileJurisdictions.text();
  assert.match(fileJurisdictionHtml, /us-fl/);
  assert.match(fileJurisdictionHtml, /not imported/);
  assert.equal(fileJurisdictionHtml.includes('us-fl-sanford'), false);
  assert.equal(fileJurisdictionHtml.includes('us-fl-seminole-county'), false);
  const labJson = await fetch(`${base}/api/lab`).then((response) => response.json()) as { loaded: boolean; dispositions: { hypothesisId: string; disposition: string; activated: boolean; note: string }[] };
  assert.equal(labJson.loaded, true);
  const zeta = labJson.dispositions.find((row) => row.hypothesisId === 'H-ZETA-ENTROPY');
  assert.ok(zeta);
  assert.equal(zeta.activated, false);
  assert.ok(zeta.disposition.length > 0);
  assert.ok(zeta.note.length > 0);
  assert.equal(overview.status, 200);
  assert.match(html, /4500\.00 USD/);
  assert.match(html, /synthetic/i);
  assert.match(html, /No public observations are loaded/);
  const lab = await fetch(`${base}/lab`);
  const labHtml = await lab.text();
  assert.match(labHtml, /H-ZETA-ENTROPY/);
  assert.match(labHtml, /not activated/);
  const verification = await fetch(`${base}/verification`);
  assert.match(await verification.text(), /Check synthetic leaf/);
  const jurisdictions = await fetch(`${base}/api/jurisdictions`).then((response) => response.json()) as { synthetic: string[]; stored: string[] };
  assert.deepEqual(jurisdictions.synthetic, ['harbor-city']);
  assert.deepEqual(jurisdictions.stored, []);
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
  const form = await fetch(`${base}/api/reviews`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'anomalyId=duplicate-payment&explanation=same+payee+and+amount+on+one+date',
  });
  assert.equal(form.status, 303);
  assert.match(form.headers.get('location') ?? '', /^\/reconciliation\?review=recorded$/);
  const recorded = await fetch(`${base}/reconciliation?review=recorded`);
  const recordedHtml = await recorded.text();
  assert.match(recordedHtml, /Review note recorded/);
  assert.match(recordedHtml, /investigation-lead/);
  assert.match(recordedHtml, /duplicate-payment/);
  assert.match(recordedHtml, /not a finding of fraud/);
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

test('a public leaf check uses a stored checkpoint, and jurisdictions list only stored ids', () => {
  const texts = ['leaf-a', 'leaf-b', 'leaf-c'];
  const earlyRoot = rootOf(texts.slice(0, 2));
  const fullRoot = rootOf(texts);
  const checkpoint = (size: number, root: string): ExplorerCheckpoint => ({
    id: `cp-${size}`, ledgerId: 'ledger', root, size, domain: 'vfl-ledger-root-v1', sig: 'aa', signerPub: 'bb',
  });
  const view = {
    persistence: 'postgresql-reader',
    facts: [{ jurisdictionId: 'us-fl-sanford' }, { jurisdictionId: 'us-federal' }],
    edges: [],
    comparisons: [],
    coverage: [],
    anchors: [],
    checkpoint: checkpoint(2, earlyRoot),
    checkpoints: [checkpoint(2, earlyRoot), checkpoint(3, fullRoot)],
    witnesses: [],
    leafCanonicals: texts,
    journals: [],
    reviews: [],
  } as unknown as ExplorerView;
  const inside = exploreVerification(view, new URLSearchParams({ factIndex: '0' }));
  assert.match(inside, /Membership: Leaf 0 is inside the stored prefix of 2 leaves/);
  assert.match(inside, /Authenticity: the stored signature does not verify/);
  assert.match(inside, /Signer authorization: no policy table was loaded/);
  assert.match(inside, /Witness: no independent witness is stored for this prefix/);
  assert.match(inside, /Completeness: this checkpoint covers 2 of 3 loaded leaves/);
  assert.match(inside, new RegExp(earlyRoot));
  assert.equal(inside.includes('inside the continuity log'), false);
  const later = exploreVerification(view, new URLSearchParams({ factIndex: '2' }));
  assert.match(later, /Membership: Leaf 2 is inside the stored prefix of 3 leaves/);
  assert.match(later, /Completeness: this checkpoint covers every loaded leaf/);
  const tampered = exploreVerification({
    ...view,
    checkpoint: checkpoint(3, 'ab'.repeat(32)),
    checkpoints: [checkpoint(3, 'ab'.repeat(32))],
  }, new URLSearchParams({ factIndex: '0' }));
  assert.match(tampered, /does not match the stored prefix of 3 leaves/);
  const uncovered = exploreVerification({
    ...view,
    checkpoint: checkpoint(2, earlyRoot),
    checkpoints: [checkpoint(2, earlyRoot)],
  }, new URLSearchParams({ factIndex: '2' }));
  assert.match(uncovered, /No stored checkpoint covers this index/);
  const outside = exploreVerification(view, new URLSearchParams({ factIndex: '9' }));
  assert.match(outside, /not inside the loaded log of 3 leaves/);
  const snapshot = loadSnapshot(mkdtempSync(join(tmpdir(), 'vfl-jurisdictions-')));
  snapshot.explorer = view;
  const html = renderPage('/jurisdictions', snapshot, new URLSearchParams());
  assert.match(html, /us-fl-sanford/);
  assert.match(html, /us-federal/);
  assert.match(html, /Synthetic\. Not a government record/);
  assert.equal(html.includes('us-fl-seminole-county'), false);
  const emptyBanner = renderPage('/reconciliation', snapshot, new URLSearchParams({ review: 'recorded' }));
  assert.equal(emptyBanner.includes('Review note recorded'), false);
});
