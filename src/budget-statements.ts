// Printed budget lines. A whole-dollar token becomes USD scale 2 with zero cents.
// Parentheses, millage, and millions stay in the form the page printed.
// Nothing in this module turns an aggregate into a vendor payment.

import { reportedAmount } from './money.ts';
import { makeFact, moneyFromLiteral, type ExplorerFact } from './semantics.ts';

export type BudgetKind = 'whole-dollars' | 'parenthetical' | 'rate' | 'reported-millions' | 'estimated-millions';

export type BudgetLine = {
  jurisdictionId: string;
  entityId: string;
  fiscalYear: string;
  period: string;
  basis: string;
  fileName: string;
  page: number;
  category: string;
  categoryRole: 'leaf' | 'parent' | 'total';
  series: string;
  recordKind: string;
  column: string;
  printed: string;
  kind: BudgetKind;
  witnesses: string[];
  note: string;
};

export type BudgetPage = { fileName: string; page: number; text: string };

export type PageWitness = { fileName: string; page: number; tokens: string[] };

const NOT_A_PAYMENT = 'This is not a vendor payment and it is not a newly executed disbursement.';

export const PAGE_WITNESSES: PageWitness[] = [
  { fileName: 'sanford-fy2026.pdf', page: 73, tokens: ['85,590,488 (85,590,488)'] },
  { fileName: 'sanford-fy2027.pdf', page: 1, tokens: ['Resolution No. 2026-3504', 'adopting a City budget', 'October 1, 2026', 'September 30, 2027'] },
  { fileName: 'sanford-fy2027.pdf', page: 5, tokens: ['exceeds $215 million'] },
];

