import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { balanceOf, JournalBook, reversalOf, withinEncodedBudget, type JournalEntry } from '../src/accounting.ts';
import { demonstrate } from '../src/adversary.ts';
import { canonicalJson, parseCanonical } from '../src/canonical.ts';
import { observerIsNotAJournal, fiscalRecord } from '../src/domain.ts';
import { observe } from '../src/evidence.ts';
import { formatExact } from '../src/format.ts';
import { assertEdge, recognizedDisbursement } from '../src/graph.ts';
import { buildHarbor } from '../src/harbor.ts';
import { extractJsonNumberLiteral, factsFromCsv, readFirstSheet, treasuryDebtFacts, usaSpendingAwardFacts } from '../src/ingest.ts';
import { consistencyProof, inclusionProof, merkleHash, sha256Hex, verifyConsistency, verifyInclusion } from '../src/merkle.ts';
import { exactAmount, exactFromDecimalLiteral, reportedAmount, reportedAsExact } from '../src/money.ts';
import { freshKey, signBody, verifySignature } from '../src/sign.ts';
import { bytesToHex } from '@noble/hashes/utils';
import { checkInclusion, conflictingRoots, payloadOmitted, verifyHistory } from '../src/witness.ts';

test('exact money rejects floats, scaled units, and excess precision', () => {
  assert.equal(exactFromDecimalLiteral('USD', 2, '41772.06').minor, '4177206');
  assert.equal(reportedAsExact(reportedAmount('USD', '1.2', 'millions', 2)), null);
  assert.throws(() => exactAmount('USD', 2, '1.2'), /canonical integer/);
  assert.throws(() => exactFromDecimalLiteral('USD', 2, '1.234'), /finer than/);
  assert.equal(formatExact(exactAmount('USD', 2, '450000')), '4500.00 USD');
});

test('canonical json rejects numbers, duplicate keys, and unsorted keys', () => {
  assert.equal(canonicalJson({ b: '1', a: true }), '{"a":true,"b":"1"}');
  assert.throws(() => canonicalJson({ n: 1 }), /numbers/);
  assert.throws(() => parseCanonical('{"b":"1","a":"2"}'), /sorted/);
  assert.throws(() => parseCanonical('{"a":"1","a":"2"}'), /duplicate/);
  assert.throws(() => parseCanonical('{"a":1}'), /numbers/);
  assert.throws(() => parseCanonical('{"a":"b\\/c"}'), /not canonical/);
});

test('journals balance, replay, reverse, and keep history', () => {
  const book = new JournalBook();
  const row = journal('j1', '100');
  const first = book.accept('k1', row);
  const replay = book.accept('k1', row);
  assert.equal(replay.status, 'replay');
  assert.equal(replay.stored.bodySha256, first.stored.bodySha256);
  assert.throws(() => book.accept('k1', journal('j2', '100')), /different payload/);
  const reversal = reversalOf(row, 'j1-r', '2026-01-03', '2026-01-04');
  book.accept('k2', reversal);
  assert.equal(book.get('j1')?.entry.postings[0]?.side, 'debit');
  const postings = book.asOf('2026-01-03', '2026-01-04').flatMap((item) => item.entry.postings);
  assert.equal(balanceOf(postings, 'expense', 'debit')?.minor, '0');
  assert.equal(book.asOf('2026-01-02', '2026-01-02').length, 1);
  assert.throws(() => book.accept('k3', journal('j3', '100', '99')), /not balanced/);
  assert.equal(withinEncodedBudget(exactAmount('USD', 2, '100'), exactAmount('USD', 2, '100')), true);
});

test('merkle inclusion and consistency hold for irregular sizes', () => {
  const leaves = Array.from({ length: 9 }, (_, index) => new TextEncoder().encode(`leaf-${index}`));
  for (let size = 1; size <= leaves.length; size += 1) {
    const slice = leaves.slice(0, size);
    const root = bytesToHex(merkleHash(slice));
    for (let index = 0; index < size; index += 1) {
      const proof = inclusionProof(slice, index);
      assert.equal(verifyInclusion(slice[index]!, index, proof, root, size), true);
      const mutated = new Uint8Array(slice[index]!);
      mutated[0] = (mutated[0] ?? 0) ^ 0xff;
      assert.equal(verifyInclusion(mutated, index, proof, root, size), false);
    }
    for (let earlier = 1; earlier <= size; earlier += 1) {
      const proof = consistencyProof(slice, earlier);
      const oldRoot = bytesToHex(merkleHash(slice.slice(0, earlier)));
      assert.equal(verifyConsistency(earlier, size, oldRoot, root, proof), true);
      if (earlier !== size) assert.equal(verifyConsistency(earlier, size, oldRoot, `${'0'.repeat(64)}`, proof), false);
    }
  }
  assert.equal(sha256Hex(leaves[0]!), createHash('sha256').update(leaves[0]!).digest('hex'));
});

