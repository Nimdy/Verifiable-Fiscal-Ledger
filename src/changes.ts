// Financial change events. A revision is a later publication of an existing key.
// It is not, by itself, a newly executed transaction. Withdrawn rows are kept.

import { createHash } from 'node:crypto';
import { exactFromDecimalLiteral, subtractExact } from './money.ts';
import { linkRevision, type CoverageNote, type ExplorerComparison, type ExplorerFact } from './semantics.ts';

export type ChangeKind =
  | 'published'
  | 'revised'
  | 'withdrawn'
  | 'amendment'
  | 'obligation-changed'
  | 'expenditure-reported'
  | 'budget-revised'
  | 'revenue-changed'
  | 'reconciliation-changed'
  | 'reporting-gap';

export type ChangeEvent = {
  id: string;
  kind: ChangeKind;
  naturalKey: string;
  oldFactId: string | null;
  newFactId: string | null;
  oldLiteral: string | null;
  newLiteral: string | null;
  differenceMinor: string | null;
  effectiveOn: string | null;
  observedAt: string;
  period: string | null;
  observationId: string | null;
  note: string;
};

export type PriorFact = { id: string; literal: string | null };

export function admitBatch(
  incoming: ExplorerFact[],
  prior: Map<string, PriorFact>,
  observedAt: string,
  options: { complete: boolean; keyPrefix: string | null; observationId?: string } = { complete: false, keyPrefix: null },
): { facts: ExplorerFact[]; events: ChangeEvent[]; skippedUnchanged: number } {
  const facts: ExplorerFact[] = [];
  const events: ChangeEvent[] = [];
  const seen = new Set<string>();
  let skippedUnchanged = 0;
  for (const fact of incoming) {
    seen.add(fact.naturalKey);
    const earlier = prior.get(fact.naturalKey);
    if (earlier && earlier.literal === fact.literal) {
      skippedUnchanged += 1;
      continue;
    }
    if (earlier && earlier.literal !== fact.literal) {
      const linked = linkRevision(fact, earlier);
      facts.push(linked);
      events.push(eventFor(linked, earlier, observedAt, revisionKind(fact)));
      continue;
    }
    facts.push(fact);
    events.push(eventFor(fact, undefined, observedAt, kindForNew(fact)));
  }
  if (options.complete && options.keyPrefix) {
    for (const [key, earlier] of prior) {
      if (!key.startsWith(options.keyPrefix) || seen.has(key)) continue;
      const withdrawn = withdrawalFact(earlier, key, observedAt, options.observationId ?? `withdrawn-${observedAt}`);
      facts.push(withdrawn);
      events.push({
        id: changeId(key, earlier.id, withdrawn.id, 'withdrawn', observedAt),
        kind: 'withdrawn',
        naturalKey: key,
        oldFactId: earlier.id,
        newFactId: withdrawn.id,
        oldLiteral: earlier.literal,
        newLiteral: null,
        differenceMinor: null,
        effectiveOn: null,
        observedAt,
        period: null,
        observationId: withdrawn.observationId,
        note: 'A later complete snapshot did not include this natural key. The earlier literal remains on the prior fact. This is not a newly executed transaction and it is not a fraud finding.',
      });
    }
  }
  return { facts, events, skippedUnchanged };
}

export function diffLiterals(left: string | null, right: string | null): string | null {
  if (!left || !right) return null;
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(left) || !/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(right)) return null;
  try {
    return subtractExact(exactFromDecimalLiteral('USD', 2, right), exactFromDecimalLiteral('USD', 2, left)).minor;
  } catch {
    return null;
  }
}

function eventFor(fact: ExplorerFact, earlier: PriorFact | undefined, observedAt: string, kind: ChangeKind): ChangeEvent {
  const revision = Boolean(earlier) && (kind === 'revised' || kind === 'budget-revised');
  return {
    id: changeId(fact.naturalKey, earlier?.id ?? '', fact.id, kind, observedAt),
    kind,
    naturalKey: fact.naturalKey,
    oldFactId: earlier?.id ?? null,
    newFactId: fact.id,
    oldLiteral: earlier?.literal ?? null,
    newLiteral: fact.literal,
    differenceMinor: revision ? diffLiterals(earlier?.literal ?? null, fact.literal) : null,
    effectiveOn: fact.period,
    observedAt,
    period: fact.period,
    observationId: fact.observationId,
    note: revision
      ? 'The later observation reports a different literal for the same natural key. The effective period is the publisher period. The observed time is when this process stored the later bytes. This is a revision, not a second execution of the original transaction.'
      : 'Newly stored relative to the facts already in this ledger. It is not evidence that the underlying economic event occurred on the observation timestamp.',
  };
}

