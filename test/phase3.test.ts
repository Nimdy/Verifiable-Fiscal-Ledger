import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BUDGET_LINES, PAGE_WITNESSES, budgetFacts, budgetIdentityChecks, parentheticalLiteral, shareRemainder, tokensInOrder, type BudgetPage } from '../src/budget-statements.ts';
import { admitBatch, diffLiterals } from '../src/changes.ts';
import { historiesConflict, leafIncluded, modifiedPrefixRejected, prefixExtends, rootOf } from '../src/continuity.ts';
import { explainOutlayPartition } from '../src/investigate.ts';
import { mtsFacts, partitionReconciliation } from '../src/mts.ts';
import { assertDisposableName, refuseOperationalDestruction } from '../src/pg-safety.ts';
import { correctionRestores, factId, makeFact, moneyFromLiteral } from '../src/semantics.ts';
import { backoffMs, schemaDrift, shouldRetry, syncDisposition } from '../src/sync.ts';

test('qualification refuses the operational database and accepts a disposable name', () => {
  assert.throws(() => refuseOperationalDestruction('vfl-postgres'), /vfl-postgres/);
  assert.throws(() => assertDisposableName('vfl-postgres'), /vfl-postgres/);
  assert.throws(() => assertDisposableName('vfl-disposable-pg-test-extra-vfl-postgres'), /vfl-postgres/);
  assert.throws(() => assertDisposableName('pg-test'), /vfl-disposable-/);
  assert.doesNotThrow(() => assertDisposableName('vfl-disposable-pg-test'));
  assert.doesNotThrow(() => assertDisposableName('vfl-disposable-restore'));
  const qualify = readFileSync('scripts/qualify-phase2.ts', 'utf8');
  assert.equal(qualify.includes("rm', '-f', 'vfl-postgres'"), false);
  assert.equal(qualify.includes('/tmp/vfl-pg.env'), false);
  const backup = readFileSync('scripts/backup-operational.ts', 'utf8');
  assert.equal(backup.includes("rm', '-f', 'vfl-postgres'"), false);
  assert.equal(backup.includes('/tmp/vfl-pg.env'), false);
  assert.match(backup, /refusing to overwrite/);
  const pgTest = readFileSync('test/pg.test.ts', 'utf8');
  assert.equal(pgTest.includes('vfl-postgres'), false);
  assert.equal(pgTest.includes('/tmp/vfl-pg.env'), false);
  assert.match(pgTest, /vfl-disposable-pg-test/);
});

test('the twelve-style Table 5 duplicate labels are a mapping defect', () => {
  const rows = [
    line('Total On-Budget', '5578367451526.44', '5692', 'parent'),
    line('Total On-Budget', '-1627486700338.27', '5695', 'parent'),
    line('Total Off-Budget', '1431606215522.86', '5693', 'parent'),
    line('Total Off-Budget', '-147870580395.60', '5697', 'parent'),
    line('Total Outlays', '7009973667049.30', '5691', 'total'),
  ];
  const finding = explainOutlayPartition(rows, '2025-09-30', 'fytd:net-outlay:t5');
  assert.equal(finding.classification, 'mapping-defect');
  const match = finding.pairs.find((pair) => pair.matchesTotal);
  assert.equal(match?.onLine, '5692');
  assert.equal(match?.offLine, '5693');
  assert.equal(match?.onLiteral, '5578367451526.44');
  assert.equal(match?.offLiteral, '1431606215522.86');
  const independent = 557836745152644n + 143160621552286n;
  assert.equal(independent, 700997366704930n);
  assert.match(finding.note, /not a fraud finding/);
  const comparison = partitionReconciliation(rows, '2025-09-30', 'fytd:net-outlay:t5', 'Total On-Budget', 'Total Off-Budget', 'Total Outlays', 'obs');
  assert.equal(comparison.status, 'matched');
  assert.equal(rows[0]!.literal, '5578367451526.44');
});

