import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { utf8ToBytes } from '@noble/hashes/utils';
import { anchorMatches, anchorMessage } from '../src/anchor.ts';
import { floridaWorkbookFacts } from '../src/edr-workbook.ts';
import { sha256Hex } from '../src/merkle.ts';
import { addExact, type ExactAmount } from '../src/money.ts';
import { assertPagesComplete, mtsFacts, partitionReconciliation, receiptCategoryReconciliation, type PageMeta } from '../src/mts.ts';
import { buildUsaObservation, FREEZE_SHA256 } from '../src/phase2-ingest.ts';
import {
  currentFacts,
  linkRevision,
  makeFact,
  monthlyNotFytd,
  moneyFromLiteral,
  pooledReceiptTouchesAward,
  seriesCompatible,
  sumExactFacts,
  type ExplorerFact,
} from '../src/semantics.ts';

const observation = 'ab'.repeat(32);

test('monthly_not_fytd', () => {
  assert.equal(seriesCompatible('monthly', 'fytd'), false);
  assert.equal(monthlyNotFytd(), true);
});

test('the FY2025 Table 4 close keeps receipt categories distinct from the published total', () => {
  const raw = readFileSync('test/fixtures/mts/table4-fy2025-close.json', 'utf8');
  const parsed = mtsFacts([raw], observation, '4');
  assert.equal(parsed.parsedRows, 57);
  const net = parsed.facts.filter((fact) => fact.series === 'fytd:net-receipt:t4' && fact.period === '2025-09-30');
  const total = one(net, 'Total -- Receipts');
  assert.equal(total.categoryRole, 'total');
  assert.equal(total.literal, '5234616386315.43');
  assert.equal(total.figure?.kind === 'exact' ? total.figure.minor : '', '523461638631543');
  const check = receiptCategoryReconciliation(parsed.facts, '2025-09-30', 'fytd:net-receipt:t4', observation);
  assert.equal(check.status, 'matched');
  const partition = partitionReconciliation(parsed.facts, '2025-09-30', 'fytd:net-receipt:t4', 'Total -- On-Budget', 'Total -- Off-Budget', 'Total -- Receipts', observation);
  assert.equal(partition.status, 'matched');
  const grossChildren = ['102', '105', '110'].map((line) => exact(parsed.facts, 'fytd:gross-receipt:t4', line));
  const grossTotal = exact(parsed.facts, 'fytd:gross-receipt:t4', '120');
  const summed = grossChildren.reduce((left, right) => addExact(left, right));
  assert.equal(summed.minor, grossTotal.minor);
  assert.equal(grossTotal.minor, '298331248010050');
  const header = parsed.facts.find((fact) => fact.category === 'Individual Income Taxes' && fact.categoryRole === 'header');
  assert.equal(header?.figure?.kind, 'unavailable');
  assert.equal(header?.literal, null);
  const monthly = parsed.facts.find((fact) => fact.series === 'monthly:net-receipt:t4' && fact.category === 'Total -- Receipts');
  assert.ok(monthly);
  assert.throws(() => sumExactFacts([total, monthly!]), /not added together/);
  const corporation = one(net, 'Corporation Income Taxes');
  assert.equal(corporation.categoryRole, 'leaf');
  assert.throws(() => sumExactFacts([total, corporation]), /parent and child/);
  assert.equal(parsed.facts.some((fact) => fact.series.includes('monthly') && fact.series.includes('fytd')), false);
});

test('Table 5 program lines are counted and not stored', () => {
  const page = JSON.stringify({
    data: [
      row('Office supplies', '9', 'D', '4', '5.00'),
      row('Total Outlays', '1', 'T', '1', '9.00'),
    ],
  });
  const parsed = mtsFacts([page], observation, '5');
  assert.equal(parsed.omittedRows, 1);
  assert.equal(parsed.facts.some((fact) => fact.category === 'Office supplies'), false);
  assert.equal(parsed.facts.some((fact) => fact.category === 'Total Outlays' && fact.categoryRole === 'total'), true);
});

test('a short page list is incomplete', () => {
  const meta: PageMeta = { count: 1, totalCount: 2, totalPages: 2 };
  assert.throws(() => assertPagesComplete([meta], 1), /total-pages|total-count/);
});

