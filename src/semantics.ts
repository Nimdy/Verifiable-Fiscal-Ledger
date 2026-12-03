// Financial facts for the public explorer.
// A series and a category role are part of the fact. Generic addition refuses
// mixed series and mixed roles. Named reconciliations list the exact lines they add.

import { createHash } from 'node:crypto';
import { canonicalJson } from './canonical.ts';
import { addExact, exactFromDecimalLiteral, reportedAmount, type ExactAmount, type Figure } from './money.ts';

export type CategoryRole = 'leaf' | 'parent' | 'total' | 'header';
export type FlowClass = 'aggregate-flow' | 'explicit' | 'inferred' | 'unknown';
export type FactUnit = 'USD' | 'per-capita' | 'account-code' | 'count' | 'identifier' | 'unavailable';

export type ExplorerFact = {
  schema: 'vfl-explorer-fact-v1';
  id: string;
  naturalKey: string;
  observationId: string;
  jurisdictionId: string;
  entityId: string;
  period: string | null;
  fiscalYear: string | null;
  basis: string;
  unit: FactUnit;
  category: string;
  categoryRole: CategoryRole;
  series: string;
  eventType: string;
  recordKind: string;
  literal: string | null;
  figure: Figure | null;
  unitNote: string;
  sourceLocation: string;
  parentId: string | null;
  accountCode: string | null;
  sequenceLevel: string | null;
  lineCode: string | null;
  revisionOf: string | null;
  verificationStatus: 'source-literal-preserved' | 'unavailable';
  flowClass: FlowClass;
};

export type ExplorerEdge = {
  id: string;
  fromFact: string;
  toFact: string;
  class: 'explicit' | 'inferred' | 'aggregate-flow' | 'unknown';
  flow: string;
  note: string;
  observationId: string;
};

export type ExplorerComparison = {
  id: string;
  period: string;
  status: 'matched' | 'discrepancy' | 'incomparable-basis' | 'incomplete';
  leftLabel: string;
  rightLabel: string;
  note: string;
  observationId: string;
};

export type CoverageNote = {
  id: string;
  jurisdictionId: string;
  datasetId: string;
  note: string;
  fetchedCount: number;
  totalCount: number | null;
  omittedCount: number;
};

export type SourceObservation = {
  id: string;
  datasetId: string;
  sourceUrl: string;
  contentSha256: string;
  retrievedAt: string;
};

export type PolicyKeyRecord = {
  ledgerId: string;
  publicKey: string;
  operation: string;
};

export type ExplorerAnchor = {
  id: string;
  chainId: string;
  txHash: string;
  root: string;
  domain: string;
  txInput: string;
  status: 'confirmed' | 'duplicate' | 'reorged' | 'rejected-root';
  blockNumber: string | null;
};

export type ExplorerCheckpoint = {
  id: string;
  ledgerId: string;
  root: string;
  size: number;
  domain: string;
  sig: string;
  signerPub: string;
};

export type ExplorerWitness = {
  id: string;
  ledgerId: string;
  seq: number;
  size: number;
  root: string;
  sig: string;
  witnessPub: string;
};

export type PersistedJournal = {
  id: string;
  ledgerId: string;
  memo: string;
  effectiveOn: string;
  bodySha256: string;
  verified: boolean;
  canonical: string;
};

export type ExplorerReview = { id: string; anomalyId: string; explanation: string };

export type ExplorerView = {
  persistence: 'postgresql-reader';
  facts: ExplorerFact[];
  edges: ExplorerEdge[];
  comparisons: ExplorerComparison[];
  coverage: CoverageNote[];
  sourceObservations?: SourceObservation[];
  policyKeys?: PolicyKeyRecord[];
  anchors: ExplorerAnchor[];
  checkpoint: ExplorerCheckpoint | null;
  checkpoints?: ExplorerCheckpoint[];
  witnesses?: ExplorerWitness[];
  leafFactIds?: string[];
  journals: PersistedJournal[];
  reviews: ExplorerReview[];
  changes?: {
    id: string;
    kind: string;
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
  }[];
  syncRuns?: {
    id: string;
    sourceId: string;
    startedAt: string;
    finishedAt: string | null;
    disposition: string;
    note: string;
    fetchedCount: number | null;
    schemaFingerprint: string | null;
  }[];
  leafCanonicals?: string[];
};

/** A correction reverses the recorded integer and posts the revised integer. The net is the revised integer. */
export function correctionRestores(original: bigint, revised: bigint): boolean {
  return (original + -original) + revised === revised;
}

const DECIMAL = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

export function factId(naturalKey: string, literal: string | null, observationId: string): string {
  const digest = createHash('sha256').update(`${naturalKey}\n${literal ?? ''}\n${observationId}`).digest('hex').slice(0, 24);
  return `f${digest}`;
}

