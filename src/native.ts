// Native ledger submission. The approver is a different role from the proposer.
// Signature verification and authority are both required. Neither one is settlement.

import { assertAuthority, type Operation, type Policy } from './authority.ts';
import { journalBytes, type JournalBook, type JournalEntry, type StoredJournal } from './accounting.ts';
import { sha256Hex } from './merkle.ts';
import { verifySignature, type SignatureRecord } from './sign.ts';

export function submitJournal(input: {
  book: JournalBook;
  policy: Policy;
  idempotencyKey: string;
  entry: JournalEntry;
  proposal: SignatureRecord;
  acceptance: SignatureRecord;
}): { status: 'created' | 'replay'; stored: StoredJournal } {
  if (input.policy.ledgerId !== input.entry.ledgerId) throw new Error('policy ledger does not match the entry');
  const body = journalBytes(input.entry);
  const bodySha256 = sha256Hex(body);
  if (!verifySignature(input.proposal) || input.proposal.domain !== 'vfl-journal-entry-v1' || input.proposal.bodySha256 !== bodySha256) {
    throw new Error('journal proposal rejected');
  }
  if (!verifySignature(input.acceptance) || input.acceptance.domain !== 'vfl-acceptance-v1' || input.acceptance.bodySha256 !== bodySha256) {
    throw new Error('acceptance rejected');
  }
  assertAuthority(input.policy, input.proposal.signerPubHex, 'propose-journal', []);
  const approverAlso: Operation[] = input.acceptance.signerPubHex === input.proposal.signerPubHex ? ['propose-journal'] : [];
  assertAuthority(input.policy, input.acceptance.signerPubHex, 'approve-journal', approverAlso);
  return input.book.accept(input.idempotencyKey, input.entry);
}