test('Florida workbooks keep fund totals, per capita, and account codes apart', () => {
  for (const file of ['seminole-rev.xlsx', 'seminole-exp.xlsx', 'sanford-rev.xlsx', 'sanford-exp.xlsx']) {
    const bytes = new Uint8Array(readFileSync(join('test/fixtures/florida', file)));
    const parsed = floridaWorkbookFacts(bytes, file, observation);
    assert.ok(parsed.sheets >= 2, file);
    assert.equal(parsed.identityRule, 'edr-labeled-funds-sum-to-total-account-v1', file);
    const place = file.startsWith('seminole') ? 'us-fl-seminole-county' : 'us-fl-sanford';
    const event = file.includes('-exp') ? 'expenditure' : 'revenue';
    assert.ok(parsed.facts.every((fact) => fact.jurisdictionId === place), file);
    assert.ok(parsed.facts.some((fact) => fact.eventType === event && fact.series === 'row-total' && fact.figure?.kind === 'exact'), file);
    assert.ok(parsed.facts.some((fact) => fact.series === 'per-capita' && fact.figure === null), file);
    assert.ok(parsed.facts.some((fact) => fact.series === 'account-code' && fact.figure === null), file);
    assert.equal(parsed.facts.some((fact) => fact.series === 'per-capita' && fact.figure?.kind === 'exact'), false);
    const parent = parsed.facts.find((fact) => fact.series === 'row-total' && fact.categoryRole === 'parent' && fact.figure?.kind === 'exact');
    const leaf = parsed.facts.find((fact) => fact.series === 'row-total' && fact.categoryRole === 'leaf' && fact.figure?.kind === 'exact');
    if (parent && leaf) assert.throws(() => sumExactFacts([parent, leaf]), /parent and child/);
  }
  const seminole = floridaWorkbookFacts(new Uint8Array(readFileSync('test/fixtures/florida/seminole-rev.xlsx')), 'seminole-rev.xlsx', observation);
  const adValorem = seminole.facts.find((fact) => fact.category === 'Ad Valorem Taxes' && fact.series === 'fund:General' && fact.fiscalYear === '2024' && fact.figure?.kind === 'exact');
  assert.equal(adValorem?.literal, '232721050');
  const code = seminole.facts.find((fact) => fact.category === 'Ad Valorem Taxes' && fact.series === 'account-code' && fact.fiscalYear === '2024');
  assert.equal(code?.literal, '311');
  assert.equal(code?.figure, null);
  assert.equal(seminole.facts.some((fact) => fact.series.startsWith('fund:') && fact.literal === 'Ad Valorem Taxes'), false);
  const years = new Set(seminole.facts.map((fact) => fact.fiscalYear));
  assert.deepEqual([...years].sort(), ['2022', '2023', '2024']);
  const sanfordExp = floridaWorkbookFacts(new Uint8Array(readFileSync('test/fixtures/florida/sanford-exp.xlsx')), 'sanford-exp.xlsx', observation);
  assert.ok(sanfordExp.facts.some((fact) => fact.fiscalYear === '2025' && fact.eventType === 'expenditure'));
});

test('the USAspending fixture hashes the OCDS bytes and does not invent payments', () => {
  const freeze = readFileSync('evidence/public-sources/usaspending-qualification-freeze.json');
  assert.equal(sha256Hex(new Uint8Array(freeze)), FREEZE_SHA256);
  const search = JSON.stringify({
    results: [{ 'Award ID': 'ABC', 'Recipient Name': 'Blue', 'Award Amount': 1711442.59, 'Awarding Agency': 'Department of the Treasury', generated_internal_id: 'CONT_AWD_TEST_2050' }],
  });
  const accounts = JSON.stringify({
    results: [{ code: '020-4159', name: 'Sample account', amount: 2552834255.33, total_outlays: null }],
  });
  const detail = JSON.stringify({
    generated_unique_award_id: 'CONT_AWD_TEST_2050',
    total_obligation: 1711442.59,
    total_outlay: 375594.47,
    total_account_obligation: -0.03,
    total_account_outlay: 375594.47,
    base_and_all_options: 3999999.97,
    piid: 'TIRNO',
    description: 'support',
    recipient: { recipient_name: 'BLUE CANOPY GROUP, LLC' },
    awarding_agency: { name: 'Internal Revenue Service' },
    funding_agency: { name: 'Departmental Offices' },
    total_subaward_amount: null,
  });
  const transactions = JSON.stringify({
    results: [
      { id: 'tx1', action_date: '2025-01-15', action_type: 'B', modification_number: '0', description: 'base', federal_action_obligation: 100.0 },
      { id: 'tx2', action_date: '2025-02-01', action_type: 'C', modification_number: 'P00001', description: 'mod', federal_action_obligation: -0.03 },
    ],
    page_metadata: { hasNext: false },
  });
  const subawards = JSON.stringify({ results: [] });
  const built = buildUsaObservation({
    freeze: new Uint8Array(freeze),
    search: utf8ToBytes(search),
    accounts: utf8ToBytes(accounts),
    accountsStatus: 200,
    details: [{ id: 'CONT_AWD_TEST_2050', bytes: utf8ToBytes(detail) }],
    transactions: [{ id: 'CONT_AWD_TEST_2050', bytes: utf8ToBytes(transactions) }],
    subawards: [{ id: 'CONT_AWD_TEST_2050', bytes: utf8ToBytes(subawards) }],
  });
  assert.equal(built.observationId, sha256Hex(built.bytes));
  assert.match(Buffer.from(built.bytes).toString('utf8'), /ocds-usa-/);
  assert.equal(built.facts.every((fact) => fact.observationId === built.observationId), true);
  assert.equal(built.edges.every((edge) => edge.observationId === built.observationId), true);
  const ids = new Set(built.facts.map((fact) => fact.id));
  assert.equal(built.edges.every((edge) => ids.has(edge.fromFact) && ids.has(edge.toFact)), true);
  assert.equal(built.facts.some((fact) => fact.eventType === 'payment' || fact.recordKind === 'disbursement'), false);
  assert.ok(built.facts.some((fact) => fact.series === 'transaction:deobligation' && fact.literal === '-0.03'));
  assert.ok(built.facts.some((fact) => fact.recordKind === 'contract-amendment'));
  assert.ok(built.facts.some((fact) => fact.series === 'award:account-obligation' && fact.literal === '-0.03'));
  assert.ok(built.facts.some((fact) => fact.series === 'federal-account:outlay' && fact.figure?.kind === 'unavailable'));
  const accountsFacts = new Set(built.facts.filter((fact) => fact.series.startsWith('federal-account:')).map((fact) => fact.id));
  assert.equal(built.edges.some((edge) => accountsFacts.has(edge.fromFact) || accountsFacts.has(edge.toFact)), false);
  assert.equal(pooledReceiptTouchesAward(built.edges, built.facts).length, 0);
  assert.match(built.coverage.join('\n'), /No zero-dollar subaward was invented/);
  assert.equal(built.comparisons[0]?.status, 'matched');
  assert.match(built.comparisons[0]?.note ?? '', /Neither is a payment/);
});