function revisionKind(fact: ExplorerFact): ChangeKind {
  if (fact.basis === 'adopted-budget' || fact.basis === 'tentative-budget' || fact.basis === 'budget-amendment' || fact.basis === 'current-budget') return 'budget-revised';
  return 'revised';
}

function kindForNew(fact: ExplorerFact): ChangeKind {
  if (fact.recordKind === 'contract-amendment') return 'amendment';
  if (fact.eventType === 'obligation' || fact.eventType === 'deobligation') return 'obligation-changed';
  if (fact.eventType === 'budget' || fact.basis === 'adopted-budget' || fact.basis === 'tentative-budget' || fact.basis === 'budget-amendment' || fact.basis === 'current-budget' || fact.basis === 'millage-rate' || fact.basis === 'budget-variance' || fact.basis === 'reprinted-adopted-column') return 'published';
  if (fact.eventType === 'receipt' || fact.eventType === 'revenue') return 'revenue-changed';
  if (fact.eventType === 'outlay' || fact.eventType === 'expenditure') return 'expenditure-reported';
  return 'published';
}

function withdrawalFact(earlier: PriorFact, naturalKey: string, observedAt: string, observationId: string): ExplorerFact {
  return linkRevision({
    schema: 'vfl-explorer-fact-v1',
    id: 'pending',
    naturalKey,
    observationId,
    jurisdictionId: 'unknown',
    entityId: 'unknown',
    period: null,
    fiscalYear: null,
    basis: 'source-reported-aggregate',
    unit: 'unavailable',
    category: naturalKey,
    categoryRole: 'leaf',
    series: 'withdrawn',
    eventType: 'withdrawal',
    recordKind: 'normalized-fact',
    literal: null,
    figure: { kind: 'unavailable' },
    unitNote: 'The later complete snapshot omitted this key. The earlier amount is unchanged.',
    sourceLocation: 'withdrawal-marker',
    parentId: null,
    accountCode: null,
    sequenceLevel: null,
    lineCode: null,
    revisionOf: earlier.id,
    verificationStatus: 'unavailable',
    flowClass: 'unknown',
  }, earlier);
}

export function reconciliationChange(row: ExplorerComparison, priorStatus: string | undefined, observedAt: string): ChangeEvent | null {
  if (priorStatus === row.status) return null;
  if (!priorStatus && row.status !== 'discrepancy') return null;
  return {
    id: changeId(`${row.period}|${row.leftLabel}|${row.rightLabel}`, priorStatus ?? '', row.id, 'reconciliation-changed', observedAt),
    kind: 'reconciliation-changed',
    naturalKey: `${row.period}|${row.leftLabel}|${row.rightLabel}`,
    oldFactId: null,
    newFactId: null,
    oldLiteral: priorStatus ?? null,
    newLiteral: row.status,
    differenceMinor: null,
    effectiveOn: row.period,
    observedAt,
    period: row.period,
    observationId: row.observationId,
    note: priorStatus
      ? `The reconciliation status changed from ${priorStatus} to ${row.status}. ${row.note} This is not a newly executed transaction and it is not a fraud finding.`
      : `A reconciliation difference was stored. ${row.note} This is not a fraud finding.`,
  };
}

export function reportingGap(note: CoverageNote, observedAt: string): ChangeEvent | null {
  if (note.omittedCount <= 0) return null;
  return {
    id: changeId(note.datasetId, note.jurisdictionId, String(note.omittedCount), 'reporting-gap', observedAt),
    kind: 'reporting-gap',
    naturalKey: `${note.jurisdictionId}|${note.datasetId}`,
    oldFactId: null,
    newFactId: null,
    oldLiteral: null,
    newLiteral: null,
    differenceMinor: null,
    effectiveOn: null,
    observedAt,
    period: null,
    observationId: null,
    note: `${note.note} Omitted ${note.omittedCount}. Omitted rows were not stored as zero and earlier facts were not withdrawn.`,
  };
}

function changeId(naturalKey: string, oldId: string, newId: string, kind: string, observedAt: string): string {
  const digest = createHash('sha256').update(`${naturalKey}\n${oldId}\n${newId}\n${kind}\n${observedAt}`).digest('hex').slice(0, 24);
  return `c${digest}`;
}


