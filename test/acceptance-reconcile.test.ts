import assert from 'node:assert/strict';
import test from 'node:test';
import { exploreMonitoring, exploreVerification, storedCoverage } from '../src/explore-render.ts';
import { buildAlerts } from '../src/monitoring.ts';
import { freshKey, signCommitment } from '../src/sign.ts';
import type { ExplorerCheckpoint, ExplorerFact, ExplorerView } from '../src/semantics.ts';
import { rootOf } from '../src/continuity.ts';
import { signWitness } from '../src/witness.ts';

function money(id: string, category: string, role: ExplorerFact['categoryRole'], line: string | null, literal: string, minor: string, series = 'fytd:net-outlay:t5', observationId = 'obs-table5'): ExplorerFact {
  return {
    schema: 'vfl-explorer-fact-v1',
    id,
    naturalKey: id,
    observationId,
    jurisdictionId: 'us-federal',
    entityId: 'treasury',
    period: '2025-09-30',
    fiscalYear: '2025',
    basis: 'source-reported',
    unit: 'USD',
    category,
    categoryRole: role,
    series,
    eventType: 'outlay',
    recordKind: 'flow',
    literal,
    figure: { kind: 'exact', currency: 'USD', scale: 2, minor },
    unitNote: 'exact USD',
    sourceLocation: 'mts#table',
    parentId: null,
    accountCode: null,
    sequenceLevel: null,
    lineCode: line,
    revisionOf: null,
    verificationStatus: 'source-literal-preserved',
    flowClass: 'aggregate-flow',
  };
}

function view(facts: ExplorerFact[], extra: Partial<ExplorerView> = {}): ExplorerView {
  return {
    persistence: 'postgresql-reader',
    facts,
    edges: [],
    comparisons: [],
    coverage: [],
    anchors: [],
    checkpoint: null,
    journals: [],
    reviews: [],
    ...extra,
  };
}

test('record alerts link facts, source evidence, and rules; coverage alerts link the dataset', () => {
  const facts = [
    money('f-total', 'Total Outlays', 'total', '5691', '10.00', '1000'),
    money('f-on', 'Total On-Budget', 'parent', '5692', '6.00', '600'),
    money('f-off', 'Total Off-Budget', 'parent', '5693', '4.00', '400'),
    money('f-on-other', 'Total On-Budget', 'parent', '5695', '1.00', '100'),
    money('f-off-other', 'Total Off-Budget', 'parent', '5697', '2.00', '200'),
    money('f-receipt', 'Total -- Receipts', 'total', null, '20.00', '2000', 'fytd:net-receipt:t4', 'obs-t4'),
  ];
  facts[5]!.period = '2026-10-31';
  const snapshot = view(facts, {
    comparisons: [
      { id: 'cmp-t5', period: '2025-09-30', status: 'discrepancy', leftLabel: 'Total On-Budget plus Total Off-Budget', rightLabel: 'Total Outlays', note: 'historical name match', observationId: 'obs-table5' },
      { id: 'cmp-none', period: '1999-01-01', status: 'discrepancy', leftLabel: 'alpha', rightLabel: 'beta', note: 'no stored fact', observationId: 'obs-missing' },
    ],
    coverage: [
      { id: 'cov-gap', jurisdictionId: 'us-federal', datasetId: 'mts_table_5', note: 'rows omitted', fetchedCount: 7, totalCount: 10, omittedCount: 3 },
      { id: 'cov-closed', jurisdictionId: 'us-federal', datasetId: 'closed', note: 'complete', fetchedCount: 2, totalCount: 2, omittedCount: 0 },
    ],
    sourceObservations: [{ id: 'obs-table5', datasetId: 'mts_table_5', sourceUrl: 'https://example.test/t5', contentSha256: 'aa', retrievedAt: '2026-01-01T00:00:00Z' }],
  });
  const alerts = buildAlerts(snapshot);
  const partition = alerts.find((alert) => alert.id === 'alert-t5-2025-09-30');
  assert.ok(partition);
  const factHrefs = partition.links.filter((link) => link.kind === 'fact').map((link) => link.href);
  assert.deepEqual(factHrefs.sort(), ['/facts/f-off', '/facts/f-on', '/facts/f-total']);
  assert.equal(partition.links.some((link) => link.kind === 'source' && link.href === '/sources/obs-table5'), true);
  assert.equal(partition.links.some((link) => link.kind === 'rule' && link.href === '/monitoring#rule-table5-partition'), true);
  const coverage = alerts.find((alert) => alert.id === 'alert-cov-cov-gap');
  assert.ok(coverage);
  assert.equal(coverage.links.some((link) => link.kind === 'fact'), false);
  assert.equal(coverage.links.some((link) => link.href === '/sources#dataset-mts_table_5'), true);
  assert.equal(coverage.links.some((link) => link.href === '/sources#coverage-cov-gap'), true);
  assert.equal(alerts.some((alert) => alert.id === 'alert-cov-cov-closed'), false);
  const orphan = alerts.find((alert) => alert.id === 'alert-cmp-cmp-none');
  assert.ok(orphan);
  assert.equal(orphan.links.some((link) => link.kind === 'fact'), false);
  const html = exploreMonitoring(snapshot, new URLSearchParams());
  assert.match(html, /href="\/facts\/f-on"/);
  assert.match(html, /href="\/facts\/f-off"/);
  assert.match(html, /href="\/facts\/f-total"/);
  assert.equal(html.includes('/facts/f-on-other'), false);
  assert.match(html, /id="rule-table5-partition"/);
  assert.match(html, /No stored fact id matches this alert/);
  const coverageHtml = storedCoverage(snapshot);
  assert.match(coverageHtml, /id="coverage-cov-gap"/);
  assert.match(coverageHtml, /id="dataset-mts_table_5"/);
  assert.match(html, /href="\/sources#coverage-cov-gap"/);
  const freshness = alerts.find((alert) => alert.id === 'alert-freshness-mts');
  assert.ok(freshness);
  assert.equal(freshness.links.some((link) => link.href === '/facts/f-receipt'), true);
  assert.equal(freshness.links.some((link) => link.href === '/sources/obs-t4'), true);
});

