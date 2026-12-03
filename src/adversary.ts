// Isolated demonstrations. They use ephemeral keys and do not post to a stored ledger.
// A rejection reason names the check that failed.

import { utf8ToBytes } from '@noble/hashes/utils';
import { journalBytes, JournalBook, type JournalEntry } from './accounting.ts';
import type { Policy } from './authority.ts';
import { TransparencyLog } from './ledger.ts';
import { exactAmount } from './money.ts';
import { submitJournal } from './native.ts';
import { freshKey, signBody, signCommitment } from './sign.ts';
import { payloadOmitted, signWitness, verifyHistory } from './witness.ts';
import { sha256Hex } from './merkle.ts';

export type Demonstration = { rejected: boolean; reason: string };

const ledgerId = 'adversary-lab';

function sampleEntry(id: string): JournalEntry {
  const amount = exactAmount('USD', 2, '100');
  return {
    schema: 'vfl-journal-v1',
    id,
    ledgerId,
    jurisdictionId: 'lab',
    effectiveOn: '2026-01-01',
    recordedAt: '2026-01-02',
    policyId: 'lab-policy',
    corrects: null,
    reverses: null,
    memo: 'synthetic adversary fixture',
    postings: [
      { accountId: 'cash', fundId: 'general', side: 'debit', amount },
      { accountId: 'revenue', fundId: 'general', side: 'credit', amount },
    ],
  };
}

export function demonstrate(kind: string): Demonstration {
  const proposer = freshKey();
  const approver = freshKey();
  const signer = freshKey();
  const witness = freshKey();
  const policy: Policy = {
    schema: 'vfl-policy-v1',
    id: 'lab-policy',
    ledgerId,
    signers: [
      { publicKey: proposer.publicKey, operations: ['propose-journal'] },
      { publicKey: approver.publicKey, operations: ['approve-journal'] },
      { publicKey: signer.publicKey, operations: ['sign-checkpoint'] },
      { publicKey: witness.publicKey, operations: ['witness-checkpoint'] },
    ],
    separation: [['propose-journal', 'approve-journal']],
  };
  const entry = sampleEntry('lab-1');
  try {
    if (kind === 'unbalanced') {
      const broken = sampleEntry('lab-bad');
      broken.postings[1] = { ...broken.postings[1]!, amount: exactAmount('USD', 2, '99') };
      const bytes = utf8ToBytes('unbalanced');
      void bytes;
      new JournalBook().accept('lab-bad', broken);
      return { rejected: false, reason: 'unbalanced journal was accepted' };
    }
    if (kind === 'replay') {
      const book = new JournalBook();
      accept(book, policy, proposer.secretKey, approver.secretKey, 'same-key', entry);
      const other = sampleEntry('lab-2');
      accept(book, policy, proposer.secretKey, approver.secretKey, 'same-key', other);
      return { rejected: false, reason: 'conflicting replay was accepted' };
    }
    if (kind === 'unauthorized') {
      const stranger = freshKey();
      const book = new JournalBook();
      accept(book, policy, stranger.secretKey, approver.secretKey, 'stranger', entry);
      return { rejected: false, reason: 'unauthorized proposer was accepted' };
    }
    if (kind === 'same-person-approval') {
      const book = new JournalBook();
      const both: Policy = {
        ...policy,
        signers: [
          { publicKey: proposer.publicKey, operations: ['propose-journal', 'approve-journal'] },
          ...policy.signers.slice(1),
        ],
      };
      accept(book, both, proposer.secretKey, proposer.secretKey, 'same', entry);
      return { rejected: false, reason: 'one key proposed and approved' };
    }
    if (kind === 'bad-signature' || kind === 'omitted' || kind === 'truncation' || kind === 'conflict') {
      const book = new JournalBook();
      const stored = accept(book, policy, proposer.secretKey, approver.secretKey, 'leaf', entry);
      const log = new TransparencyLog();
      log.append(stored.bytes);
      const second = sampleEntry('lab-3');
      const secondStored = accept(book, policy, proposer.secretKey, approver.secretKey, 'leaf-2', second);
      log.append(secondStored.bytes);
      const checkpoint = log.checkpoint(ledgerId, 1, signer.secretKey);
      const statement = signWitness(checkpoint, witness.secretKey);
      if (kind === 'bad-signature') {
        const flipped = { ...checkpoint.signature, sigHex: flip(checkpoint.signature.sigHex) };
        const history = verifyHistory(log.leaves, { ...checkpoint, signature: flipped }, statement);
        return { rejected: !history.ok, reason: history.reason };
      }
      if (kind === 'omitted') {
        const omitted = payloadOmitted(sha256Hex(stored.bytes), [secondStored.bytes]);
        return { rejected: omitted, reason: omitted ? 'accepted payload is absent from the held leaves' : 'payload was found' };
      }
      if (kind === 'truncation') {
        const history = verifyHistory([log.leaves[0]!], checkpoint, statement);
        return { rejected: !history.ok, reason: history.reason };
      }
      const otherLog = new TransparencyLog();
      otherLog.append(secondStored.bytes);
      otherLog.append(stored.bytes);
      const otherCheckpoint = otherLog.checkpoint(ledgerId, 1, signer.secretKey);
      const conflict = checkpoint.root !== otherCheckpoint.root && checkpoint.size === otherCheckpoint.size;
      return { rejected: conflict, reason: conflict ? 'same size produced a different root' : 'roots unexpectedly matched' };
    }
    return { rejected: true, reason: 'unknown demonstration' };
  } catch (error) {
    return { rejected: true, reason: error instanceof Error ? error.message : 'rejected' };
  }
}

function accept(book: JournalBook, policy: Policy, proposer: Uint8Array, approver: Uint8Array, key: string, entry: JournalEntry): { bytes: Uint8Array } {
  const bytes = journalBytes(entry);
  const proposal = signBody('vfl-journal-entry-v1', ledgerId, 'vfl-journal-v1', bytes, proposer);
  const acceptance = signCommitment('vfl-acceptance-v1', ledgerId, 'vfl-acceptance-v1', proposal.bodySha256, approver);
  submitJournal({ book, policy, idempotencyKey: key, entry, proposal, acceptance });
  return { bytes };
}

function flip(hex: string): string {
  const last = hex.slice(-1);
  return `${hex.slice(0, -1)}${last === '0' ? '1' : '0'}`;
}