export const BUDGET_LINES: BudgetLine[] = [
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2026', period: '2026-09-30', basis: 'adopted-budget',
    fileName: 'sanford-fy2026.pdf', page: 54, category: 'General Fund ad valorem taxes', categoryRole: 'leaf',
    series: 'adopted-budget:ad-valorem', recordKind: 'budget-line', column: 'narrative', printed: '$46,899,721', kind: 'whole-dollars',
    witnesses: ['FY25-26', '$46,899,721', '54.80%'],
    note: 'Printed "$46,899,721" on page 54 for General Fund FY25-26 ad valorem. The page says approximately 54.80% of General Fund revenues. That percentage was not forced to equal the schedule division, and the dollars were not rescaled.',
  }),
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2026', period: '2026-09-30', basis: 'adopted-budget',
    fileName: 'sanford-fy2026.pdf', page: 71, category: 'General Fund property (ad valorem)', categoryRole: 'leaf',
    series: 'adopted-budget:general-fund:ad-valorem', recordKind: 'budget-line', column: 'general-fund', printed: '$ 46,899,721', kind: 'whole-dollars',
    witnesses: ['Property (Ad Valorem)', '46,899,721'],
    note: 'Printed "$ 46,899,721" in the General Fund column on page 71. The same whole-dollar token appears in the page 54 narrative. The two rows are two published locations, not two payments. Other fund columns on this row were not stored.',
  }),
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2026', period: '2026-09-30', basis: 'millage-rate',
    fileName: 'sanford-fy2026.pdf', page: 42, category: 'Operating millage', categoryRole: 'leaf',
    series: 'millage:operating', recordKind: 'millage', column: 'citywide', printed: '7.325', kind: 'rate',
    witnesses: ['7.325 mills', 'FY 2016'],
    note: 'Printed millage 7.325. The page says this rate has been in effect since FY 2016. Mills are not dollars and are not stored as USD.',
  }),
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2026', period: '2026-09-30', basis: 'adopted-budget',
    fileName: 'sanford-fy2026.pdf', page: 42, category: 'General Fund increase from the prior final budget', categoryRole: 'leaf',
    series: 'adopted-budget:change:general-fund', recordKind: 'budget-change', column: 'increase', printed: '$7,448,931', kind: 'whole-dollars',
    witnesses: ['General Fund increasing $7,448,931'],
    note: `Printed "$7,448,931" as the General Fund increase from the prior final budget. ${NOT_A_PAYMENT} Other fund increases on the same page were not stored.`,
  }),
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2026', period: '2026-09-30', basis: 'adopted-budget',
    fileName: 'sanford-fy2026.pdf', page: 42, category: 'Citywide budget, approximate', categoryRole: 'total',
    series: 'adopted-budget:citywide:approximate', recordKind: 'reported-total', column: 'citywide', printed: '$228.9 million', kind: 'estimated-millions',
    witnesses: ['approximately $228.9 million'],
    note: 'Printed "approximately $228.9 million" for all citywide activities. The word approximately is kept. The figure stays in millions and is not rewritten as cents.',
  }),
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2026', period: '2026-09-30', basis: 'adopted-budget',
    fileName: 'sanford-fy2026.pdf', page: 71, category: 'General Fund total revenues', categoryRole: 'total',
    series: 'adopted-budget:general-fund:revenue', recordKind: 'budget-line', column: 'general-fund', printed: '85,590,488', kind: 'whole-dollars',
    witnesses: ['Total Revenues', '85,590,488'],
    note: 'Printed "85,590,488" as the first-column Total Revenues on page 71. Page 73 prints the same token beside "(85,590,488)" and a 0 balance. The parenthetical copy was not stored as a negative expenditure, and the 0 was not stored as a second amount. Other fund columns were not stored.',
  }),
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2026', period: '2026-09-30', basis: 'adopted-budget',
    fileName: 'sanford-fy2026.pdf', page: 71, category: 'General Fund public safety', categoryRole: 'leaf',
    series: 'adopted-budget:general-fund:public-safety', recordKind: 'budget-line', column: 'general-fund', printed: '46,825,218', kind: 'whole-dollars',
    witnesses: ['Public Safety', '46,825,218'],
    note: 'Printed "46,825,218" in the General Fund public-safety column. It is a component of the expenditure schedule. It is not added to Total Expenditures/Expenses by this ledger.',
  }),
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2026', period: '2026-09-30', basis: 'adopted-budget',
    fileName: 'sanford-fy2026.pdf', page: 71, category: 'General Fund total expenditures and expenses', categoryRole: 'total',
    series: 'adopted-budget:general-fund:expenditure', recordKind: 'budget-line', column: 'general-fund', printed: '75,186,717', kind: 'whole-dollars',
    witnesses: ['Total Expenditures/Expenses', '75,186,717'],
    note: 'Printed "75,186,717" as the first-column Total Expenditures/Expenses. Other fund columns on that row were not stored. This total is not a list of vendor payments.',
  }),
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2027', period: '2027-09-30', basis: 'millage-rate',
    fileName: 'sanford-fy2027.pdf', page: 6, category: 'Operating millage', categoryRole: 'leaf',
    series: 'millage:operating', recordKind: 'millage', column: 'resolution-motion', printed: '7.225', kind: 'rate',
    witnesses: ['millage of 7.225', 'October 1, 2026', 'September 30, 2027'],
    note: 'Printed millage 7.225 in the Resolution 3503 motion for the fiscal year beginning October 1, 2026 and ending September 30, 2027. Page 5 of the same resolution still says the rate is proposed and that it is a 0.1 mill decrease from 7.325. Mills are not dollars.',
  }),
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2027', period: '2027-09-30', basis: 'adopted-budget',
    fileName: 'sanford-fy2027.pdf', page: 5, category: 'Property tax levy', categoryRole: 'total',
    series: 'adopted-budget:levy', recordKind: 'reported-total', column: 'citywide', printed: '$49.3 million', kind: 'reported-millions',
    witnesses: ['total levy of $49.3 million'],
    note: 'Printed "total levy of $49.3 million". The source gave millions, not cents. It is not stored as 49300000.00. Page 1 adopts the budget; page 5 still uses the word proposed for this levy sentence.',
  }),
  line({
    jurisdictionId: 'us-fl-sanford', entityId: 'city-of-sanford', fiscalYear: '2027', period: '2027-09-30', basis: 'adopted-budget',
    fileName: 'sanford-fy2027.pdf', page: 5, category: 'Citywide operating expenditure decrease', categoryRole: 'leaf',
    series: 'adopted-budget:change:citywide', recordKind: 'budget-change', column: 'decrease', printed: '$13,218,982', kind: 'whole-dollars',
    witnesses: ['decrease by $13,218,982'],
    note: `Printed "$13,218,982" as a decrease in citywide operating expenditures, with 5.8% on the same sentence. ${NOT_A_PAYMENT} The page also says the budget exceeds $215 million. That phrase is a bound, not an exact total, and it was not stored as an amount.`,
  }),
  ...columnLines({
    jurisdictionId: 'us-fl-seminole-county', entityId: 'seminole-county', fileName: 'seminole-fy26-tentative.pdf', page: 2,
    category: 'Countywide sources, taxes', witnesses: ['TAXES', '416,813,860', '400,250,600', '500,546,175', '100,295,575'],
    columns: [
      { column: 'fy24-actual', fiscalYear: '2024', period: '2024-09-30', basis: 'source-reported-actual', series: 'budget-column:fy24-actual:taxes', printed: '416,813,860', recordKind: 'budget-line', categoryRole: 'parent' },
      { column: 'fy25-adopted-column', fiscalYear: '2025', period: '2025-09-30', basis: 'reprinted-adopted-column', series: 'budget-column:fy25-adopted:taxes', printed: '400,250,600', recordKind: 'budget-line', categoryRole: 'parent' },
      { column: 'fy26-tentative', fiscalYear: '2026', period: '2026-09-30', basis: 'tentative-budget', series: 'budget-column:fy26-tentative:taxes', printed: '500,546,175', recordKind: 'budget-line', categoryRole: 'parent' },
      { column: 'variance', fiscalYear: '2026', period: '2026-09-30', basis: 'budget-variance', series: 'budget-column:variance:taxes', printed: '100,295,575', recordKind: 'budget-change', categoryRole: 'leaf' },
    ],
    note: 'Read from the FY26 tentative budget, under FY24 ACTUALS, FY25 ADOPTED BUDGET, FY26 TENTATIVE BUDGET, and VARIANCE. The FY26 column is tentative, not an adopted budget. The variance is the printed column. It is not a disbursement. 400,250,600 plus 100,295,575 equals the printed 500,546,175. The stored tokens were not replaced by that sum.',
  }),
  ...columnLines({
    jurisdictionId: 'us-fl-seminole-county', entityId: 'seminole-county', fileName: 'seminole-fy26-tentative.pdf', page: 2,
    category: 'Countywide sources total', witnesses: ['SOURCES Total', '912,515,160', '1,099,097,799', '1,215,087,959', '115,990,160'],
    columns: [
      { column: 'fy24-actual', fiscalYear: '2024', period: '2024-09-30', basis: 'source-reported-actual', series: 'budget-column:fy24-actual:sources-total', printed: '912,515,160', recordKind: 'budget-line', categoryRole: 'total' },
      { column: 'fy25-adopted-column', fiscalYear: '2025', period: '2025-09-30', basis: 'reprinted-adopted-column', series: 'budget-column:fy25-adopted:sources-total', printed: '1,099,097,799', recordKind: 'budget-line', categoryRole: 'total' },
      { column: 'fy26-tentative', fiscalYear: '2026', period: '2026-09-30', basis: 'tentative-budget', series: 'budget-column:fy26-tentative:sources-total', printed: '1,215,087,959', recordKind: 'budget-line', categoryRole: 'total' },
      { column: 'variance', fiscalYear: '2026', period: '2026-09-30', basis: 'budget-variance', series: 'budget-column:variance:sources-total', printed: '115,990,160', recordKind: 'budget-change', categoryRole: 'leaf' },
    ],
    note: 'Printed SOURCES Total on the tentative budget. It is a different series from the taxes line and is not added to it. Component lines between taxes and this total were visible and were not stored.',
  }),
  ...columnLines({
    jurisdictionId: 'us-fl-seminole-county', entityId: 'seminole-county', fileName: 'seminole-fy26-tentative.pdf', page: 3,
    category: 'General Fund 00100', witnesses: ['00100 GENERAL FUND', '411,064,579', '442,577,554', '31,512,975'],
    columns: [
      { column: 'fy25-adopted-column', fiscalYear: '2025', period: '2025-09-30', basis: 'reprinted-adopted-column', series: 'budget-column:fy25-adopted:general-fund', printed: '411,064,579', recordKind: 'budget-line', categoryRole: 'total' },
      { column: 'fy26-tentative', fiscalYear: '2026', period: '2026-09-30', basis: 'tentative-budget', series: 'budget-column:fy26-tentative:general-fund', printed: '442,577,554', recordKind: 'budget-line', categoryRole: 'total' },
      { column: 'variance', fiscalYear: '2026', period: '2026-09-30', basis: 'budget-variance', series: 'budget-column:variance:general-fund', printed: '31,512,975', recordKind: 'budget-change', categoryRole: 'leaf' },
    ],
    note: 'Printed on the tentative budget for fund 00100. The page repeats the same three tokens on GENERAL FUND Total; that repeat was not stored again. 411,064,579 plus 31,512,975 equals the printed 442,577,554. The FY26 amount is tentative, not adopted. Other funds on the page were not stored.',
  }),
  ...rateColumns('Countywide millage', 'millage:countywide', ['COUNTYWIDE', '4.8751', '4.8751', '5.3751', '0.50'], ['4.8751', '4.8751', '5.3751', '0.50']),
  ...rateColumns('Roads MSTU millage', 'millage:roads-mstu', ['ROADS MSTU', '0.1107', '0.1107', '0.1107', '0.0000'], ['0.1107', '0.1107', '0.1107', '0.0000']),
  ...rateColumns('Fire MSTU millage', 'millage:fire-mstu', ['FIRE MSTU', '2.7649', '2.7649', '2.7649', '0.0000'], ['2.7649', '2.7649', '2.7649', '0.0000']),
  ...columnLines({
    jurisdictionId: 'us-fl-seminole-county', entityId: 'seminole-county', fileName: 'seminole-fy25-amendments.pdf', page: 1,
    category: 'General Fund 00100 sources total', witnesses: ['FY25 ADOPTED', 'AMENDMENTS', 'FY25 CURRENT', 'SOURCES Total', '(411,064,579)', '(25,882,919)', '(436,947,498)'],
    columns: [
      { column: 'fy25-adopted', fiscalYear: '2025', period: '2025-09-30', basis: 'adopted-budget', series: 'budget-column:fy25-adopted:sources-total', printed: '(411,064,579)', kind: 'parenthetical', recordKind: 'budget-line', categoryRole: 'total' },
      { column: 'fy25-amendments', fiscalYear: '2025', period: '2025-09-30', basis: 'budget-amendment', series: 'budget-column:fy25-amendments:sources-total', printed: '(25,882,919)', kind: 'parenthetical', recordKind: 'budget-amendment', categoryRole: 'parent' },
      { column: 'fy25-current', fiscalYear: '2025', period: '2025-09-30', basis: 'current-budget', series: 'budget-column:fy25-current:sources-total', printed: '(436,947,498)', kind: 'parenthetical', recordKind: 'budget-line', categoryRole: 'total' },
    ],
    note: 'Printed with parentheses on the FY2025 budget-with-amendments report, columns FY25 ADOPTED BUDGET, FY25 BUDGET AMENDMENTS, and FY25 CURRENT BUDGET. Parentheses are the published credit-style form. They were not flipped into a negative expenditure and they were not dropped to make an exact amount. The absolute values 411064579 and 25882919 add to 436947498. That identity is a check. The stored literals stay parenthetical, so they are not added to other USD facts.',
  }),
];

