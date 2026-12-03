import assert from 'node:assert/strict';
import test from 'node:test';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import {
  assurances,
  hashArtifact,
  markPublished,
  openAdmission,
  openInitialAdmission,
  verifyInitialConsistency,
  refuseBlindSignature,
  resumeAdmission,
  signAdmission,
  verifyAdmissionConsistency,
  verifyAdmissionEvidence,
  witnessAdmission,
  type EvidenceLeaf,
} from '../src/admission.ts';
import type { Policy } from '../src/authority.ts';
import { readBudgetLine } from '../src/budget-monitor.ts';
import { rootOf } from '../src/continuity.ts';
import { correctedPartition, explainOutlayPartition } from '../src/investigate.ts';
import { runtimeIdentity } from '../src/runtime-identity.ts';
import { makeFact, moneyFromLiteral, type ExplorerFact } from '../src/semantics.ts';
import { freshKey, signCommitment, type SignatureRecord } from '../src/sign.ts';
import { cursorMayAdvance, sourceDue } from '../src/sync.ts';

test('admission signs only a verified suffix and keeps the witness independent', () => {
  assert.throws(() => refuseBlindSignature({ coverEveryStoredLeafWithoutABatch: true }), /without an admitted batch/);
  const signer = freshKey();
  const witnessKey = freshKey();
  const artifact = utf8ToBytes('source-bytes');
  const first = evidence(1, 'leaf-1', artifact);
  const second = evidence(2, 'leaf-2', artifact);
  const third = evidence(3, 'leaf-3', artifact);
  const canonicals = [first.canonical, second.canonical, third.canonical];
  const previous = signedPrefix([first.canonical], signer.secretKey);
  assert.throws(() => openAdmission({
    id: 'whole-log',
    ledgerId: 'observer-us',
    fromPosition: 1,
    throughPosition: 3,
    previous: { size: previous.size, root: previous.root, seq: 1 },
    leafCount: 3,
  }), /first leaf after/);
  const opened = openAdmission({
    id: 'batch-2',
    ledgerId: 'observer-us',
    fromPosition: 2,
    throughPosition: 2,
    previous: { size: 1, root: previous.root, seq: 1 },
    leafCount: 3,
  });
  const missing = verifyAdmissionEvidence(opened, [{ ...second, artifactSha256: hashArtifact(artifact) }], new Map());
  assert.equal(missing.status, 'rejected');
  assert.equal(missing.checkpoint, null);
  const verified = verifyAdmissionEvidence(opened, [second], new Map([['obs', artifact]]));
  assert.equal(verified.status, 'evidence-verified');
  const consistent = verifyAdmissionConsistency(verified, canonicals, previous.signature);
  assert.equal(consistent.status, 'consistent');
  assert.throws(() => signAdmission(verified, canonicals, signer.secretKey, policy(signer.publicKey, witnessKey.publicKey)), /not consistent/);
  const signed = signAdmission(consistent, canonicals, signer.secretKey, policy(signer.publicKey, witnessKey.publicKey));
  const combined: Policy = {
    schema: 'vfl-policy-v1',
    id: 'observer-admission',
    ledgerId: 'observer-us',
    signers: [{ publicKey: signer.publicKey, operations: ['sign-checkpoint', 'witness-checkpoint'] }],
    separation: [['sign-checkpoint', 'witness-checkpoint']],
  };
  assert.throws(() => witnessAdmission(signed, canonicals, signer.secretKey, combined), /separation/);
  const witnessed = witnessAdmission(signed, canonicals, witnessKey.secretKey, policy(signer.publicKey, witnessKey.publicKey));
  assert.notEqual(witnessed.witness?.witnessPubHex, signed.checkpoint?.signature.signerPubHex);
  const published = markPublished(witnessed);
  assert.equal(published.status, 'published');
  const changed = canonicals.slice();
  changed[1] = 'leaf-2 ';
  const resumed = resumeAdmission(signed, changed, [second], new Map([['obs', artifact]]), previous.signature);
  assert.equal(resumed.status, 'rejected');
  const continued = resumeAdmission(signed, canonicals, [second], new Map([['obs', artifact]]), previous.signature);
  assert.equal(continued.status, 'signed');
  const secondBatch = openAdmission({
    id: 'batch-3',
    ledgerId: 'observer-us',
    fromPosition: 3,
    throughPosition: 3,
    previous: { size: 2, root: published.root!, seq: 2 },
    leafCount: 3,
  });
  const again = signAdmission(
    verifyAdmissionConsistency(verifyAdmissionEvidence(secondBatch, [third], new Map([['obs', artifact]])), canonicals, published.checkpoint!.signature),
    canonicals,
    signer.secretKey,
    policy(signer.publicKey, witnessKey.publicKey),
  );
  const initial = verifyInitialConsistency(
    verifyAdmissionEvidence(openInitialAdmission({ id: 'first', ledgerId: 'observer-us', throughPosition: 1, leafCount: 1 }), [first], new Map([['obs', artifact]])),
    [first.canonical],
  );
  assert.equal(initial.status, 'consistent');
  assert.equal(initial.root, rootOf([first.canonical]));
  assert.equal(again.checkpoint?.size, 3);
  assert.equal(again.checkpoint?.seq, 3);
  const labels = assurances({ hasFact: true, hasLeaf: true, position: 3, signedThrough: 2, witnessedThrough: 2, anchorCoversPosition: false, reconciled: true });
  assert.deepEqual(labels, ['observed', 'committed', 'reconciled']);
  assert.equal(labels.includes('checkpoint-covered'), false);
  assert.equal(labels.includes('witnessed'), false);
});

