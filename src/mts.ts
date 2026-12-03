// Monthly Treasury Statement rows. Amounts stay publisher literals.
// The API text "null" is unavailable. Monthly and fiscal-year-to-date fields
// become different series. A page count is not a complete table.

import { createHash } from 'node:crypto';
import { extractJsonInt, sliceJsonArray } from './ingest.ts';
import { explainOutlayPartition } from './investigate.ts';
import { addExact, type ExactAmount } from './money.ts';
import { compareFigures } from './reconcile.ts';
import {
  RECEIPT_SUMMARY_NAMES,
  makeFact,
  moneyFromLiteral,
  statementTotalName,
  type ExplorerComparison,
  type ExplorerFact,
} from './semantics.ts';

export type PageMeta = { count: number; totalCount: number; totalPages: number };

export function readPageMeta(raw: string): PageMeta {
  const meta = sliceObject(raw, 'meta');
  const count = extractJsonInt(meta, 'count');
  const totalCount = extractJsonInt(meta, 'total-count');
  const totalPages = extractJsonInt(meta, 'total-pages');
  if (count === null || totalCount === null || totalPages === null) throw new Error('page meta incomplete');
  return { count, totalCount, totalPages };
}

export function assertPagesComplete(metas: PageMeta[], rowCount: number): void {
  if (metas.length === 0) throw new Error('no pages were fetched');
  const totalCount = metas[0]!.totalCount;
  const totalPages = metas[0]!.totalPages;
  if (metas.length !== totalPages) throw new Error('fetched page count does not equal total-pages');
  if (metas.some((meta) => meta.totalCount !== totalCount || meta.totalPages !== totalPages)) throw new Error('page meta changed during the fetch');
  const summed = metas.reduce((sum, meta) => sum + meta.count, 0);
  if (summed !== totalCount || rowCount !== totalCount) throw new Error('fetched rows do not equal total-count');
}

export function mtsFacts(pages: string[], observationId: string, table: '1' | '2' | '4' | '5' | '6' | '9'): { facts: ExplorerFact[]; parsedRows: number; keptRows: number; omittedRows: number } {
  const facts: ExplorerFact[] = [];
  let parsedRows = 0;
  let keptRows = 0;
  let omittedRows = 0;
  for (const page of pages) {
    const rows = jsonObjects(sliceJsonArray(page, 'data'));
    for (const row of rows) {
      parsedRows += 1;
      const built = rowFacts(row, observationId, table);
      if (!built) {
        omittedRows += 1;
        continue;
      }
      keptRows += 1;
      facts.push(...built);
    }
  }
  return { facts, parsedRows, keptRows, omittedRows };
}

export function receiptCategoryReconciliation(facts: ExplorerFact[], period: string, series: string, observationId: string): ExplorerComparison {
  const scoped = facts.filter((fact) => fact.period === period && fact.series === series && fact.figure?.kind === 'exact');
  const parts = RECEIPT_SUMMARY_NAMES.map((name) => scoped.find((fact) => fact.category === name));
  const total = scoped.find((fact) => fact.category === 'Total -- Receipts' && fact.categoryRole === 'total');
  if (parts.some((fact) => !fact) || !total || total.figure?.kind !== 'exact') {
    return comparison(observationId, period, 'incomplete', 'named receipt categories', 'Total -- Receipts', 'one of the named receipt lines was not in this statement');
  }
  const sum = parts.reduce<ExactAmount | null>((left, fact) => {
    if (!fact || fact.figure?.kind !== 'exact') return left;
    return left ? addExact(left, fact.figure) : fact.figure;
  }, null);
  const compared = compareFigures({
    period,
    left: { label: 'sum of the seven named receipt categories', basis: 'source-reported-aggregate', amount: sum, sourceId: observationId },
    right: { label: 'Total -- Receipts', basis: 'source-reported-aggregate', amount: total.figure, sourceId: observationId },
  });
  return comparison(observationId, period, compared.status, compared.left.label, compared.right.label, `${compared.note} The published total line is kept. The category sum is a check, not a second total.`);
}