export function tokensInOrder(text: string, tokens: string[]): boolean {
  let from = 0;
  for (const token of tokens) {
    const index = text.indexOf(token, from);
    if (index < 0) return false;
    from = index + token.length;
  }
  return true;
}

export function wholeDollarLiteral(printed: string): string {
  const match = /^\$?\s*(\d{1,3}(?:,\d{3})+|\d+)$/.exec(printed.trim());
  if (!match) throw new Error(`not a printed whole-dollar token: ${printed}`);
  const digits = match[1]!.replaceAll(',', '');
  if (!/^(?:0|[1-9]\d*)$/.test(digits)) throw new Error('not a canonical whole number');
  return `${digits}.00`;
}

export function parentheticalLiteral(printed: string): string {
  if (!/^\(\d{1,3}(?:,\d{3})+\)$/.test(printed)) throw new Error(`not a parenthetical token: ${printed}`);
  if (moneyFromLiteral(printed).figure?.kind !== 'unavailable') throw new Error('parentheses became an amount');
  return printed;
}

export function rateLiteral(printed: string): string {
  if (!/^\d+\.\d{2,4}$/.test(printed)) throw new Error(`not a rate token: ${printed}`);
  return printed;
}

export function millionsLiteral(printed: string): string {
  const match = /^\$(\d+(?:\.\d+)?) million$/.exec(printed.trim());
  if (!match) throw new Error(`not a millions token: ${printed}`);
  return match[1]!;
}