test('budget readings keep the document class and do not invent a join', () => {
  const adopted = budget('adopted-budget', 'Ad valorem taxes', '10.00');
  const proposed = budget('tentative-budget', 'Taxes', '20.00');
  const amended = budget('budget-amendment', 'General fund amendment', '5.00');
  const millage = budget('millage-rate', 'Operating millage', null);
  const transfer = budget('adopted-budget', 'Interfund transfer', '3.00');
  assert.equal(readBudgetLine(adopted).budgetClass, 'adopted');
  assert.equal(readBudgetLine(proposed).budgetClass, 'proposed');
  assert.equal(readBudgetLine(amended).budgetClass, 'amended');
  assert.equal(readBudgetLine(millage).budgetClass, 'millage');
  assert.equal(readBudgetLine(transfer).budgetClass, 'transfer');
  assert.equal(readBudgetLine(adopted).comparisonEstablished, false);
  assert.match(readBudgetLine(adopted).comparisonReason, /No budget-to-actual comparison is established/);
  assert.equal(readBudgetLine(adopted).sourceLocation, 'sanford.pdf#page=4');
});

test('the corrected Table 5 mapping leaves the historical finding unchanged', () => {
  const rows = [
    line('Total On-Budget', '5578367451526.44', '5692'),
    line('Total On-Budget', '-1627486700338.27', '5695'),
    line('Total Off-Budget', '1431606215522.86', '5693'),
    line('Total Off-Budget', '-147870580395.60', '5697'),
    line('Total Outlays', '7009973667049.30', '5691', 'total'),
  ];
  const finding = explainOutlayPartition(rows, '2025-09-30', 'fytd:net-outlay:t5');
  const before = JSON.stringify(finding);
  const corrected = correctedPartition(finding);
  assert.equal(JSON.stringify(finding), before);
  assert.equal(finding.classification, 'mapping-defect');
  assert.equal(corrected.interpretation, 'reproduces-published-total');
  assert.equal(corrected.onLine, '5692');
  assert.equal(corrected.offLine, '5693');
  assert.equal(corrected.independentSum, '7009973667049.30');
  assert.equal(rows[0]!.literal, '5578367451526.44');
});