export function partitionReconciliation(facts: ExplorerFact[], period: string, series: string, onName: string, offName: string, totalName: string, observationId: string): ExplorerComparison {
  const finding = explainOutlayPartition(facts, period, series, onName, offName, totalName);
  const tail = 'On-budget and off-budget are partitions. They are not added to the published total in the explorer. Literals were not modified.';
  if (finding.classification === 'explained' || finding.classification === 'mapping-defect') {
    return comparison(observationId, period, 'matched', `${onName} plus ${offName}`, totalName, `${finding.note} ${tail}`);
  }
  if (finding.totalLiteral === null || finding.pairs.length === 0) {
    return comparison(observationId, period, 'incomplete', `${onName} + ${offName}`, totalName, finding.note);
  }
  return comparison(observationId, period, 'discrepancy', `${onName} plus ${offName}`, totalName, `${finding.note} ${tail}`);
}

function rowFacts(row: string, observationId: string, table: '1' | '2' | '4' | '5' | '6' | '9'): ExplorerFact[] | null {
  const description = quoted(row, 'classification_desc');
  const recordDate = quoted(row, 'record_date');
  const fiscalYear = quoted(row, 'record_fiscal_year');
  const dataType = quoted(row, 'data_type_cd') ?? '';
  const level = quoted(row, 'sequence_level_nbr');
  const line = quoted(row, 'line_code_nbr');
  const classificationId = quoted(row, 'classification_id');
  const parent = quoted(row, 'parent_id');
  const recordType = quoted(row, 'record_type_cd') ?? 'unknown';
  if (!description || !recordDate || !fiscalYear || !classificationId) return null;
  const amounts = amountFields(row);
  const role = categoryRole(description, dataType, amounts.every((amount) => amount.literal === null));
  if (table === '5' && !keepOutlayRow(level, role, description)) return null;
  const parentId = parent && parent !== 'null' ? parent : null;
  const base = {
    observationId,
    jurisdictionId: 'us-federal',
    entityId: 'us-treasury',
    period: recordDate,
    fiscalYear,
    basis: table === '2' ? 'source-reported-budget' : table === '6' ? 'source-reported-financing' : 'source-reported-aggregate',
    parentId,
    accountCode: null,
    sequenceLevel: level,
    lineCode: line,
    revisionOf: null,
    flowClass: 'aggregate-flow' as const,
  };
  if (role === 'header' || amounts.every((amount) => amount.literal === null)) {
    return [makeFact({
      ...base,
      naturalKey: `mts|t${table}|${fiscalYear}|${recordDate}|${classificationId}|${line}|header`,
      unit: 'unavailable',
      category: description,
      categoryRole: 'header',
      series: `header:t${table}`,
      eventType: 'header',
      recordKind: 'normalized-fact',
      literal: null,
      figure: { kind: 'unavailable' },
      unitNote: tableNote(table, 'This row is a heading. Its blank amounts are unavailable, not zero.'),
      sourceLocation: location(table, recordDate, line),
    })];
  }
  const facts: ExplorerFact[] = [];
  for (const amount of amounts) {
    if (amount.literal === null) continue;
    const kind = classifyAmount(amount.field, table);
    if (!kind) continue;
    const money = moneyFromLiteral(amount.literal, amount.field.includes('_est_') || /estimate/i.test(description));
    const series = table === '9' ? `${kind.series}:t9:${recordType}` : `${kind.series}:t${table}`;
    facts.push(makeFact({
      ...base,
      naturalKey: `mts|t${table}|${fiscalYear}|${recordDate}|${classificationId}|${line}|${amount.field}`,
      unit: money.unit,
      category: description,
      categoryRole: role,
      series,
      eventType: kind.eventType,
      recordKind: kind.recordKind,
      literal: money.literal,
      figure: money.figure,
      unitNote: tableNote(table, kind.note),
      sourceLocation: location(table, recordDate, line, amount.field),
    }));
  }
  return facts;
}

function keepOutlayRow(level: string | null, role: ExplorerFact['categoryRole'], description: string): boolean {
  if (role === 'total' || role === 'parent' || description.startsWith('Total')) return true;
  return level === '1';
}

