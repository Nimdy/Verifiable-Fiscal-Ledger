// Native double-entry journals. Historical lines are not overwritten.
// A balanced encoded budget check is not a proof of legal compliance.

import { canonicalJson } from './canonical.ts';
import { addExact, compareExact, exactAmount, negateExact, parseMinor, type ExactAmount } from './money.ts';
import { sha256Hex } from './merkle.ts';
import { utf8ToBytes } from '@noble/hashes/utils';

export type Side = 'debit' | 'credit';

export type Posting = {
  accountId: string;
  fundId: string;
  side: Side;
  amount: ExactAmount;
};

export type JournalEntry = {
  schema: 'vfl-journal-v1';
  id: string;
  ledgerId: string;
  jurisdictionId: string;
  effectiveOn: string;
  recordedAt: string;
  policyId: string;
  corrects: string | null;
  reverses: string | null;
  memo: string;
  postings: Posting[];
};

export type StoredJournal = {
  entry: JournalEntry;
  bodySha256: string;
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,80}$/;

export function assertBalanced(postings: Posting[]): void {
  if (postings.length < 2) throw new Error('a journal needs at least two postings');
  const nets = new Map<string, bigint>();
  for (const posting of postings) {
    if (!ID.test(posting.accountId) || !ID.test(posting.fundId)) throw new Error('bad account or fund id');
    if (posting.side !== 'debit' && posting.side !== 'credit') throw new Error('bad side');
    if (posting.amount.kind !== 'exact') throw new Error('journal postings must be exact amounts');
    const key = `${posting.amount.currency}:${posting.amount.scale}:${posting.fundId}`;
    const signed = parseMinor(posting.amount.minor) * (posting.side === 'debit' ? 1n : -1n);
    nets.set(key, (nets.get(key) ?? 0n) + signed);
  }
  for (const net of nets.values()) {
    if (net !== 0n) throw new Error('journal is not balanced');
  }
}

export function journalBytes(entry: JournalEntry): Uint8Array {
  assertBalanced(entry.postings);
  if (!ID.test(entry.id) || !ID.test(entry.ledgerId) || !ID.test(entry.jurisdictionId) || !ID.test(entry.policyId)) {
    throw new Error('bad journal identity');
  }
  if (!DATE.test(entry.effectiveOn) || !DATE.test(entry.recordedAt)) throw new Error('bad journal date');
  if (entry.corrects !== null && !ID.test(entry.corrects)) throw new Error('bad correction link');
  if (entry.reverses !== null && !ID.test(entry.reverses)) throw new Error('bad reversal link');
  return utf8ToBytes(canonicalJson(canonicalJournal(entry)));
}

/** Scale is a decimal string in the canonical document. JSON numbers are not used. */
export function canonicalJournal(entry: JournalEntry): unknown {
  return {
    ...entry,
    postings: entry.postings.map((posting) => ({
      ...posting,
      amount: { kind: posting.amount.kind, currency: posting.amount.currency, scale: String(posting.amount.scale), minor: posting.amount.minor },
    })),
  };
}

export class JournalBook {
  private readonly byKey = new Map<string, StoredJournal>();
  private readonly byId = new Map<string, StoredJournal>();

  accept(idempotencyKey: string, entry: JournalEntry): { status: 'created' | 'replay'; stored: StoredJournal } {
    if (!ID.test(idempotencyKey)) throw new Error('bad idempotency key');
    const body = journalBytes(entry);
    const bodySha256 = sha256Hex(body);
    const prior = this.byKey.get(idempotencyKey);
    if (prior) {
      if (prior.bodySha256 !== bodySha256) throw new Error('idempotency key reused with a different payload');
      return { status: 'replay', stored: prior };
    }
    if (this.byId.has(entry.id)) throw new Error('journal id already used');
    if (entry.reverses && !this.byId.has(entry.reverses)) throw new Error('reversal target is unknown');
    if (entry.corrects && !this.byId.has(entry.corrects)) throw new Error('correction target is unknown');
    const stored = { entry, bodySha256 };
    this.byKey.set(idempotencyKey, stored);
    this.byId.set(entry.id, stored);
    return { status: 'created', stored };
  }