test('signatures are domain separated and a witness detects truncation', () => {
  const key = freshKey();
  const body = new TextEncoder().encode('{"schema":"vfl-financial-record-v1"}');
  const signature = signBody('vfl-financial-record-v1', 'observer-us', 'vfl-financial-record-v1', body, key.secretKey);
  assert.equal(verifySignature(signature), true);
  assert.equal(verifySignature({ ...signature, domain: 'vfl-journal-entry-v1' }), false);
  const harbor = buildHarbor();
  const extended = verifyHistory(harbor.log.leaves, harbor.early.checkpoint, harbor.early.witness);
  assert.equal(extended.ok, true);
  assert.match(extended.reason, /extends/);
  const truncated = verifyHistory(harbor.log.leaves.slice(0, harbor.early.checkpoint.size - 1), harbor.early.checkpoint, harbor.early.witness);
  assert.equal(truncated.reason, 'truncation against a witnessed checkpoint');
  const replaced = harbor.log.leaves.slice();
  replaced[0] = new TextEncoder().encode('replaced');
  assert.equal(verifyHistory(replaced, harbor.early.checkpoint, harbor.early.witness).ok, false);
  const other = { ...harbor.final.checkpoint, root: 'ab'.repeat(32), size: harbor.final.checkpoint.size };
  assert.equal(conflictingRoots(harbor.final.checkpoint, other), true);
  assert.equal(payloadOmitted(sha256Hex(harbor.log.leaves[0]!), harbor.log.leaves.slice(1)), true);
  assert.equal(checkInclusion(harbor.log.leaves[0]!, 0, inclusionProof(harbor.log.leaves, 0), harbor.final.checkpoint.root, harbor.log.leaves.length), true);
});

test('the synthetic city balances without double-counting', () => {
  const harbor = buildHarbor();
  assert.equal(harbor.label, 'synthetic');
  assert.equal(harbor.serviceExpenditure.minor, '450000');
  assert.equal(harbor.recognizedDisbursements.minor, '450000');
  assert.equal(harbor.unobligated.minor, '3500000');
  assert.equal(harbor.unpaid.minor, '1550000');
  assert.equal(harbor.consolidatedFundBalance.minor, '9550000');
  assert.equal(harbor.withinBudget, true);
  assert.equal(harbor.early.checkpoint.size, 6);
  assert.equal(harbor.final.checkpoint.size, 10);
  const closed = harbor.book.asOf('2026-09-30', '2026-10-05').flatMap((row) => row.entry.postings);
  assert.equal(balanceOf(closed, 'expense-services', 'debit')?.minor, '0');
  assert.equal(balanceOf(closed, 'fund-balance-general', 'credit')?.minor, '9450000');
  assert.equal(balanceOf(closed, 'cash-general', 'debit')?.minor, '9450000');
  const statuses = harbor.comparisons.map((row) => row.status).sort();
  assert.deepEqual(statuses, ['discrepancy', 'incomparable-basis', 'matched']);
  assert.match(harbor.comparisons.find((row) => row.status === 'incomparable-basis')!.note, /not evidence of missing money/);
  assert.equal(harbor.anomalies.every((row) => row.determination === 'investigation-lead'), true);
  assert.throws(() => assertEdge({ ...harbor.edges[9]!, ruleId: 'verified' }), /cannot be labeled verified/);
  const withDuplicate = recognizedDisbursement(harbor.edges.map((edge) => edge.duplicateOf ? { ...edge, duplicateOf: null } : edge), 'USD', 2);
  assert.equal(withDuplicate.minor, '950000');
  assert.equal(harbor.settlements[0]?.simulated, true);
  assert.equal(harbor.records[0]?.mode, 'native');
});

