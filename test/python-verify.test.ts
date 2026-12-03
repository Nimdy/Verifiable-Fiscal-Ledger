import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildHarbor } from '../src/harbor.ts';
import { observerBundle } from '../src/observer-evidence.ts';
import { makeFact, moneyFromLiteral } from '../src/semantics.ts';
import { freshKey, signCommitment } from '../src/sign.ts';

const python = 'verifier/.venv/bin/python';

test('the python verifier accepts a fresh bundle and rejects a changed leaf', () => {
  const harbor = buildHarbor();
  const bundle = {
    schema: 'vfl-evidence-bundle-v1',
    ledgerId: harbor.ledgerId,
    leaves: harbor.log.leaves.map((leaf) => Buffer.from(leaf).toString('hex')),
    checkpoint: harbor.final.checkpoint,
    witness: harbor.final.witness,
    earlier: harbor.early,
  };
  const dir = mkdtempSync(join(tmpdir(), 'vfl-bundle-'));
  const valid = join(dir, 'valid.json');
  writeFileSync(valid, JSON.stringify(bundle));
  const ok = spawnSync(python, ['verifier/vfl_verify.py', valid], { encoding: 'utf8' });
  assert.equal(ok.status, 0, `${ok.stdout}\n${ok.stderr}`);
  assert.match(ok.stdout, /verified/);
  const broken = structuredClone(bundle);
  broken.leaves[0] = Buffer.from('changed-leaf').toString('hex');
  const invalid = join(dir, 'invalid.json');
  writeFileSync(invalid, JSON.stringify(broken));
  const rejected = spawnSync(python, ['verifier/vfl_verify.py', invalid], { encoding: 'utf8' });
  assert.equal(rejected.status, 1, rejected.stdout);
  assert.match(rejected.stdout, /rejected/);
  console.log('python verifier qualification passed');
});

test('the python verifier accepts an observer bundle and rejects a bad anchor', () => {
  const money = moneyFromLiteral('10.00');
  const fact = makeFact({
    naturalKey: 'qualification|observer|sample',
    observationId: 'cc'.repeat(32),
    jurisdictionId: 'qualification-fixture',
    entityId: 'qualification-fixture',
    period: '2026-12-01',
    fiscalYear: '2027',
    basis: 'source-reported-aggregate',
    unit: money.unit,
    category: 'Observer sample',
    categoryRole: 'leaf',
    series: 'fixture:amount',
    eventType: 'receipt',
    recordKind: 'normalized-fact',
    literal: money.literal,
    figure: money.figure,
    unitNote: 'Qualification fixture.',
    sourceLocation: 'observer-fixture',
    parentId: null,
    accountCode: null,
    sequenceLevel: null,
    lineCode: null,
    revisionOf: null,
    flowClass: 'unknown',
  });
  const key = freshKey();
  const draft = observerBundle({
    persistence: 'postgresql-reader',
    facts: [fact],
    edges: [],
    comparisons: [],
    coverage: [],
    anchors: [],
    checkpoint: null,
    journals: [],
    reviews: [],
  });
  const signature = signCommitment('vfl-ledger-root-v1', 'observer-us', 'vfl-ledger-root-v1', draft.root, key.secretKey);
  const signed = observerBundle({
    persistence: 'postgresql-reader',
    facts: [fact],
    edges: [],
    comparisons: [],
    coverage: [],
    anchors: [],
    checkpoint: { id: 'cp1', ledgerId: 'observer-us', root: draft.root, size: 1, domain: signature.domain, sig: signature.sigHex, signerPub: signature.signerPubHex },
    journals: [],
    reviews: [],
  });
  const dir = mkdtempSync(join(tmpdir(), 'vfl-observer-'));
  const valid = join(dir, 'observer.json');
  writeFileSync(valid, JSON.stringify(signed.bundle));
  const ok = spawnSync(python, ['verifier/vfl_verify.py', valid], { encoding: 'utf8' });
  assert.equal(ok.status, 0, `${ok.stdout}\n${ok.stderr}`);
  assert.match(ok.stdout, /verified/);
  const broken = structuredClone(signed.bundle) as { anchor: { txInput: string; chainId: string; observedChainId: string; root: string } };
  broken.anchor = { txInput: 'not-the-message', chainId: '845845', observedChainId: '1', root: 'dd'.repeat(32) };
  const invalid = join(dir, 'bad-anchor.json');
  writeFileSync(invalid, JSON.stringify(broken));
  const rejected = spawnSync(python, ['verifier/vfl_verify.py', invalid], { encoding: 'utf8' });
  assert.equal(rejected.status, 1);
  assert.match(rejected.stdout, /anchor/);
});
