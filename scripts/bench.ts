// Local volume sample. These counts are the counts that were run. They are not a national-scale capacity claim.
import { mkdirSync, writeFileSync } from 'node:fs';
import { JournalBook, journalBytes, type JournalEntry } from '../src/accounting.ts';
import { TransparencyLog } from '../src/ledger.ts';
import { exactAmount } from '../src/money.ts';
import { inclusionProof } from '../src/merkle.ts';

const counts = [1000, 5000];
const amount = exactAmount('USD', 2, '100');
const rows = counts.map((count) => measure(count));
mkdirSync('evidence/benchmarks', { recursive: true });
writeFileSync('evidence/benchmarks/in-memory.json', `${JSON.stringify({
  note: 'In-memory canonical journals and one Merkle root after the appends. PostgreSQL qualification used two committed journals plus one conflicting attempt, not this volume.',
  rows,
}, null, 2)}\n`);
console.log(rows.map((row) => `${row.count} journals ${row.elapsedMs} ms root-bytes ${row.rootBytes} inclusion-nodes ${row.inclusionNodes}`).join('\n'));

function measure(count: number): { count: number; elapsedMs: number; rootBytes: number; inclusionNodes: number } {
  const book = new JournalBook();
  const log = new TransparencyLog();
  const started = Date.now();
  for (let index = 0; index < count; index += 1) {
    const entry = sample(index);
    book.accept(`bench-${index}`, entry);
    log.append(journalBytes(entry));
  }
  const root = log.root();
  const proof = inclusionProof(log.leaves, count - 1);
  return { count, elapsedMs: Date.now() - started, rootBytes: root.length / 2, inclusionNodes: proof.length };
}

function sample(index: number): JournalEntry {
  return {
    schema: 'vfl-journal-v1',
    id: `bench-${index}`,
    ledgerId: 'bench',
    jurisdictionId: 'bench-city',
    effectiveOn: '2026-06-01',
    recordedAt: '2026-06-02',
    policyId: 'bench-policy',
    corrects: null,
    reverses: null,
    memo: 'benchmark journal',
    postings: [
      { accountId: 'cash', fundId: 'general', side: 'debit', amount },
      { accountId: 'revenue', fundId: 'general', side: 'credit', amount },
    ],
  };
}

