// Reproducible check of published partition lines.
// It does not rewrite literals and it does not call a difference fraud.

import { addExact, type ExactAmount } from './money.ts';
import type { ExplorerFact } from './semantics.ts';

export type InvestigationClass = 'explained' | 'ingestion-defect' | 'mapping-defect' | 'source-inconsistency' | 'unresolved';

export type PairCheck = {
  onLine: string | null;
  offLine: string | null;
  onLiteral: string;
  offLiteral: string;
  sumLiteral: string;
  matchesTotal: boolean;
};

export type PartitionFinding = {
  period: string;
  series: string;
  classification: InvestigationClass;
  totalLiteral: string | null;
  totalLine: string | null;
  pairs: PairCheck[];
  note: string;
};

export function explainOutlayPartition(
  facts: ExplorerFact[],
  period: string,
  series: string,
  onName = 'Total On-Budget',
  offName = 'Total Off-Budget',
  totalName = 'Total Outlays',
): PartitionFinding {
  const scoped = facts.filter((fact) => fact.period === period && fact.series === series);
  const ons = exactNamed(scoped, onName);
  const offs = exactNamed(scoped, offName);
  const totals = scoped.filter((fact) => fact.category === totalName && fact.categoryRole === 'total' && fact.figure?.kind === 'exact' && fact.literal);
  const total = totals.length === 1 ? totals[0] : undefined;
  if (!total || total.figure?.kind !== 'exact' || !total.literal) {
    return { period, series, classification: 'unresolved', totalLiteral: null, totalLine: null, pairs: [], note: totals.length > 1 ? 'More than one exact published total is stored. No amount was changed.' : 'The published total was not stored as one exact literal. No amount was changed.' };
  }
  if (ons.some((fact) => badLiteral(fact)) || offs.some((fact) => badLiteral(fact))) {
    return { period, series, classification: 'ingestion-defect', totalLiteral: total.literal, totalLine: total.lineCode, pairs: [], note: 'A stored literal is not a canonical decimal. It was not rewritten.' };
  }
  const pairs: PairCheck[] = [];
  for (const on of ons) {
    for (const off of offs) {
      if (on.figure?.kind !== 'exact' || off.figure?.kind !== 'exact' || !on.literal || !off.literal) continue;
      const sum = addExact(on.figure, off.figure);
      pairs.push({
        onLine: on.lineCode,
        offLine: off.lineCode,
        onLiteral: on.literal,
        offLiteral: off.literal,
        sumLiteral: formatExactLiteral(sum),
        matchesTotal: sum.minor === total.figure.minor && sum.scale === total.figure.scale && sum.currency === total.figure.currency,
      });
    }
  }
  const matches = pairs.filter((pair) => pair.matchesTotal);
  const duplicateLabels = ons.length > 1 || offs.length > 1;
  if (ons.length === 0 || offs.length === 0) {
    return { period, series, classification: 'unresolved', totalLiteral: total.literal, totalLine: total.lineCode, pairs, note: 'One side of the named partition was absent. No amount was changed. This is not a fraud finding.' };
  }
  if (duplicateLabels && matches.length === 1) {
    const match = matches[0]!;
    return {
      period,
      series,
      classification: 'mapping-defect',
      totalLiteral: total.literal,
      totalLine: total.lineCode,
      pairs,
      note: `The category names are duplicated. Line ${match.onLine} (${match.onLiteral}) plus line ${match.offLine} (${match.offLiteral}) equals published Total Outlays ${total.literal} in exact USD scale 2, with no rescaling. The other same-named lines are a separate published subtotal and are not part of that sum. The stored comparison matched on the name alone. Literals were not modified. This is not a fraud finding.`,
    };
  }
  if (duplicateLabels && matches.length === 0) {
    return { period, series, classification: 'unresolved', totalLiteral: total.literal, totalLine: total.lineCode, pairs, note: 'No stored pair reproduces the published total in exact arithmetic. Literals were not modified. This is not a fraud finding.' };
  }
  if (duplicateLabels) {
    return { period, series, classification: 'source-inconsistency', totalLiteral: total.literal, totalLine: total.lineCode, pairs, note: 'More than one pair reproduces the published total. The labels do not identify a single partition. Literals were not modified.' };
  }
  if (matches.length === 1) {
    return { period, series, classification: 'explained', totalLiteral: total.literal, totalLine: total.lineCode, pairs, note: 'The single on-budget line plus the single off-budget line reproduces the published total. No rescaling was applied.' };
  }
  return { period, series, classification: 'unresolved', totalLiteral: total.literal, totalLine: total.lineCode, pairs, note: 'The only stored pair does not reproduce the published total. Literals were not modified. This is not a fraud finding.' };
}

function exactNamed(facts: ExplorerFact[], category: string): ExplorerFact[] {
  return facts.filter((fact) => fact.category === category && fact.figure?.kind === 'exact' && fact.literal);
}

function badLiteral(fact: ExplorerFact): boolean {
  return fact.literal !== null && !/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(fact.literal);
}

/** Derived reading of a finding. It does not change the finding or any stored literal. */
export function correctedPartition(finding: PartitionFinding): {
  historicalClassification: InvestigationClass;
  interpretation: 'reproduces-published-total' | 'not-established';
  onLine: string | null;
  offLine: string | null;
  independentSum: string | null;
  publishedTotal: string | null;
  note: string;
} {
  const match = finding.pairs.find((pair) => pair.matchesTotal);
  if (!match) {
    return {
      historicalClassification: finding.classification,
      interpretation: 'not-established',
      onLine: null,
      offLine: null,
      independentSum: null,
      publishedTotal: finding.totalLiteral,
      note: 'No stored pair reproduces the published total. Historical rows were not rewritten.',
    };
  }
  return {
    historicalClassification: finding.classification,
    interpretation: 'reproduces-published-total',
    onLine: match.onLine,
    offLine: match.offLine,
    independentSum: match.sumLiteral,
    publishedTotal: finding.totalLiteral,
    note: `Line ${match.onLine} plus line ${match.offLine} equals the published total by an independent exact sum. The historical ${finding.classification} row is unchanged.`,
  };
}

export function formatExactLiteral(amount: ExactAmount): string {
  const negative = amount.minor.startsWith('-');
  const digits = (negative ? amount.minor.slice(1) : amount.minor).padStart(amount.scale + 1, '0');
  const whole = digits.slice(0, digits.length - amount.scale);
  const fraction = amount.scale === 0 ? '' : `.${digits.slice(digits.length - amount.scale)}`;
  return `${negative ? '-' : ''}${whole}${fraction}`;
}