export function absoluteSum(parts: string[], total: string): boolean {
  const digits = (token: string) => BigInt(token.replace(/[(),$]/g, '').replaceAll(',', ''));
  return parts.reduce((sum, part) => sum + digits(part), 0n) === digits(total);
}

/** Exact share in hundredths of a percent. A non-zero remainder means the printed percentage was not forced. */
export function shareRemainder(part: string, total: string, percentHundredths: bigint): bigint {
  return BigInt(part) * 10000n - percentHundredths * BigInt(total);
}

export function budgetIdentityChecks(): { name: string; holds: boolean }[] {
  return [
    { name: 'seminole-amendment-absolute-identity', holds: absoluteSum(['411,064,579', '25,882,919'], '436,947,498') },
    { name: 'seminole-taxes-variance-identity', holds: absoluteSum(['400,250,600', '100,295,575'], '500,546,175') },
    { name: 'seminole-general-fund-variance-identity', holds: absoluteSum(['411,064,579', '31,512,975'], '442,577,554') },
    { name: 'sanford-ad-valorem-share-not-forced', holds: shareRemainder('46899721', '85590488', 5480n) !== 0n },
  ];
}

export function verifyWitnesses(pages: BudgetPage[], witnesses: PageWitness[]): void {
  for (const witness of witnesses) {
    const page = pages.find((item) => item.fileName === witness.fileName && item.page === witness.page);
    if (!page || !tokensInOrder(page.text, witness.tokens)) {
      throw new Error(`missing page witness ${witness.fileName} page ${witness.page}`);
    }
  }
}

