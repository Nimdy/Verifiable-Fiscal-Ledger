// Florida EDR revenue and expenditure workbooks.
// The published Total Account column is the row total. The next column is per capita and is not money.
// When a header says General, that column is the General fund. An unlabeled column is called General
// only when adding it to the labeled funds reproduces the published row total on every checked row.
// Account-code cells sit left of the detail name and are not monetary amounts.

import { parseMinor } from './money.ts';
import { makeFact, moneyFromLiteral, type ExplorerFact } from './semantics.ts';
import { colIndex, colLetters, readWorkbook, type SheetCell, type WorkbookSheet } from './xlsx.ts';

const YEARS = new Set(['2022', '2023', '2024', '2025']);

export function floridaWorkbookFacts(bytes: Uint8Array, fileName: string, observationId: string): { facts: ExplorerFact[]; sheets: number; identityRule: string } {
  const workbook = readWorkbook(bytes);
  const facts: ExplorerFact[] = [];
  let sheets = 0;
  let identityRule = 'not-checked';
  for (const sheet of workbook) {
    if (!YEARS.has(sheet.name)) continue;
    const parsed = parseSheet(sheet, fileName, observationId);
    if (!parsed) continue;
    sheets += 1;
    identityRule = parsed.identityRule;
    facts.push(...parsed.facts);
  }
  if (sheets === 0) throw new Error(`${fileName} did not contain a requested fiscal-year sheet`);
  return { facts, sheets, identityRule };
}

function parseSheet(sheet: WorkbookSheet, fileName: string, observationId: string): { facts: ExplorerFact[]; identityRule: string } | null {
  const title = literalAt(sheet.cells, 'A', 1) ?? '';
  const place = placeFromTitle(title);
  const eventType = /expend/i.test(title) ? 'expenditure' : /revenue/i.test(title) ? 'revenue' : null;
  if (!place || !eventType) return null;
  const totalHeader = sheet.cells.find((cell) => cell.literal === 'Total Account');
  if (!totalHeader) throw new Error(`${fileName} ${sheet.name} has no Total Account column`);
  const headerRow = totalHeader.row;
  const totalCol = totalHeader.col;
  const labeled = sheet.cells
    .filter((cell) => cell.row === headerRow && cell.literal && colIndex(cell.col) < colIndex(totalCol) && !/^-?\d+(\.\d+)?$/.test(cell.literal))
    .sort((left, right) => colIndex(left.col) - colIndex(right.col));
  if (labeled.length === 0) throw new Error(`${fileName} ${sheet.name} has no fund headers`);
  const perCapitaCol = colLetters(colIndex(totalCol) + 1);
  const nameCol = nameColumn(sheet, headerRow, totalCol);
  const generalLabeled = labeled.some((cell) => cell.literal?.trim().toLowerCase() === 'general');
  let fundCols: string[];
  let fundName: Map<string, string>;
  let identityRule: string;
  if (generalLabeled) {
    fundCols = labeled.map((cell) => cell.col);
    fundName = new Map(labeled.map((cell) => [cell.col, cell.literal!.trim()] as const));
    const identity = generalIdentity(sheet, headerRow, fundCols, totalCol);
    identityRule = identity.matched > 0 && identity.unmatched === 0 ? 'edr-labeled-funds-sum-to-total-account-v1' : 'edr-labeled-funds-kept';
  } else {
    const generalCol = colLetters(colIndex(labeled[0]!.col) - 1);
    fundCols = [generalCol, ...labeled.map((cell) => cell.col)];
    const identity = generalIdentity(sheet, headerRow, fundCols, totalCol);
    const generalName = identity.matched > 0 && identity.unmatched === 0 ? 'General' : `column-${generalCol}`;
    identityRule = generalName === 'General' ? 'edr-unlabeled-column-before-first-fund-is-general-v1' : 'edr-unlabeled-column-kept';
    fundName = new Map([[generalCol, generalName], ...labeled.map((cell) => [cell.col, cell.literal!] as const)]);
  }
  const accountCol = accountColumn(sheet, headerRow, nameCol, fundCols, totalCol);
  const facts: ExplorerFact[] = [];
  const rows = new Set(sheet.cells.filter((cell) => cell.row > headerRow).map((cell) => cell.row));
  for (const row of [...rows].sort((left, right) => left - right)) {
    const category = literalAt(sheet.cells, 'A', row);
    const name = nameCol ? literalAt(sheet.cells, nameCol, row) : null;
    const label = name && !isNumber(name) ? name : category && !isNumber(category) ? category : null;
    if (!label) continue;
    const role = name && !isNumber(name) ? 'leaf' as const : 'parent' as const;
    const accountCode = accountCol ? literalAt(sheet.cells, accountCol, row) : null;
    const note = `Cached spreadsheet literal from ${fileName} sheet ${sheet.name}. Not recomputed. Published Total Account includes the custodial column when that column is present. Custodial amounts are not removed. Per capita is not US dollars. Local fiscal year ended September 30, ${sheet.name}. ${identityRule}.`;
    for (const col of fundCols) {
      pushMoney(facts, {
        fileName, sheet: sheet.name, observationId, place, eventType, row, col, label, role, accountCode, note,
        series: `fund:${fundName.get(col)}`,
        literal: literalAt(sheet.cells, col, row),
      });
    }
    pushMoney(facts, {
      fileName, sheet: sheet.name, observationId, place, eventType, row, col: totalCol, label, role, accountCode, note,
      series: 'row-total',
      literal: literalAt(sheet.cells, totalCol, row),
    });
    const perCapita = literalAt(sheet.cells, perCapitaCol, row);
    if (perCapita && perCapita !== '0') {
      facts.push(factFor({
        fileName, sheet: sheet.name, observationId, place, eventType, row, col: perCapitaCol, label, role, accountCode,
        series: 'per-capita', unit: 'per-capita', literal: perCapita, figure: null,
        note: `${note} Per capita is excluded from money sums.`,
      }));
    }
    if (accountCode) {
      facts.push(factFor({
        fileName, sheet: sheet.name, observationId, place, eventType, row, col: accountCol ?? '', label, role, accountCode,
        series: 'account-code', unit: 'account-code', literal: accountCode, figure: null,
        note: `${note} The account-code cell is preserved as published, including an Excel binary fraction when that is the cached literal.`,
      }));
    }
  }
  return { facts, identityRule };
}

