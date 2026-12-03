// Computed alerts. Each one names the rule, the sources, and the stored evidence.
// An alert is not a finding of fraud or corruption.

import { existsSync, readFileSync } from 'node:fs';
import { explainOutlayPartition, type PartitionFinding } from './investigate.ts';
import type { ExplorerFact, ExplorerView } from './semantics.ts';

export type MonitorRule = { id: string; name: string; comparisonRule: string; explanation: string };

export type Alert = {
  id: string;
  ruleId: string;
  explanation: string;
  sources: string[];
  comparisonRule: string;
  evidence: string;
  jurisdictionId: string | null;
  period: string | null;
};

const DEFAULT_RULES: MonitorRule[] = [
  {
    id: 'table5-partition',
    name: 'Table 5 on-budget and off-budget partition',
    comparisonRule: 'Exactly one pair of Total On-Budget and Total Off-Budget lines must reproduce published Total Outlays in USD scale 2. Same-named lines that do not belong to that pair stay visible and are not added.',
    explanation: 'Duplicate category names made a name-only selector ambiguous. This alert keeps the stored literals and shows which line codes reproduce the published total.',
  },
  {
    id: 'stored-discrepancy',
    name: 'Stored reconciliation difference',
    comparisonRule: 'A stored comparison whose status is discrepancy remains in the queue until a later investigation classifies it. The original amounts are not rewritten.',
    explanation: 'The stored comparison reports a difference between two figures. That is not a finding of fraud or corruption.',
  },
  {
    id: 'coverage-gap',
    name: 'Reporting coverage gap',
    comparisonRule: 'Omitted source rows are counted. They are not treated as zero and they are not withdrawn from earlier verified rows.',
    explanation: 'The import recorded rows it did not store, or a dataset whose total is unknown. The gap stays visible.',
  },
  {
    id: 'freshness',
    name: 'Source freshness',
    comparisonRule: 'Freshness is the newest stored statement date compared with the source cadence. A stale date is not a missing payment.',
    explanation: 'The newest stored federal statement date is shown against the monthly publication cadence.',
  },
];

export function loadRules(): MonitorRule[] {
  const path = 'config/monitoring-rules.json';
  if (!existsSync(path)) return DEFAULT_RULES;
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as { rules?: MonitorRule[] };
  return parsed.rules && parsed.rules.length > 0 ? parsed.rules : DEFAULT_RULES;
}

export function outlayFindings(facts: ExplorerFact[]): PartitionFinding[] {
  const series = 'fytd:net-outlay:t5';
  const periods = [...new Set(facts.filter((fact) => fact.series === series && fact.period).map((fact) => fact.period!))].sort();
  return periods.map((period) => explainOutlayPartition(facts, period, series));
}

export function buildAlerts(view: Pick<ExplorerView, 'facts' | 'comparisons' | 'coverage'>, rules = loadRules()): Alert[] {
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const alerts: Alert[] = [];
  const partitionRule = byId.get('table5-partition') ?? DEFAULT_RULES[0]!;
  for (const finding of outlayFindings(view.facts)) {
    if (finding.classification === 'explained') continue;
    const match = finding.pairs.find((pair) => pair.matchesTotal);
    alerts.push({
      id: `alert-t5-${finding.period}`,
      ruleId: partitionRule.id,
      explanation: `${partitionRule.explanation} ${finding.note}`,
      sources: ['Monthly Treasury Statement Table 5', finding.series, finding.period],
      comparisonRule: partitionRule.comparisonRule,
      evidence: match
        ? `Line ${match.onLine} ${match.onLiteral} plus line ${match.offLine} ${match.offLiteral} equals ${match.sumLiteral}. Published total ${finding.totalLiteral}. Classification ${finding.classification}.`
        : `Classification ${finding.classification}. Published total ${finding.totalLiteral ?? 'absent'}.`,
      jurisdictionId: 'us-federal',
      period: finding.period,
    });
  }
  const discrepancyRule = byId.get('stored-discrepancy') ?? DEFAULT_RULES[1]!;
  for (const row of view.comparisons.filter((item) => item.status === 'discrepancy')) {
    alerts.push({
      id: `alert-cmp-${row.id}`,
      ruleId: discrepancyRule.id,
      explanation: `${discrepancyRule.explanation} ${row.note}`,
      sources: [row.leftLabel, row.rightLabel, row.observationId],
      comparisonRule: discrepancyRule.comparisonRule,
      evidence: `${row.period}: ${row.leftLabel} versus ${row.rightLabel}. Status ${row.status}.`,
      jurisdictionId: null,
      period: row.period,
    });
  }
  const coverageRule = byId.get('coverage-gap') ?? DEFAULT_RULES[2]!;
  for (const note of view.coverage) {
    if (note.omittedCount <= 0 && note.totalCount !== null) continue;
    alerts.push({
      id: `alert-cov-${note.id}`,
      ruleId: coverageRule.id,
      explanation: `${coverageRule.explanation} ${note.note}`,
      sources: [note.datasetId, note.jurisdictionId],
      comparisonRule: coverageRule.comparisonRule,
      evidence: `Fetched ${note.fetchedCount}. Reported total ${note.totalCount === null ? 'unknown' : note.totalCount}. Omitted ${note.omittedCount}.`,
      jurisdictionId: note.jurisdictionId,
      period: null,
    });
  }
  const freshnessRule = byId.get('freshness') ?? DEFAULT_RULES[3]!;
  const latest = view.facts
    .filter((fact) => fact.jurisdictionId === 'us-federal' && fact.series === 'fytd:net-receipt:t4' && fact.period)
    .map((fact) => fact.period!)
    .sort()
    .at(-1);
  if (latest) {
    alerts.push({
      id: 'alert-freshness-mts',
      ruleId: freshnessRule.id,
      explanation: `${freshnessRule.explanation} Newest stored Table 4 statement date is ${latest}. Monthly Treasury Statement publication is monthly. This date is not a claim that later economic events are absent.`,
      sources: ['Monthly Treasury Statement Table 4', 'fytd:net-receipt:t4'],
      comparisonRule: freshnessRule.comparisonRule,
      evidence: `Latest stored statement date ${latest}.`,
      jurisdictionId: 'us-federal',
      period: latest,
    });
  }
  return alerts;
}