test('a covering checkpoint keeps membership, signature, authorization, witness, and completeness apart', () => {
  const texts = ['leaf-a', 'leaf-b', 'leaf-c'];
  const root = rootOf(texts.slice(0, 2));
  const signer = freshKey();
  const witnessKey = freshKey();
  const signature = signCommitment('vfl-ledger-root-v1', 'observer-us', 'vfl-ledger-root-v1', root, signer.secretKey);
  const witnessed = signWitness({
    ledgerId: 'observer-us',
    seq: 1,
    size: 2,
    root,
    profile: 'vfl-ed25519-sha256-1',
    signature,
  }, witnessKey.secretKey);
  const checkpoint: ExplorerCheckpoint = {
    id: 'cp-2',
    ledgerId: 'observer-us',
    root,
    size: 2,
    domain: 'vfl-ledger-root-v1',
    sig: signature.sigHex,
    signerPub: signature.signerPubHex,
  };
  const base = view([], {
    checkpoint,
    checkpoints: [checkpoint],
    witnesses: [{
      id: 'w-2',
      ledgerId: witnessed.ledgerId,
      seq: witnessed.seq,
      size: witnessed.size,
      root: witnessed.root,
      sig: witnessed.sigHex,
      witnessPub: witnessed.witnessPubHex,
    }],
    leafCanonicals: texts,
    policyKeys: [
      { ledgerId: 'observer-us', publicKey: signer.publicKey, operation: 'sign-checkpoint' },
      { ledgerId: 'observer-us', publicKey: witnessKey.publicKey, operation: 'witness-checkpoint' },
    ],
  });
  const html = exploreVerification(base, new URLSearchParams({ factIndex: '0' }));
  assert.match(html, /Membership: Leaf 0 is inside the stored prefix of 2 leaves/);
  assert.match(html, /Authenticity: the stored ed25519 signature verifies/);
  assert.match(html, /Signer authorization: the stored policy records this signer public key for sign-checkpoint on ledger observer-us/);
  assert.match(html, /Ledger identity: this checkpoint names ledger observer-us/);
  assert.match(html, /The witness signature verifies/);
  assert.match(html, /The witness key differs from the signer key/);
  assert.match(html, /The policy records this witness key for witness-checkpoint/);
  assert.match(html, /Completeness: this checkpoint covers 2 of 3 loaded leaves/);
  assert.match(html, /A valid signature is not legal authority/);
  const flipped = `${signature.sigHex.slice(0, -1)}${signature.sigHex.endsWith('0') ? '1' : '0'}`;
  const tampered = exploreVerification({
    ...base,
    checkpoint: { ...checkpoint, sig: flipped },
    checkpoints: [{ ...checkpoint, sig: flipped }],
  }, new URLSearchParams({ factIndex: '0' }));
  assert.match(tampered, /Membership: Leaf 0 is inside the stored prefix of 2 leaves/);
  assert.match(tampered, /Authenticity: the stored signature does not verify/);
  const unauthorized = exploreVerification({ ...base, policyKeys: [] }, new URLSearchParams({ factIndex: '0' }));
  assert.match(unauthorized, /Authenticity: the stored ed25519 signature verifies/);
  assert.match(unauthorized, /no stored policy grants this signer public key the sign-checkpoint operation/);
  assert.match(unauthorized, /No stored policy grants this witness key the witness-checkpoint operation/);
});