function pushMoney(facts: ExplorerFact[], input: RowInput & { literal: string | null }): void {
  if (input.literal === null) return;
  const money = moneyFromLiteral(input.literal);
  facts.push(factFor({ ...input, unit: money.unit, literal: money.literal, figure: money.figure }));
}

type RowInput = {
  fileName: string;
  sheet: string;
  observationId: string;
  place: { jurisdictionId: string; entityId: string };
  eventType: 'revenue' | 'expenditure';
  row: number;
  col: string;
  label: string;
  role: 'leaf' | 'parent';
  accountCode: string | null;
  series: string;
  note: string;
  unit?: ExplorerFact['unit'];
  literal?: string | null;
  figure?: ExplorerFact['figure'];
};

function factFor(input: RowInput): ExplorerFact {
  return makeFact({
    naturalKey: `edr|${input.place.jurisdictionId}|${input.sheet}|${input.eventType}|${input.role}|${input.series}|${input.label}|${input.accountCode ?? ''}|${input.col}${input.row}`,
    observationId: input.observationId,
    jurisdictionId: input.place.jurisdictionId,
    entityId: input.place.entityId,
    period: `${input.sheet}-09-30`,
    fiscalYear: input.sheet,
    basis: 'source-reported-actual',
    unit: input.unit ?? 'USD',
    category: input.label,
    categoryRole: input.role,
    series: input.series,
    eventType: input.eventType,
    recordKind: input.eventType === 'revenue' ? 'revenue-event' : 'normalized-fact',
    literal: input.literal ?? null,
    figure: input.figure === undefined ? null : input.figure,
    unitNote: input.note,
    sourceLocation: `${input.fileName}#${input.sheet}!${input.col}${input.row}`,
    parentId: null,
    accountCode: input.accountCode,
    sequenceLevel: null,
    lineCode: null,
    revisionOf: null,
    flowClass: 'aggregate-flow',
  });
}

function generalIdentity(sheet: WorkbookSheet, headerRow: number, fundCols: string[], totalCol: string): { matched: number; unmatched: number } {
  let matched = 0;
  let unmatched = 0;
  const rows = new Set(sheet.cells.filter((cell) => cell.row > headerRow && cell.col === totalCol && cell.literal).map((cell) => cell.row));
  for (const row of rows) {
    const total = moneyFromLiteral(literalAt(sheet.cells, totalCol, row));
    if (total.figure?.kind !== 'exact') continue;
    let sum = 0n;
    let sawFund = false;
    let broken = false;
    for (const col of fundCols) {
      const literal = literalAt(sheet.cells, col, row);
      if (literal === null) continue;
      const amount = moneyFromLiteral(literal);
      if (amount.figure?.kind !== 'exact') {
        broken = true;
        break;
      }
      sawFund = true;
      sum += parseMinor(amount.figure.minor);
    }
    if (!sawFund || broken) continue;
    if (sum === parseMinor(total.figure.minor)) matched += 1;
    else unmatched += 1;
  }
  return { matched, unmatched };
}

function accountColumn(sheet: WorkbookSheet, headerRow: number, nameCol: string | null, fundCols: string[], totalCol: string): string | null {
  const blocked = new Set([...fundCols, totalCol, 'A', nameCol ?? '']);
  const counts = new Map<string, number>();
  for (const cell of sheet.cells) {
    if (cell.row <= headerRow || !cell.literal || blocked.has(cell.col) || colIndex(cell.col) >= colIndex(totalCol)) continue;
    if (!isNumber(cell.literal)) continue;
    counts.set(cell.col, (counts.get(cell.col) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [col, count] of counts) {
    if (count > bestCount) {
      best = col;
      bestCount = count;
    }
  }
  return best;
}

function nameColumn(sheet: WorkbookSheet, headerRow: number, totalCol: string): string | null {
  const counts = new Map<string, number>();
  for (const cell of sheet.cells) {
    if (cell.row <= headerRow || cell.col === 'A' || !cell.literal || isNumber(cell.literal)) continue;
    if (colIndex(cell.col) >= colIndex(totalCol)) continue;
    counts.set(cell.col, (counts.get(cell.col) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [col, count] of counts) {
    if (count > bestCount) {
      best = col;
      bestCount = count;
    }
  }
  return best;
}

function placeFromTitle(title: string): { jurisdictionId: string; entityId: string } | null {
  if (/seminole/i.test(title)) return { jurisdictionId: 'us-fl-seminole-county', entityId: 'seminole-county' };
  if (/sanford/i.test(title)) return { jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford' };
  return null;
}

function literalAt(cells: SheetCell[], col: string, row: number): string | null {
  return cells.find((cell) => cell.col === col && cell.row === row)?.literal ?? null;
}

function isNumber(value: string): boolean {
  return /^-?\d+(\.\d+)?$/.test(value);
}