function categoryRole(description: string, dataType: string, blank: boolean): ExplorerFact['categoryRole'] {
  if (statementTotalName(description)) return 'total';
  if (dataType === 'S' || description.endsWith(':') || (blank && dataType !== 'T')) return 'header';
  if (dataType === 'T' || description.startsWith('Total')) return 'parent';
  return 'leaf';
}

function classifyAmount(field: string, table: string): { series: string; eventType: string; recordKind: string; note: string } | null {
  if (table === '2') return classifyBudget(field);
  if (table === '6') return classifyFinancing(field);
  const base = field.startsWith('current_month') ? 'monthly' : field.startsWith('current_fytd') ? 'fytd' : field.startsWith('prior_fytd') ? 'prior-fytd' : null;
  if (!base) return null;
  if (field.includes('dfct') || field.includes('sur_amt')) {
    return { series: `${base}:deficit-surplus`, eventType: 'deficit-surplus', recordKind: 'normalized-fact', note: 'Deficit or surplus column. It is not added to receipts or outlays.' };
  }
  if (field.includes('outly') && field.includes('net')) {
    return { series: `${base}:net-outlay`, eventType: 'outlay', recordKind: 'normalized-fact', note: 'Published net outlay. It is not a vendor payment and it is not added to receipts.' };
  }
  if (field.includes('outly') && field.includes('gross')) {
    return { series: `${base}:gross-outlay`, eventType: 'outlay', recordKind: 'normalized-fact', note: 'Published gross outlay. It is not added to the net outlay series.' };
  }
  if (field.includes('app_rcpt')) {
    return { series: `${base}:offsetting-receipt`, eventType: 'offsetting-receipt', recordKind: 'revenue-event', note: 'Offsetting receipt on the outlay statement. It is not added to Table 4 receipts.' };
  }
  if (field.includes('refund')) {
    return { series: `${base}:refund`, eventType: 'refund', recordKind: 'refund', note: 'Published refund. It is not added to the net receipt series.' };
  }
  if (field.includes('net')) {
    return { series: `${base}:net-receipt`, eventType: 'receipt', recordKind: 'revenue-event', note: 'Published net receipt. Gross and refund series are stored separately and are not added to this figure.' };
  }
  if (field.includes('gross')) {
    return { series: `${base}:gross-receipt`, eventType: 'receipt', recordKind: 'revenue-event', note: 'Published gross receipt. It is not added to the net receipt series.' };
  }
  if (field.includes('rcpt_outly') || field.includes('rcpt')) {
    return { series: `${base}:rcpt-outly`, eventType: 'functional-flow', recordKind: 'normalized-fact', note: 'Table 9 amount. The record type stays in the series so receipt and outlay classifications are not added together.' };
  }
  return null;
}

function classifyBudget(field: string): { series: string; eventType: string; recordKind: string; note: string } | null {
  if (field === 'current_month_budget_amt') return { series: 'monthly:budget', eventType: 'budget', recordKind: 'budget', note: 'Table 2 monthly budget column. It is not added to Table 4 receipts or Table 5 outlays.' };
  if (field === 'current_fytd_budget_amt') return { series: 'fytd:budget', eventType: 'budget', recordKind: 'budget', note: 'Table 2 fiscal-year-to-date budget column. It is not an adopted local budget and it is not added to actual receipts.' };
  if (field === 'prior_fytd_budget_amt') return { series: 'prior-fytd:budget', eventType: 'budget', recordKind: 'budget', note: 'Table 2 prior fiscal-year-to-date budget column. It is not added to the current budget column.' };
  if (field === 'current_year_budget_est_amt' || field === 'next_year_budget_est_amt') {
    return { series: 'estimate:budget', eventType: 'budget-estimate', recordKind: 'budget', note: 'President\'s Budget estimate published on Table 2. It stays an estimate and is not added to actual receipts or outlays.' };
  }
  return null;
}