test('unchanged literals are not new transactions and incomplete syncs do not withdraw', () => {
  const first = line('Sample', '10.00', '1', 'leaf', 'qualification|revision-demo|sample');
  const same = line('Sample', '10.00', '1', 'leaf', 'qualification|revision-demo|sample', 'obs-2');
  const held = new Map([[first.naturalKey, { id: first.id, literal: first.literal }]]);
  const skipped = admitBatch([same], held, '2026-12-03T00:00:00Z', { complete: false, keyPrefix: 'qualification|' });
  assert.equal(skipped.skippedUnchanged, 1);
  assert.equal(skipped.facts.length, 0);
  assert.equal(skipped.events.length, 0);
  const revised = line('Sample', '10.50', '1', 'leaf', 'qualification|revision-demo|sample', 'obs-3');
  const changed = admitBatch([revised], held, '2026-12-03T00:00:00Z', { complete: false, keyPrefix: 'qualification|' });
  assert.equal(changed.facts[0]?.revisionOf, first.id);
  assert.equal(changed.facts[0]?.literal, '10.50');
  assert.equal(changed.events[0]?.kind, 'revised');
  assert.equal(changed.events[0]?.differenceMinor, diffLiterals('10.00', '10.50'));
  assert.equal(changed.events[0]?.differenceMinor, '50');
  assert.equal(changed.events[0]?.effectiveOn, '2025-09-30');
  assert.notEqual(changed.events[0]?.effectiveOn, changed.events[0]?.observedAt);
  assert.match(changed.events[0]?.note ?? '', /not a second execution/);
  const dropped = admitBatch([], held, '2026-12-03T00:00:00Z', { complete: false, keyPrefix: 'qualification|' });
  assert.equal(dropped.events.some((event) => event.kind === 'withdrawn'), false);
  const withdrawn = admitBatch([], held, '2026-12-03T00:00:00Z', { complete: true, keyPrefix: 'qualification|' });
  assert.equal(withdrawn.events[0]?.kind, 'withdrawn');
  assert.equal(withdrawn.facts[0]?.literal, null);
  assert.match(withdrawn.events[0]?.note ?? '', /not a newly executed transaction/);
});

test('sync dispositions stay distinct and do not describe a failed run as an update', () => {
  assert.equal(syncDisposition({ reachable: false, httpStatus: null, pagesComplete: false, bytesMatchPrior: false, stored: false }), 'unavailable');
  assert.equal(syncDisposition({ reachable: true, httpStatus: 200, pagesComplete: false, bytesMatchPrior: false, stored: false }), 'incomplete');
  assert.equal(syncDisposition({ reachable: true, httpStatus: 200, pagesComplete: true, bytesMatchPrior: true, stored: false }), 'unchanged');
  assert.equal(syncDisposition({ reachable: true, httpStatus: 200, pagesComplete: true, bytesMatchPrior: false, stored: true }), 'updated');
  assert.equal(syncDisposition({ reachable: true, httpStatus: 500, pagesComplete: false, bytesMatchPrior: false, stored: false }), 'failed');
  assert.equal(shouldRetry(429), true);
  assert.equal(shouldRetry(503), true);
  assert.equal(shouldRetry(404), false);
  assert.deepEqual(backoffMs(0), 500);
  assert.equal(backoffMs(3) <= 8000, true);
  assert.deepEqual(schemaDrift(['current_fytd_budget_amt'], ['current_fytd_budget_amt', 'new_amt']), ['new_amt']);
  const syncSource = readFileSync('src/sync-cli.ts', 'utf8');
  assert.equal(syncSource.includes('DELETE FROM facts'), false);
  assert.equal(syncSource.includes('node-cron'), false);
});

test('successive leaves extend a checkpoint and a modified prefix is rejected', () => {
  const prefix = ['alpha', 'beta'];
  assert.equal(prefixExtends(prefix, []), true);
  assert.equal(prefixExtends(prefix, ['gamma']), true);
  assert.equal(leafIncluded(prefix.concat('gamma'), 2), true);
  assert.equal(modifiedPrefixRejected(prefix), true);
  assert.equal(historiesConflict(['alpha', 'beta'], ['alpha', 'beta2']), true);
  assert.equal(historiesConflict(['alpha'], ['alpha']), false);
  assert.notEqual(rootOf(prefix), rootOf(prefix.concat('gamma')));
  assert.equal(correctionRestores(10n, 12n), true);
  assert.equal(correctionRestores(-4n, 7n), true);
});