  get(id: string): StoredJournal | undefined {
    return this.byId.get(id);
  }

  asOf(effectiveOn: string, recordedAt: string): StoredJournal[] {
    return [...this.byId.values()].filter((row) => row.entry.effectiveOn <= effectiveOn && row.entry.recordedAt <= recordedAt);
  }
}

export function reversalOf(original: JournalEntry, id: string, effectiveOn: string, recordedAt: string): JournalEntry {
  return {
    schema: 'vfl-journal-v1',
    id,
    ledgerId: original.ledgerId,
    jurisdictionId: original.jurisdictionId,
    effectiveOn,
    recordedAt,
    policyId: original.policyId,
    corrects: null,
    reverses: original.id,
    memo: `reversal of ${original.id}`,
    postings: original.postings.map((posting) => ({
      ...posting,
      side: posting.side === 'debit' ? 'credit' : 'debit',
    })),
  };
}

export type AccountClass = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense' | 'encumbrance';

export function netMinor(postings: Posting[], accountId: string): ExactAmount | null {
  const rows = postings.filter((row) => row.accountId === accountId);
  if (rows.length === 0) return null;
  let net = exactAmount(rows[0]!.amount.currency, rows[0]!.amount.scale, '0');
  for (const row of rows) {
    const signed = row.side === 'debit' ? row.amount : negateExact(row.amount);
    net = addExact(net, signed);
  }
  return net;
}

export function balanceOf(postings: Posting[], accountId: string, normal: 'debit' | 'credit'): ExactAmount | null {
  const net = netMinor(postings, accountId);
  if (!net) return null;
  return normal === 'debit' ? net : negateExact(net);
}

export function closingEntry(input: {
  id: string;
  ledgerId: string;
  jurisdictionId: string;
  fundId: string;
  effectiveOn: string;
  recordedAt: string;
  policyId: string;
  fundBalanceAccountId: string;
  nominal: { accountId: string; normal: 'debit' | 'credit'; balance: ExactAmount }[];
}): JournalEntry {
  const postings: Posting[] = [];
  for (const row of input.nominal) {
    const minor = parseMinor(row.balance.minor);
    if (minor === 0n) continue;
    if (minor < 0n) throw new Error('a closing balance must be a positive normal balance');
    postings.push({
      accountId: row.accountId,
      fundId: input.fundId,
      side: row.normal === 'credit' ? 'debit' : 'credit',
      amount: row.balance,
    });
    postings.push({
      accountId: input.fundBalanceAccountId,
      fundId: input.fundId,
      side: row.normal === 'credit' ? 'credit' : 'debit',
      amount: row.balance,
    });
  }
  if (postings.length < 2) throw new Error('nothing to close');
  return {
    schema: 'vfl-journal-v1',
    id: input.id,
    ledgerId: input.ledgerId,
    jurisdictionId: input.jurisdictionId,
    effectiveOn: input.effectiveOn,
    recordedAt: input.recordedAt,
    policyId: input.policyId,
    corrects: null,
    reverses: null,
    memo: `close ${input.fundId}`,
    postings,
  };
}

export function unobligatedAuthority(authorized: ExactAmount, obligated: ExactAmount): ExactAmount {
  return subtractExact(authorized, obligated);
}

export function unpaidObligation(obligated: ExactAmount, disbursed: ExactAmount): { unpaid: ExactAmount; disbursementExceedsObligation: boolean } {
  if (compareExact(disbursed, obligated) > 0) {
    return { unpaid: exactAmount(obligated.currency, obligated.scale, '0'), disbursementExceedsObligation: true };
  }
  return { unpaid: subtractExact(obligated, disbursed), disbursementExceedsObligation: false };
}

function subtractExact(left: ExactAmount, right: ExactAmount): ExactAmount {
  return addExact(left, negateExact(right));
}

/** Expense-account net debit. Encumbrance accounts are not included. */
export function recognizedExpenditure(postings: Posting[], expenseAccountId: string): ExactAmount | null {
  return netMinor(postings, expenseAccountId);
}

export function withinEncodedBudget(spent: ExactAmount, authorized: ExactAmount): boolean {
  return compareExact(spent, authorized) <= 0;
}