test('sync cursors and schedules do not treat a failure as progress', () => {
  assert.equal(cursorMayAdvance('updated'), true);
  assert.equal(cursorMayAdvance('unchanged'), true);
  assert.equal(cursorMayAdvance('failed'), false);
  assert.equal(cursorMayAdvance('incomplete'), false);
  assert.equal(cursorMayAdvance('unavailable'), false);
  assert.equal(sourceDue({ enabled: true, minIntervalHours: 24, cursorUpdatedAt: null, now: '2026-12-03T00:00:00Z' }), true);
  assert.equal(sourceDue({ enabled: true, minIntervalHours: 24, cursorUpdatedAt: '2026-12-03T00:00:00Z', now: '2026-12-03T12:00:00Z' }), false);
  assert.equal(sourceDue({ enabled: true, minIntervalHours: 24, cursorUpdatedAt: '2026-12-02T00:00:00Z', now: '2026-12-03T00:00:00Z' }), true);
  assert.equal(sourceDue({ enabled: false, minIntervalHours: 24, cursorUpdatedAt: null, now: '2026-12-03T00:00:00Z' }), false);
  assert.equal(runtimeIdentity({ VFL_REVISION: 'abc' }).revisionSource, 'unidentified');
  assert.equal(runtimeIdentity({ VFL_REVISION: '9d3568a'.padEnd(40, '0') }).revision, `${'9d3568a'.padEnd(40, '0')}`);
});

function policy(signer: string, witness: string): Policy {
  return {
    schema: 'vfl-policy-v1',
    id: 'observer-admission',
    ledgerId: 'observer-us',
    signers: [
      { publicKey: signer, operations: ['sign-checkpoint'] },
      { publicKey: witness, operations: ['witness-checkpoint'] },
    ],
    separation: [['sign-checkpoint', 'witness-checkpoint']],
  };
}

function evidence(position: number, text: string, artifact: Uint8Array): EvidenceLeaf {
  return {
    position,
    factId: `f${position}`,
    canonical: text,
    bodySha256: bytesToHex(sha256(utf8ToBytes(text))),
    observationId: 'obs',
    artifactSha256: hashArtifact(artifact),
  };
}

function signedPrefix(canonicals: string[], secretKey: Uint8Array): { size: number; root: string; signature: SignatureRecord } {
  const root = rootOf(canonicals);
  return { size: canonicals.length, root, signature: signCommitment('vfl-ledger-root-v1', 'observer-us', 'vfl-ledger-root-v1', root, secretKey) };
}

function budget(basis: string, category: string, literal: string | null): ExplorerFact {
  const money = moneyFromLiteral(literal, false);
  return makeFact({
    naturalKey: `budget|${basis}|${category}`,
    observationId: 'obs',
    jurisdictionId: 'us-fl-sanford',
    entityId: 'sanford',
    period: '2026-09-30',
    fiscalYear: '2026',
    basis,
    unit: money.unit,
    category,
    categoryRole: 'total',
    series: 'budget-test',
    eventType: 'budget',
    recordKind: 'budget',
    literal: money.literal,
    figure: money.figure,
    unitNote: 'printed token',
    sourceLocation: 'sanford.pdf#page=4',
    parentId: null,
    accountCode: null,
    sequenceLevel: null,
    lineCode: null,
    revisionOf: null,
    flowClass: 'aggregate-flow',
  });
}

function line(category: string, literal: string, lineCode: string, role: ExplorerFact['categoryRole'] = 'parent'): ExplorerFact {
  const money = moneyFromLiteral(literal, false);
  return makeFact({
    naturalKey: `t5|${lineCode}|${category}`,
    observationId: 'obs',
    jurisdictionId: 'us-federal',
    entityId: 'us-treasury',
    period: '2025-09-30',
    fiscalYear: '2025',
    basis: 'source-reported-aggregate',
    unit: 'USD',
    category,
    categoryRole: role,
    series: 'fytd:net-outlay:t5',
    eventType: 'outlay',
    recordKind: 'normalized-fact',
    literal,
    figure: money.figure,
    unitNote: 'stored',
    sourceLocation: `line ${lineCode}`,
    parentId: null,
    accountCode: null,
    sequenceLevel: '1',
    lineCode,
    revisionOf: null,
    flowClass: 'aggregate-flow',
  });
}