test('printed budget tokens keep their units and do not relabel a tentative file as adopted', () => {
  for (const check of budgetIdentityChecks()) assert.equal(check.holds, true, check.name);
  assert.notEqual(shareRemainder('46899721', '85590488', 5480n), 0n);
  assert.equal(parentheticalLiteral('(411,064,579)'), '(411,064,579)');
  assert.equal(moneyFromLiteral('(411,064,579)').figure?.kind, 'unavailable');
  const pages = fixtureBudgetPages();
  const facts = budgetFacts(BUDGET_LINES, pages, 'obs-budget');
  assert.equal(facts.length, BUDGET_LINES.length);
  const adValorem = facts.find((fact) => fact.series === 'adopted-budget:ad-valorem');
  assert.equal(adValorem?.literal, '46899721.00');
  assert.equal(adValorem?.figure?.kind, 'exact');
  if (adValorem?.figure?.kind === 'exact') assert.equal(adValorem.figure.minor, '4689972100');
  const schedule = facts.find((fact) => fact.series === 'adopted-budget:general-fund:ad-valorem');
  assert.equal(schedule?.literal, adValorem?.literal);
  assert.notEqual(schedule?.series, adValorem?.series);
  const millage = facts.find((fact) => fact.sourceLocation === 'sanford-fy2026.pdf#page=42;column=citywide');
  assert.equal(millage?.literal, '7.325');
  assert.equal(millage?.unit, 'unavailable');
  assert.equal(millage?.figure?.kind, 'unavailable');
  const approximate = facts.find((fact) => fact.series === 'adopted-budget:citywide:approximate');
  assert.equal(approximate?.figure?.kind, 'estimated');
  if (approximate?.figure?.kind === 'estimated') assert.equal(approximate.figure.unit, 'millions');
  const levy = facts.find((fact) => fact.series === 'adopted-budget:levy');
  assert.equal(levy?.figure?.kind, 'reported');
  if (levy?.figure?.kind === 'reported') assert.equal(levy.figure.unit, 'millions');
  const parenthetical = facts.find((fact) => fact.literal === '(411,064,579)');
  assert.equal(parenthetical?.basis, 'adopted-budget');
  assert.equal(parenthetical?.figure?.kind, 'unavailable');
  assert.equal(facts.some((fact) => fact.literal?.startsWith('-')), false);
  assert.equal(facts.some((fact) => fact.sourceLocation.startsWith('seminole-fy26-tentative.pdf') && fact.basis === 'adopted-budget'), false);
  assert.equal(facts.some((fact) => fact.basis === 'tentative-budget' && fact.literal === '500546175.00'), true);
  assert.match(facts.find((fact) => fact.literal === '7448931.00')?.unitNote ?? '', /not a vendor payment/);
  assert.throws(() => budgetFacts(BUDGET_LINES, pages.map((page) => page.page === 54 ? { ...page, text: 'missing' } : page), 'obs-budget'));
  const adopted = facts.find((fact) => fact.series === 'adopted-budget:general-fund:revenue');
  assert.ok(adopted);
  const published = admitBatch([adopted!], new Map(), '2026-12-03T00:00:00Z');
  assert.equal(published.events[0]?.kind, 'published');
  assert.notEqual(published.events[0]?.kind, 'budget-revised');
  const later = makeFact({ ...adopted!, observationId: 'obs-budget-2', literal: '85590489.00', figure: moneyFromLiteral('85590489.00').figure });
  later.id = factId(later.naturalKey, later.literal, later.observationId);
  const revised = admitBatch([later], new Map([[adopted!.naturalKey, { id: adopted!.id, literal: adopted!.literal }]]), '2026-12-04T00:00:00Z');
  assert.equal(revised.events[0]?.kind, 'budget-revised');
  assert.equal(revised.events[0]?.differenceMinor, '100');
  assert.equal(revised.events[0]?.effectiveOn, '2026-09-30');
  assert.notEqual(revised.events[0]?.effectiveOn, revised.events[0]?.observedAt);
  assert.match(revised.events[0]?.note ?? '', /not a second execution/);
});