export function budgetFacts(lines: BudgetLine[], pages: BudgetPage[], observationId: string): ExplorerFact[] {
  verifyWitnesses(pages, PAGE_WITNESSES.filter((witness) => lines.some((line) => line.fileName === witness.fileName)));
  return lines.map((line) => {
    const page = pages.find((item) => item.fileName === line.fileName && item.page === line.page);
    if (!page || !tokensInOrder(page.text, line.witnesses)) {
      throw new Error(`missing printed token for ${line.fileName} page ${line.page} ${line.printed}`);
    }
    const interpreted = interpret(line);
    return makeFact({
      naturalKey: `budget|${line.jurisdictionId}|${line.fiscalYear}|${line.basis}|${line.series}|${line.category}|${line.column}`,
      observationId,
      jurisdictionId: line.jurisdictionId,
      entityId: line.entityId,
      period: line.period,
      fiscalYear: line.fiscalYear,
      basis: line.basis,
      unit: interpreted.unit,
      category: line.category,
      categoryRole: line.categoryRole,
      series: line.series,
      eventType: 'budget',
      recordKind: line.recordKind,
      literal: interpreted.literal,
      figure: interpreted.figure,
      unitNote: `${line.note} Printed token ${JSON.stringify(line.printed)}. Source ${line.fileName} page ${line.page}, column ${line.column}. ${NOT_A_PAYMENT}`,
      sourceLocation: `${line.fileName}#page=${line.page};column=${line.column}`,
      parentId: null,
      accountCode: null,
      sequenceLevel: null,
      lineCode: null,
      revisionOf: null,
      flowClass: 'aggregate-flow',
    });
  });
}

