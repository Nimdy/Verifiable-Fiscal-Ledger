// Documented financial relationships. A suggested match is not a verified fact.
// An obligation and a later disbursement are different events and are not added together.

import { exactAmount, parseMinor, type ExactAmount } from './money.ts';

export type EdgeClass =
  | 'explicitly-reported'
  | 'deterministically-matched'
  | 'probabilistically-suggested'
  | 'manually-reviewed'
  | 'contradictory'
  | 'unresolved';

export type FlowKind =
  | 'revenue'
  | 'appropriation'
  | 'obligation'
  | 'disbursement'
  | 'refund'
  | 'reversal'
  | 'transfer';

export type FlowEdge = {
  id: string;
  from: string;
  to: string;
  kind: FlowKind;
  amount: ExactAmount | null;
  classification: EdgeClass;
  ruleId: string;
  sourceIds: string[];
  payeeId: string | null;
  occurredOn: string | null;
  duplicateOf: string | null;
};

const VERIFIED: ReadonlySet<EdgeClass> = new Set(['explicitly-reported', 'deterministically-matched', 'manually-reviewed']);

export function assertEdge(edge: FlowEdge): void {
  if (edge.classification === 'probabilistically-suggested' && edge.ruleId === 'verified') {
    throw new Error('a suggested match cannot be labeled verified');
  }
  if (edge.sourceIds.length === 0) throw new Error('an edge needs a source');
  if (edge.ruleId.trim() === '') throw new Error('an edge needs a matching rule');
}

export function isVerifiedRelationship(edge: FlowEdge): boolean {
  assertEdge(edge);
  return VERIFIED.has(edge.classification);
}

export function recognizedDisbursement(edges: FlowEdge[], currency: string, scale: number): ExactAmount {
  let net = 0n;
  for (const edge of edges) {
    assertEdge(edge);
    if (edge.duplicateOf) continue;
    if (!edge.amount || edge.amount.currency !== currency || edge.amount.scale !== scale) continue;
    if (!isVerifiedRelationship(edge)) continue;
    if (edge.kind === 'disbursement') net += parseMinor(edge.amount.minor);
    if (edge.kind === 'refund' || edge.kind === 'reversal') net -= parseMinor(edge.amount.minor);
  }
  return exactAmount(currency, scale, net.toString());
}

export function findDuplicateDisbursements(edges: FlowEdge[]): { ids: string[]; payeeId: string; occurredOn: string; minor: string }[] {
  const groups = new Map<string, FlowEdge[]>();
  for (const edge of edges) {
    assertEdge(edge);
    if (edge.kind !== 'disbursement' || !edge.payeeId || !edge.occurredOn || !edge.amount) continue;
    const key = `${edge.payeeId}|${edge.occurredOn}|${edge.amount.currency}|${edge.amount.scale}|${edge.amount.minor}`;
    const list = groups.get(key) ?? [];
    list.push(edge);
    groups.set(key, list);
  }
  const found = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const first = list[0]!;
    found.push({
      ids: list.map((edge) => edge.id),
      payeeId: first.payeeId!,
      occurredOn: first.occurredOn!,
      minor: first.amount!.minor,
    });
  }
  return found;
}
