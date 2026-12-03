// Comparisons name the values, period, basis, and sources. Different bases are not missing money.

import { compareExact, type ExactAmount } from './money.ts';

export type Basis = 'cash' | 'accrual' | 'budgetary' | 'source-reported-aggregate' | 'source-reported-obligation' | 'unknown';

export type Comparison = {
  status: 'matched' | 'discrepancy' | 'incomparable-basis' | 'incomplete';
  period: string;
  left: { label: string; basis: Basis; amount: ExactAmount | null; sourceId: string };
  right: { label: string; basis: Basis; amount: ExactAmount | null; sourceId: string };
  note: string;
};

export function compareFigures(input: {
  period: string;
  left: Comparison['left'];
  right: Comparison['right'];
}): Comparison {
  if (!input.left.amount || !input.right.amount) {
    return { status: 'incomplete', period: input.period, left: input.left, right: input.right, note: 'one side has no exact amount' };
  }
  if (input.left.basis !== input.right.basis || input.left.basis === 'unknown') {
    return {
      status: 'incomparable-basis',
      period: input.period,
      left: input.left,
      right: input.right,
      note: 'these figures do not share an accounting basis, so the difference is not evidence of missing money',
    };
  }
  const order = compareExact(input.left.amount, input.right.amount);
  if (order === 0) {
    return { status: 'matched', period: input.period, left: input.left, right: input.right, note: 'the exact amounts match for this basis and period' };
  }
  return {
    status: 'discrepancy',
    period: input.period,
    left: input.left,
    right: input.right,
    note: 'the exact amounts differ for the same basis and period',
  };
}

export type Anomaly = {
  kind: 'duplicate-payment' | 'outside-encoded-authorization' | 'unmatched-invoice' | 'reporting-gap';
  recordIds: string[];
  explanation: string;
  determination: 'investigation-lead';
};

export function duplicatePaymentLead(ids: string[]): Anomaly {
  return {
    kind: 'duplicate-payment',
    recordIds: ids,
    explanation: 'two disbursement records share an idempotency-distinct identity and the same payee, amount, and date',
    determination: 'investigation-lead',
  };
}