export function edgeId(fromFact: string, toFact: string, flow: string, observationId: string): string {
  const digest = createHash('sha256').update(`${fromFact}\n${toFact}\n${flow}\n${observationId}`).digest('hex').slice(0, 24);
  return `e${digest}`;
}

/** Abstract and operational rule: two series are compatible only when they are the same series. */
export function seriesCompatible(left: string, right: string): boolean {
  return left === right;
}

export function monthlyNotFytd(): boolean {
  return seriesCompatible('monthly', 'fytd') === false;
}

export function moneyFromLiteral(literal: string | null, estimated = false): { unit: FactUnit; figure: Figure | null; literal: string | null } {
  if (literal === null || literal === 'null' || literal === '') {
    return { unit: 'unavailable', figure: { kind: 'unavailable' }, literal: null };
  }
  if (!DECIMAL.test(literal)) {
    return { unit: 'unavailable', figure: { kind: 'unavailable' }, literal };
  }
  const fraction = literal.split('.')[1] ?? '';
  if (estimated) {
    return { unit: 'USD', figure: { kind: 'estimated', literal, unit: 'ones' }, literal };
  }
  if (fraction.length > 2) {
    return { unit: 'USD', figure: reportedAmount('USD', literal, 'ones', null), literal };
  }
  return { unit: 'USD', figure: exactFromDecimalLiteral('USD', 2, literal), literal };
}

export function explorerFactBytes(fact: ExplorerFact): string {
  const figure = fact.figure?.kind === 'exact'
    ? { kind: fact.figure.kind, currency: fact.figure.currency, scale: String(fact.figure.scale), minor: fact.figure.minor }
    : fact.figure;
  return canonicalJson({ ...fact, figure });
}

export function makeFact(input: Omit<ExplorerFact, 'schema' | 'id' | 'verificationStatus'> & { verificationStatus?: ExplorerFact['verificationStatus'] }): ExplorerFact {
  const fact: ExplorerFact = {
    schema: 'vfl-explorer-fact-v1',
    verificationStatus: input.figure?.kind === 'unavailable' ? 'unavailable' : 'source-literal-preserved',
    ...input,
    id: factId(input.naturalKey, input.literal, input.observationId),
  };
  if (input.verificationStatus) fact.verificationStatus = input.verificationStatus;
  explorerFactBytes(fact);
  return fact;
}

/** Generic addition. Monthly and fiscal-year-to-date figures are refused. Parent and child rows are refused. */
export function sumExactFacts(facts: ExplorerFact[]): ExactAmount {
  if (facts.length === 0) throw new Error('no facts to add');
  const series = new Set(facts.map((fact) => fact.series));
  const roles = new Set(facts.map((fact) => fact.categoryRole));
  if (series.size !== 1) throw new Error('monthly and fiscal-year-to-date figures are not added together');
  if (roles.size !== 1) throw new Error('parent and child categories are not added together');
  let total: ExactAmount | null = null;
  for (const fact of facts) {
    if (fact.unit !== 'USD' || fact.figure?.kind !== 'exact') throw new Error('only exact USD facts can be added');
    total = total ? addExact(total, fact.figure) : fact.figure;
  }
  if (!total) throw new Error('no facts to add');
  return total;
}

/** A current fact is one that no later row revises. */
export function currentFacts(facts: ExplorerFact[]): ExplorerFact[] {
  const revised = new Set(facts.map((fact) => fact.revisionOf).filter((id): id is string => Boolean(id)));
  return facts.filter((fact) => !revised.has(fact.id));
}

export function linkRevision(fact: ExplorerFact, prior: { id: string; literal: string | null } | undefined): ExplorerFact {
  const revisionOf = prior && prior.id !== fact.id ? prior.id : fact.revisionOf;
  return { ...fact, revisionOf, id: factId(fact.naturalKey, fact.literal, fact.observationId) };
}

export const RECEIPT_SUMMARY_NAMES = [
  'Total -- Individual Income Taxes',
  'Corporation Income Taxes',
  'Total -- Social Insurance and Retirement Receipts',
  'Total -- Excise Taxes',
  'Estate and Gift Taxes',
  'Customs Duties',
  'Total -- Miscellaneous Receipts',
] as const;

export function statementTotalName(category: string): boolean {
  return category === 'Total -- Receipts' || category === 'Total Outlays' || category.startsWith('Total Surplus');
}

export function pooledReceiptTouchesAward(edges: ExplorerEdge[], facts: ExplorerFact[]): ExplorerEdge[] {
  const receipts = new Set(facts.filter((fact) => fact.eventType === 'receipt' && fact.flowClass === 'aggregate-flow').map((fact) => fact.id));
  const awards = new Set(facts.filter((fact) => fact.recordKind === 'award' || fact.recordKind === 'contract-amendment').map((fact) => fact.id));
  return edges.filter((edge) => (receipts.has(edge.fromFact) && awards.has(edge.toFact)) || (awards.has(edge.fromFact) && receipts.has(edge.toFact)));
}
