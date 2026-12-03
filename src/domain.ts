// Versioned fiscal records. An observer fact is not a journal entry.
// Aggregate public figures are not rewritten into balanced postings.

import { canonicalJson } from './canonical.ts';
import type { Figure } from './money.ts';

export const RECORD_KINDS = [
  'jurisdiction',
  'government-entity',
  'agency',
  'fiscal-period',
  'fund',
  'account',
  'revenue-category',
  'revenue-event',
  'budget',
  'appropriation',
  'appropriation-amendment',
  'allocation',
  'transfer',
  'procurement',
  'bid',
  'award',
  'contract',
  'contract-amendment',
  'obligation',
  'deobligation',
  'invoice',
  'payment-authorization',
  'disbursement',
  'refund',
  'reversal',
  'vendor',
  'payroll-record',
  'grant',
  'subaward',
  'asset',
  'reconciliation',
  'audit-finding',
  'normalized-fact',
  'verification-evidence',
] as const;

export type RecordKind = (typeof RECORD_KINDS)[number];
export type RecordMode = 'observer' | 'native';

export type FiscalRecord = {
  schema: 'vfl-financial-record-v1';
  kind: RecordKind;
  mode: RecordMode;
  id: string;
  ledgerId: string;
  jurisdictionId: string;
  period: string | null;
  label: string;
  figure: Figure | null;
  sourceIds: string[];
  authority: 'publisher-reported' | 'native-policy' | 'platform-derived';
};

const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,80}$/;

export function fiscalRecord(input: FiscalRecord): FiscalRecord {
  if (input.schema !== 'vfl-financial-record-v1') throw new Error('bad financial record schema');
  if (!RECORD_KINDS.includes(input.kind)) throw new Error('unknown financial record kind');
  if (input.mode !== 'observer' && input.mode !== 'native') throw new Error('unknown record mode');
  if (!ID.test(input.id) || !ID.test(input.ledgerId) || !ID.test(input.jurisdictionId)) throw new Error('bad financial record identity');
  if (input.sourceIds.length === 0) throw new Error('a financial record needs a source');
  if (input.figure) assertFigure(input.figure);
  if (input.mode === 'observer' && input.authority === 'native-policy') {
    throw new Error('an observer record cannot claim native accounting authority');
  }
  return input;
}

export function observerIsNotAJournal(record: FiscalRecord): void {
  fiscalRecord(record);
  if (record.mode === 'observer') throw new Error('an observer record is not a native journal');
}

export function recordBytes(record: FiscalRecord): string {
  fiscalRecord(record);
  const figure = record.figure?.kind === 'exact'
    ? { kind: record.figure.kind, currency: record.figure.currency, scale: String(record.figure.scale), minor: record.figure.minor }
    : record.figure;
  return canonicalJson({ ...record, figure });
}

function assertFigure(figure: Figure): void {
  if (figure.kind === 'exact' || figure.kind === 'reported' || figure.kind === 'estimated') return;
  if (figure.kind === 'missing' || figure.kind === 'redacted' || figure.kind === 'unavailable' || figure.kind === 'not-applicable') return;
  throw new Error('unknown figure kind');
}

export type SimulatedSettlement = {
  schema: 'vfl-simulated-settlement-v1';
  simulated: true;
  journalId: string;
  note: 'no funds were transmitted';
};

export function simulatedSettlement(journalId: string): SimulatedSettlement {
  if (!ID.test(journalId)) throw new Error('bad journal id');
  return { schema: 'vfl-simulated-settlement-v1', simulated: true, journalId, note: 'no funds were transmitted' };
}
