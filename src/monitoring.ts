// Computed alerts. Each one names the rule, the sources, and the stored evidence.
// An alert is not a finding of fraud or corruption.

import { existsSync, readFileSync } from 'node:fs';
import { explainOutlayPartition, type PartitionFinding } from './investigate.ts';
import type { CoverageNote, ExplorerComparison, ExplorerFact, ExplorerView, SourceObservation } from './semantics.ts';

export type MonitorRule = { id: string; name: string; comparisonRule: string; explanation: string };

export type AlertLink = {
  kind: 'fact' | 'source' | 'rule' | 'dataset' | 'coverage';
  href: string;
  label: string;
};

export type Alert = {
  id: string;
  ruleId: string;
  explanation: string;
  sources: string[];
  comparisonRule: string;
  evidence: string;
  jurisdictionId: string | null;
  period: string | null;
  links: AlertLink[];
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

export function buildAlerts(view: Pick<ExplorerView, 'facts' | 'comparisons' | 'coverage' | 'sourceObservations'>, rules = loadRules()): Alert[] {
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  const alerts: Alert[] = [];
  const partitionRule = byId.get('table5-partition') ?? DEFAULT_RULES[0]!;
  for (const finding of outlayFindings(view.facts)) {
    if (finding.classification === 'explained') continue;
    const match = finding.pairs.find((pair) => pair.matchesTotal);
    const facts = partitionFacts(view.facts, finding);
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
      links: uniqueLinks([...facts.map(factLink), ...sourceLinks(facts), ruleLink(partitionRule)]),
    });
  }
  const discrepancyRule = byId.get('stored-discrepancy') ?? DEFAULT_RULES[1]!;
  for (const row of view.comparisons.filter((item) => item.status === 'discrepancy')) {
    const facts = discrepancyFacts(view.facts, row);
    alerts.push({
      id: `alert-cmp-${row.id}`,
      ruleId: discrepancyRule.id,
      explanation: `${discrepancyRule.explanation} ${row.note}`,
      sources: [row.leftLabel, row.rightLabel, row.observationId],
      comparisonRule: discrepancyRule.comparisonRule,
      evidence: `${row.period}: ${row.leftLabel} versus ${row.rightLabel}. Status ${row.status}.`,
      jurisdictionId: null,
      period: row.period,
      links: uniqueLinks([
        ...facts.map(factLink),
        ...(row.observationId ? [sourceLink(row.observationId, row.observationId)] : []),
        ...sourceLinks(facts),
        ruleLink(discrepancyRule),
      ]),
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
      links: coverageLinks(note, view.sourceObservations, coverageRule),
    });
  }
  const freshnessRule = byId.get('freshness') ?? DEFAULT_RULES[3]!;
  const latest = view.facts
    .filter((fact) => fact.jurisdictionId === 'us-federal' && fact.series === 'fytd:net-receipt:t4' && fact.period)
    .map((fact) => fact.period!)
    .sort()
    .at(-1);
  if (latest) {
    const totals = view.facts.filter((fact) => fact.jurisdictionId === 'us-federal' && fact.series === 'fytd:net-receipt:t4' && fact.period === latest && fact.category === 'Total -- Receipts' && fact.categoryRole === 'total');
    const supporting = totals.length > 0 ? totals : view.facts.filter((fact) => fact.jurisdictionId === 'us-federal' && fact.series === 'fytd:net-receipt:t4' && fact.period === latest).slice(0, 1);
    alerts.push({
      id: 'alert-freshness-mts',
      ruleId: freshnessRule.id,
      explanation: `${freshnessRule.explanation} Newest stored Table 4 statement date is ${latest}. Monthly Treasury Statement publication is monthly. This date is not a claim that later economic events are absent.`,
      sources: ['Monthly Treasury Statement Table 4', 'fytd:net-receipt:t4'],
      comparisonRule: freshnessRule.comparisonRule,
      evidence: `Latest stored statement date ${latest}.`,
      jurisdictionId: 'us-federal',
      period: latest,
      links: uniqueLinks([...supporting.map(factLink), ...sourceLinks(supporting), ruleLink(freshnessRule)]),
    });
  }
  return alerts;
}

function partitionFacts(facts: ExplorerFact[], finding: PartitionFinding): ExplorerFact[] {
  const match = finding.pairs.find((pair) => pair.matchesTotal);
  const lines = new Set([match?.onLine, match?.offLine].filter((line): line is string => Boolean(line)));
  const paired = facts.filter((fact) => fact.period === finding.period && fact.series === finding.series && fact.lineCode !== null && lines.has(fact.lineCode));
  const totals = facts.filter((fact) => fact.period === finding.period && fact.series === finding.series && fact.category === 'Total Outlays' && fact.categoryRole === 'total');
  return [...totals, ...paired];
}

function discrepancyFacts(facts: ExplorerFact[], row: ExplorerComparison): ExplorerFact[] {
  if (/on-budget|off-budget|outlay/i.test(`${row.leftLabel} ${row.rightLabel}`)) {
    const finding = outlayFindings(facts).find((item) => item.period === row.period);
    if (finding) return partitionFacts(facts, finding);
  }
  const cited = facts.filter((fact) => fact.observationId === row.observationId);
  return cited.length > 0 && cited.length <= 12 ? cited : [];
}

function coverageLinks(note: CoverageNote, observations: SourceObservation[] | undefined, rule: MonitorRule): AlertLink[] {
  const links: AlertLink[] = [
    { kind: 'dataset', href: `/sources#dataset-${note.datasetId}`, label: note.datasetId },
    { kind: 'coverage', href: `/sources#coverage-${note.id}`, label: note.id },
    ruleLink(rule),
  ];
  const observation = observations?.find((row) => row.datasetId === note.datasetId);
  if (observation) links.push(sourceLink(observation.id, observation.datasetId));
  return links;
}

function factLink(fact: ExplorerFact): AlertLink {
  const line = fact.lineCode ? `line ${fact.lineCode} ` : '';
  return { kind: 'fact', href: `/facts/${fact.id}`, label: `${line}${fact.category}`.trim() };
}

function sourceLink(observationId: string, label: string): AlertLink {
  return { kind: 'source', href: `/sources/${observationId}`, label };
}

function sourceLinks(facts: ExplorerFact[]): AlertLink[] {
  return facts.filter((fact) => fact.observationId).map((fact) => sourceLink(fact.observationId, fact.sourceLocation || fact.observationId));
}

function ruleLink(rule: MonitorRule): AlertLink {
  return { kind: 'rule', href: `/monitoring#rule-${rule.id}`, label: rule.name };
}

function uniqueLinks(links: AlertLink[]): AlertLink[] {
  const seen = new Set<string>();
  return links.filter((link) => {
    const key = `${link.kind}|${link.href}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