test('public source text keeps exact literals and does not become a journal', () => {
  const raw = '{"data":[{"record_date":"2026-12-01","debt_held_public_amt":"33085391759486.58","intragov_hold_amt":"7764199411223.79","tot_pub_debt_out_amt":"40849591170710.37"}],"meta":{"count":1,"total-count":8445}}';
  const facts = treasuryDebtFacts(raw, 'obs-1');
  assert.equal(facts.length, 3);
  assert.equal(facts[0]?.figure && facts[0].figure.kind === 'exact' ? facts[0].figure.minor : '', '3308539175948658');
  const labeled = `${raw.slice(0, -1)},"meta":{"labels":{"debt_held_public_amt":"Debt Held by the Public"},"dataFormats":{"debt_held_public_amt":"$10.20"}}}`;
  const labeledFacts = treasuryDebtFacts(labeled, 'obs-1b');
  assert.equal(labeledFacts.length, 3);
  assert.equal(labeledFacts.every((fact) => fact.figure?.kind === 'exact'), true);
  const nulled = '{"data":[{"record_date":"2026-12-01","debt_held_public_amt":null,"intragov_hold_amt":"1.00","tot_pub_debt_out_amt":"1.005"}]}';
  const nullFacts = treasuryDebtFacts(nulled, 'obs-1c');
  assert.equal(nullFacts[0]?.figure?.kind, 'unavailable');
  assert.equal(nullFacts[2]?.figure?.kind, 'reported');
  assert.equal(facts[0]?.mode, 'observer');
  assert.throws(() => observerIsNotAJournal(facts[0]!), /not a native journal/);
  const award = '{"results":[{"Award ID":"ZL01","Recipient Name":"ULTIMATE KNOWLEDGE LLC","Award Amount":41772.06}]}';
  assert.deepEqual(extractJsonNumberLiteral(award, 'Award Amount'), ['41772.06']);
  const parsed = usaSpendingAwardFacts(award, 'obs-2');
  assert.equal(parsed.facts[0]?.figure && parsed.facts[0].figure.kind === 'exact' ? parsed.facts[0].figure.minor : '', '4177206');
  assert.match(parsed.facts[0]!.label, /Not a disbursement/);
  const csv = factsFromCsv('id,label,amount,unit\nr1,Payroll,1.2,millions\nr2,Fee,10.00,ones\n', 'obs-3');
  assert.equal(csv.facts[0]?.figure?.kind, 'reported');
  assert.equal(csv.facts[1]?.figure && csv.facts[1].figure.kind === 'exact' ? csv.facts[1].figure.minor : '', '1000');
  const restricted = observe({
    publisher: 'fixture',
    origin: 'file://fixture',
    datasetId: 'secret',
    retrievedAt: '2026-12-02T00:00:00Z',
    period: null,
    request: {},
    pagination: { page: null, pageSize: null, totalCount: null, fetchedCount: 0 },
    sourceVersion: null,
    bytes: new TextEncoder().encode('ssn 123-45-6789'),
    parserVersion: 'vfl-ingest-1',
    mappingVersion: 'vfl-map-1',
    recordCount: 1,
    rejectedCount: 0,
    coverageGap: 'fixture',
  });
  assert.equal(restricted.publicBytes, null);
  assert.equal(restricted.observation.status, 'refused-restricted');
});

test('a stored spreadsheet number is not rewritten as cents', () => {
  const xml = `<?xml version="1.0"?><worksheet><sheetData><row><c r="B4"><v>76.900000000000006</v></c></row></sheetData></worksheet>`;
  const bytes = storedZip({ 'xl/worksheets/sheet1.xml': xml });
  const cells = readFirstSheet(bytes);
  assert.equal(cells[0]?.literal, '76.900000000000006');
  assert.equal(cells[0]?.type, 'number-literal');
});

test('adversary demonstrations are rejected', () => {
  for (const kind of ['unbalanced', 'replay', 'unauthorized', 'same-person-approval', 'bad-signature', 'omitted', 'truncation', 'conflict']) {
    const result = demonstrate(kind);
    assert.equal(result.rejected, true, `${kind} ${result.reason}`);
  }
});

test('a financial record rejects a numeric figure', () => {
  assert.throws(() => fiscalRecord({
    schema: 'vfl-financial-record-v1',
    kind: 'disbursement',
    mode: 'observer',
    id: 'bad',
    ledgerId: 'observer-us',
    jurisdictionId: 'us-federal',
    period: null,
    label: 'bad',
    figure: { kind: 'exact', currency: 'usd', scale: 2, minor: '1' } as never,
    sourceIds: ['s'],
    authority: 'native-policy',
  }), /observer record cannot claim native/);
});

function journal(id: string, debit: string, credit = debit): JournalEntry {
  return {
    schema: 'vfl-journal-v1',
    id,
    ledgerId: 'unit',
    jurisdictionId: 'unit-city',
    effectiveOn: '2026-01-02',
    recordedAt: '2026-01-02',
    policyId: 'unit-policy',
    corrects: null,
    reverses: null,
    memo: 'unit',
    postings: [
      { accountId: 'expense', fundId: 'general', side: 'debit', amount: exactAmount('USD', 2, debit) },
      { accountId: 'cash', fundId: 'general', side: 'credit', amount: exactAmount('USD', 2, credit) },
    ],
  };
}

function storedZip(files: Record<string, string>): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = new TextEncoder().encode(name);
    const data = new TextEncoder().encode(text);
    const header = new Uint8Array(30 + nameBytes.length);
    header.set([0x50, 0x4b, 0x03, 0x04]);
    header[8] = 0;
    writeU32(header, 18, data.length);
    header[26] = nameBytes.length;
    header.set(nameBytes, 30);
    parts.push(header, data);
  }
  const central = new Uint8Array([0x50, 0x4b, 0x05, 0x06]);
  parts.push(central);
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function writeU32(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >> 8) & 0xff;
  bytes[offset + 2] = (value >> 16) & 0xff;
  bytes[offset + 3] = (value >> 24) & 0xff;
}