test('a qualification revision does not replace the earlier fact id until it is linked', () => {
  const first = sampleFact('10.00', 'aa'.repeat(32));
  const second = sampleFact('10.50', 'bb'.repeat(32));
  const linked = linkRevision(second, { id: first.id, literal: first.literal });
  assert.equal(linked.revisionOf, first.id);
  assert.notEqual(linked.id, first.id);
  assert.deepEqual(currentFacts([first, linked]).map((fact) => fact.literal), ['10.50']);
});

test('an anchor message rejects a different root', () => {
  const root = 'cd'.repeat(32);
  const message = anchorMessage('845845', 'observer-us', root);
  assert.equal(anchorMatches(message, '845845', 'observer-us', root), true);
  assert.equal(anchorMatches(message, '845845', 'observer-us', 'ee'.repeat(32)), false);
  assert.equal(anchorMatches('not-the-message', '845845', 'observer-us', root), false);
});

function one(facts: ExplorerFact[], category: string): ExplorerFact {
  const found = facts.find((fact) => fact.category === category);
  assert.ok(found, category);
  return found;
}

function exact(facts: ExplorerFact[], series: string, line: string): ExactAmount {
  const found = facts.find((fact) => fact.series === series && fact.lineCode === line && fact.period === '2025-09-30' && fact.figure?.kind === 'exact');
  assert.ok(found?.figure?.kind === 'exact', `${series} ${line}`);
  return found.figure;
}

function row(description: string, line: string, dataType: string, level: string, amount: string): Record<string, string> {
  return {
    record_date: '2025-09-30',
    parent_id: 'null',
    classification_id: line,
    classification_desc: description,
    current_fytd_net_outly_amt: amount,
    table_nbr: '5',
    line_code_nbr: line,
    data_type_cd: dataType,
    record_type_cd: 'X',
    sequence_level_nbr: level,
    record_fiscal_year: '2025',
  };
}

function sampleFact(literal: string, observationId: string): ExplorerFact {
  const money = moneyFromLiteral(literal);
  return makeFact({
    naturalKey: 'qualification|revision-demo|sample',
    observationId,
    jurisdictionId: 'qualification-fixture',
    entityId: 'qualification-fixture',
    period: '2026-12-01',
    fiscalYear: '2027',
    basis: 'source-reported-aggregate',
    unit: money.unit,
    category: 'Qualification revision sample',
    categoryRole: 'leaf',
    series: 'fixture:amount',
    eventType: 'receipt',
    recordKind: 'normalized-fact',
    literal: money.literal,
    figure: money.figure,
    unitNote: 'Qualification fixture.',
    sourceLocation: 'qualification-revision-fixture',
    parentId: null,
    accountCode: null,
    sequenceLevel: null,
    lineCode: null,
    revisionOf: null,
    flowClass: 'unknown',
  });
}