function classifyFinancing(field: string): { series: string; eventType: string; recordKind: string; note: string } | null {
  if (field === 'current_month_net_txn_amt') return { series: 'monthly:financing', eventType: 'financing', recordKind: 'normalized-fact', note: 'Table 6 means-of-financing net transaction for the month. It is not a receipt and not an outlay.' };
  if (field === 'fytd_net_txn_amt') return { series: 'fytd:financing', eventType: 'financing', recordKind: 'normalized-fact', note: 'Table 6 fiscal-year-to-date financing transaction. It is not added to Table 5 outlays.' };
  if (field === 'prior_fytd_net_txn_amt') return { series: 'prior-fytd:financing', eventType: 'financing', recordKind: 'normalized-fact', note: 'Table 6 prior fiscal-year-to-date financing transaction. It is not added to the current financing series.' };
  if (field.endsWith('_acct_bal_amt')) return { series: 'balance:financing', eventType: 'balance', recordKind: 'balance', note: 'Table 6 account balance. A balance is not a period flow and it is not added to receipts or outlays.' };
  return null;
}

export function observeAmountFields(raw: string): string[] {
  return [...new Set([...raw.matchAll(/"([A-Za-z0-9_]+_amt)"/g)].map((match) => match[1]!))].sort();
}

function tableNote(table: string, specific: string): string {
  const common = 'The API literal is stored as US dollars because the publisher format token is $10.20 and the magnitudes match published dollar totals. The dataset narrative also says millions. This import does not rescale. The text null is unavailable, not zero.';
  const tableNoteText = table === '1'
    ? 'classification_desc is the statement column label, not a second period. Month columns and the fiscal-year column are not added together, and Table 1 is not added to Table 4.'
    : table === '5'
      ? 'Program-detail lines below level 1 are counted for completeness and are not stored. Department totals are the published Total lines. They are not added to Total Outlays here.'
      : table === '9'
        ? 'Functional lines keep their record type. They are not added to Table 4 or Table 5.'
        : table === '2'
          ? 'Budget columns and estimates stay in Table 2 series. They are not added to Table 4 or Table 5.'
          : table === '6'
            ? 'Means of financing and account balances stay in Table 6 series. They are not receipts and not outlays.'
            : 'Child lines are not added to a published Total line in the explorer. A named reconciliation may compare them.';
  return `${specific} ${common} ${tableNoteText}`;
}

function location(table: string, recordDate: string, line: string | null, field?: string): string {
  return `mts_table_${table}?record_date=${recordDate}&line=${line ?? 'none'}${field ? `&field=${field}` : ''}`;
}

function amountFields(row: string): { field: string; literal: string | null }[] {
  const out: { field: string; literal: string | null }[] = [];
  const pattern = /"([A-Za-z0-9_]+_amt)"\s*:\s*("(?:null|-?(?:0|[1-9]\d*)(?:\.\d+)?)"|null)/g;
  for (const match of row.matchAll(pattern)) {
    const raw = match[2] ?? 'null';
    out.push({ field: match[1]!, literal: raw === 'null' || raw === '"null"' ? null : raw.slice(1, -1) });
  }
  return out;
}

function quoted(row: string, field: string): string | null {
  const match = new RegExp(`"${field}"\\s*:\\s*"([^"\\\\]*)"`).exec(row);
  return match?.[1] ?? null;
}

function comparison(observationId: string, period: string, status: ExplorerComparison['status'], left: string, right: string, note: string): ExplorerComparison {
  const digest = createHash('sha256').update(`${observationId}|${period}|${left}|${right}|${note}`).digest('hex').slice(0, 24);
  return {
    id: `c${digest}`,
    period,
    status,
    leftLabel: left,
    rightLabel: right,
    note,
    observationId,
  };
}

function sliceObject(raw: string, field: string): string {
  const match = new RegExp(`"${field}"\\s*:\\s*\\{`).exec(raw);
  if (!match) throw new Error(`${field} object was not found`);
  const start = match.index + match[0].length - 1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < raw.length; index += 1) {
    const character = raw[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === '{') depth += 1;
    if (character === '}') {
      depth -= 1;
      if (depth === 0) return raw.slice(start, index + 1);
    }
  }
  throw new Error(`${field} object was not closed`);
}

function jsonObjects(arrayText: string): string[] {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < arrayText.length; index += 1) {
    const character = arrayText[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === '{') {
      if (depth === 0) start = index;
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        objects.push(arrayText.slice(start, index + 1));
        start = -1;
      }
    }
  }
  return objects;
}