function interpret(line: BudgetLine): Pick<ExplorerFact, 'unit' | 'literal' | 'figure'> {
  if (line.kind === 'whole-dollars') {
    const money = moneyFromLiteral(wholeDollarLiteral(line.printed));
    if (money.figure?.kind !== 'exact' || money.figure.scale !== 2) throw new Error('whole dollars did not stay at scale 2');
    return { unit: money.unit, literal: money.literal, figure: money.figure };
  }
  if (line.kind === 'parenthetical') {
    const literal = parentheticalLiteral(line.printed);
    return { unit: 'unavailable', literal, figure: { kind: 'unavailable' } };
  }
  if (line.kind === 'rate') {
    return { unit: 'unavailable', literal: rateLiteral(line.printed), figure: { kind: 'unavailable' } };
  }
  const literal = millionsLiteral(line.printed);
  if (line.kind === 'estimated-millions') return { unit: 'USD', literal, figure: { kind: 'estimated', literal, unit: 'millions' } };
  return { unit: 'USD', literal, figure: reportedAmount('USD', literal, 'millions', null) };
}

function line(input: BudgetLine): BudgetLine {
  return input;
}

function columnLines(input: {
  jurisdictionId: string;
  entityId: string;
  fileName: string;
  page: number;
  category: string;
  witnesses: string[];
  note: string;
  columns: {
    column: string;
    fiscalYear: string;
    period: string;
    basis: string;
    series: string;
    printed: string;
    recordKind: string;
    categoryRole: 'leaf' | 'parent' | 'total';
    kind?: BudgetKind;
  }[];
}): BudgetLine[] {
  return input.columns.map((column) => line({
    jurisdictionId: input.jurisdictionId,
    entityId: input.entityId,
    fiscalYear: column.fiscalYear,
    period: column.period,
    basis: column.basis,
    fileName: input.fileName,
    page: input.page,
    category: input.category,
    categoryRole: column.categoryRole,
    series: column.series,
    recordKind: column.recordKind,
    column: column.column,
    printed: column.printed,
    kind: column.kind ?? 'whole-dollars',
    witnesses: input.witnesses,
    note: input.note,
  }));
}

function rateColumns(category: string, series: string, witnesses: string[], printed: string[]): BudgetLine[] {
  const columns = ['fy24-actual', 'fy25-adopted-column', 'fy26-tentative', 'variance'] as const;
  const years = [
    { fiscalYear: '2024', period: '2024-09-30' },
    { fiscalYear: '2025', period: '2025-09-30' },
    { fiscalYear: '2026', period: '2026-09-30' },
    { fiscalYear: '2026', period: '2026-09-30' },
  ];
  return printed.map((token, index) => line({
    jurisdictionId: 'us-fl-seminole-county',
    entityId: 'seminole-county',
    fiscalYear: years[index]!.fiscalYear,
    period: years[index]!.period,
    basis: 'millage-rate',
    fileName: 'seminole-fy26-tentative.pdf',
    page: 2,
    category,
    categoryRole: 'leaf',
    series: `${series}:${columns[index]}`,
    recordKind: 'millage',
    column: columns[index]!,
    printed: token,
    kind: 'rate',
    witnesses,
    note: `Printed millage under PROPERTY TAX RATE (MILLS) on the FY26 tentative budget. Column ${columns[index]}. A millage rate is not a dollar amount. Value-of-a-mill lines printed in "M" units were not converted.`,
  }));
}