test('Table 2 budget columns and Table 6 financing stay out of the receipt series', () => {
  const table2 = JSON.stringify({ data: [{
    record_date: '2025-09-30', parent_id: 'null', classification_id: '1', classification_desc: 'Total Receipts',
    current_month_budget_amt: '10.00', current_fytd_budget_amt: '20.00', prior_fytd_budget_amt: 'null',
    current_year_budget_est_amt: '30.00', next_year_budget_est_amt: 'null',
    table_nbr: '2', line_code_nbr: '10', data_type_cd: 'T', record_type_cd: 'X', sequence_level_nbr: '1', record_fiscal_year: '2025',
  }] });
  const parsed2 = mtsFacts([table2], 'obs-t2', '2');
  assert.equal(parsed2.facts.some((fact) => fact.series === 'fytd:budget:t2' && fact.literal === '20.00'), true);
  assert.equal(parsed2.facts.some((fact) => fact.series.includes('net-receipt')), false);
  assert.equal(parsed2.facts.find((fact) => fact.literal === '30.00')?.figure?.kind, 'estimated');
  const table6 = JSON.stringify({ data: [{
    record_date: '2025-09-30', parent_id: 'null', classification_id: '9', classification_desc: 'Borrowing from the Public',
    current_month_net_txn_amt: '5.00', fytd_net_txn_amt: '15.00', prior_fytd_net_txn_amt: 'null',
    begin_year_acct_bal_amt: '100.00', begin_month_acct_bal_amt: 'null', close_month_acct_bal_amt: 'null',
    table_nbr: '6', line_code_nbr: '40', data_type_cd: 'D', record_type_cd: 'X', sequence_level_nbr: '1', record_fiscal_year: '2025',
  }] });
  const parsed6 = mtsFacts([table6], 'obs-t6', '6');
  assert.equal(parsed6.facts.some((fact) => fact.series === 'fytd:financing:t6' && fact.literal === '15.00'), true);
  assert.equal(parsed6.facts.some((fact) => fact.series === 'balance:financing:t6' && fact.literal === '100.00'), true);
  assert.equal(parsed6.facts.some((fact) => fact.series.includes('net-receipt') || fact.eventType === 'receipt'), false);
});

function fixtureBudgetPages(): BudgetPage[] {
  const groups = new Map<string, string[]>();
  const add = (fileName: string, page: number, tokens: string[]) => {
    const key = `${fileName}|${page}`;
    groups.set(key, [...(groups.get(key) ?? []), ...tokens]);
  };
  for (const line of BUDGET_LINES) add(line.fileName, line.page, line.witnesses);
  for (const witness of PAGE_WITNESSES) add(witness.fileName, witness.page, witness.tokens);
  return [...groups.entries()].map(([key, tokens]) => {
    const [fileName, page] = key.split('|');
    const text = tokens.join(' ');
    assert.equal(tokensInOrder(text, tokens), true);
    return { fileName: fileName!, page: Number(page), text };
  });
}

function line(category: string, literal: string, lineCode: string, role: 'parent' | 'total' | 'leaf', naturalKey = `${category}|${lineCode}`, observationId = 'obs-1') {
  const money = moneyFromLiteral(literal);
  return makeFact({
    naturalKey,
    observationId,
    jurisdictionId: 'us-federal',
    entityId: 'us-treasury',
    period: '2025-09-30',
    fiscalYear: '2025',
    basis: 'source-reported-aggregate',
    unit: money.unit,
    category,
    categoryRole: role,
    series: 'fytd:net-outlay:t5',
    eventType: 'outlay',
    recordKind: 'normalized-fact',
    literal: money.literal,
    figure: money.figure,
    unitNote: 'test literal',
    sourceLocation: `line=${lineCode}`,
    parentId: null,
    accountCode: null,
    sequenceLevel: '1',
    lineCode,
    revisionOf: null,
    flowClass: 'aggregate-flow',
  });
}
