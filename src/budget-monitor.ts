// Readings of stored budget lines. A class is assigned only from the stored basis
// or from words that are already in the stored category or note.
// No reading invents a transfer, a fund balance, or a budget-to-actual join.

import type { ExplorerFact } from './semantics.ts';

export type BudgetClass =
  | 'proposed'
  | 'adopted'
  | 'amended'
  | 'actual-expenditure'
  | 'estimated-revenue'
  | 'actual-revenue'
  | 'transfer'
  | 'fund-balance'
  | 'millage'
  | 'variance'
  | 'reprinted-column'
  | 'not-a-budget-line';

export type BudgetReading = {
  budgetClass: BudgetClass;
  fiscalPeriod: string | null;
  accountingBasis: string;
  sourceLocation: string;
  comparisonEstablished: false;
  comparisonReason: string;
};

export const BUDGET_COMPARISON_GAP = 'EDR workbook actuals and these PDF lines do not share an account-level key. No budget-to-actual comparison is established.';

export function readBudgetLine(fact: ExplorerFact): BudgetReading {
  const text = `${fact.category} ${fact.unitNote}`;
  const printed = fact.sourceLocation.includes('.pdf#page=');
  const budgetClass = printed ? classOf(fact, text) : 'not-a-budget-line';
  return {
    budgetClass,
    fiscalPeriod: fact.period,
    accountingBasis: fact.basis,
    sourceLocation: fact.sourceLocation,
    comparisonEstablished: false,
    comparisonReason: printed
      ? BUDGET_COMPARISON_GAP
      : 'This row is not a municipal or county budget line. It is not compared with an adopted appropriation.',
  };
}

function classOf(fact: ExplorerFact, text: string): BudgetClass {
  if (fact.basis === 'millage-rate') return 'millage';
  if (fact.basis === 'budget-variance') return 'variance';
  if (fact.basis === 'reprinted-adopted-column') return 'reprinted-column';
  if (/\btransfers?\b/i.test(text)) return 'transfer';
  if (/fund balance/i.test(text)) return 'fund-balance';
  if (fact.basis === 'tentative-budget') return 'proposed';
  if (fact.basis === 'adopted-budget') return 'adopted';
  if (fact.basis === 'budget-amendment' || fact.basis === 'current-budget') return 'amended';
  if (fact.figure?.kind === 'estimated') return 'estimated-revenue';
  if (fact.basis === 'source-reported-actual' && /expend/i.test(text)) return 'actual-expenditure';
  if (fact.basis === 'source-reported-actual') return 'actual-revenue';
  if (fact.figure?.kind === 'reported' && fact.figure.unit === 'millions') return 'estimated-revenue';
  return 'not-a-budget-line';
}
