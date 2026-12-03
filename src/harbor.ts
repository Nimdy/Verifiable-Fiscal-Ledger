// Harbor City is a fictional institution. Every figure it produces is synthetic.
// It is not a government report and it is not mixed into observer totals.

import {
  balanceOf,
  closingEntry,
  journalBytes,
  JournalBook,
  recognizedExpenditure,
  reversalOf,
  unpaidObligation,
  unobligatedAuthority,
  withinEncodedBudget,
  type JournalEntry,
  type Posting,
} from './accounting.ts';
import { assertAuthority, type Policy } from './authority.ts';
import { fiscalRecord, simulatedSettlement, type FiscalRecord, type SimulatedSettlement } from './domain.ts';
import { findDuplicateDisbursements, recognizedDisbursement, type FlowEdge } from './graph.ts';
import { TransparencyLog } from './ledger.ts';
import { exactAmount, type ExactAmount } from './money.ts';
import { submitJournal } from './native.ts';
import { compareFigures, duplicatePaymentLead, type Anomaly, type Comparison } from './reconcile.ts';
import { freshKey, signBody, signCommitment } from './sign.ts';
import { signWitness, type Checkpoint, type WitnessStatement } from './witness.ts';

const LEDGER = 'harbor-synthetic';
const JURISDICTION = 'harbor-city';
const POLICY_ID = 'harbor-policy-2026';

const usd = (minor: string): ExactAmount => exactAmount('USD', 2, minor);

function entry(input: Omit<JournalEntry, 'schema' | 'ledgerId' | 'jurisdictionId' | 'policyId' | 'corrects' | 'reverses'> & { corrects?: string | null; reverses?: string | null }): JournalEntry {
  return {
    schema: 'vfl-journal-v1',
    ledgerId: LEDGER,
    jurisdictionId: JURISDICTION,
    policyId: POLICY_ID,
    corrects: input.corrects ?? null,
    reverses: input.reverses ?? null,
    id: input.id,
    effectiveOn: input.effectiveOn,
    recordedAt: input.recordedAt,
    memo: input.memo,
    postings: input.postings,
  };
}

function line(accountId: string, fundId: string, side: 'debit' | 'credit', minor: string): Posting {
  return { accountId, fundId, side, amount: usd(minor) };
}

function edge(input: Omit<FlowEdge, 'amount'> & { minor: string | null }): FlowEdge {
  return {
    id: input.id,
    from: input.from,
    to: input.to,
    kind: input.kind,
    amount: input.minor === null ? null : usd(input.minor),
    classification: input.classification,
    ruleId: input.ruleId,
    sourceIds: input.sourceIds,
    payeeId: input.payeeId,
    occurredOn: input.occurredOn,
    duplicateOf: input.duplicateOf,
  };
}

export type HarborPublic = {
  label: 'synthetic';
  disclaimer: 'Harbor City is fictional. No bank, tax authority, or vendor was contacted.';
  ledgerId: typeof LEDGER;
  jurisdictionId: typeof JURISDICTION;
  policy: Policy;
  book: JournalBook;
  log: TransparencyLog;
  early: { checkpoint: Checkpoint; witness: WitnessStatement };
  final: { checkpoint: Checkpoint; witness: WitnessStatement };
  edges: FlowEdge[];
  comparisons: Comparison[];
  anomalies: Anomaly[];
  records: FiscalRecord[];
  settlements: SimulatedSettlement[];
  serviceExpenditure: ExactAmount;
  unobligated: ExactAmount;
  unpaid: ExactAmount;
  withinBudget: boolean;
  recognizedDisbursements: ExactAmount;
  consolidatedFundBalance: ExactAmount;
};

export function buildHarbor(): HarborPublic {
  const proposer = freshKey();
  const approver = freshKey();
  const signer = freshKey();
  const witnessKey = freshKey();
  const policy: Policy = {
    schema: 'vfl-policy-v1',
    id: POLICY_ID,
    ledgerId: LEDGER,
    signers: [
      { publicKey: proposer.publicKey, operations: ['propose-journal'] },
      { publicKey: approver.publicKey, operations: ['approve-journal'] },
      { publicKey: signer.publicKey, operations: ['sign-checkpoint'] },
      { publicKey: witnessKey.publicKey, operations: ['witness-checkpoint'] },
    ],
    separation: [['propose-journal', 'approve-journal']],
  };
  const book = new JournalBook();
  const log = new TransparencyLog();
  const post = (idempotencyKey: string, row: JournalEntry): void => {
    const bytes = journalBytes(row);
    const proposal = signBody('vfl-journal-entry-v1', LEDGER, 'vfl-journal-v1', bytes, proposer.secretKey);
    const acceptance = signCommitment('vfl-acceptance-v1', LEDGER, 'vfl-acceptance-v1', proposal.bodySha256, approver.secretKey);
    const stored = submitJournal({ book, policy, idempotencyKey, entry: row, proposal, acceptance });
    log.append(bytes);
    if (stored.stored.bodySha256 !== proposal.bodySha256) throw new Error('acceptance hash diverged');
  };

  const revenue = entry({
    id: 'harbor-revenue-tax',
    effectiveOn: '2026-01-15',
    recordedAt: '2026-01-16',
    memo: 'synthetic property tax collection',
    postings: [line('cash-general', 'general', 'debit', '10000000'), line('revenue-tax', 'general', 'credit', '10000000')],
  });
  const encumbrance = entry({
    id: 'harbor-encumbrance-services',
    effectiveOn: '2026-02-01',
    recordedAt: '2026-02-02',
    memo: 'synthetic encumbrance for the services contract',
    postings: [line('encumbrance', 'general', 'debit', '2000000'), line('reserve-encumbrance', 'general', 'credit', '2000000')],
  });
  const payment = entry({
    id: 'harbor-pay-partial',
    effectiveOn: '2026-03-15',
    recordedAt: '2026-03-16',
    memo: 'synthetic partial payment and encumbrance relief',
    postings: [
      line('expense-services', 'general', 'debit', '500000'),
      line('cash-general', 'general', 'credit', '500000'),
      line('reserve-encumbrance', 'general', 'debit', '500000'),
      line('encumbrance', 'general', 'credit', '500000'),
    ],
  });
  const refund = entry({
    id: 'harbor-refund-services',
    effectiveOn: '2026-04-02',
    recordedAt: '2026-04-03',
    memo: 'synthetic refund',
    postings: [line('cash-general', 'general', 'debit', '50000'), line('expense-services', 'general', 'credit', '50000')],
  });
  const erroneous = entry({
    id: 'harbor-pay-error',
    effectiveOn: '2026-04-10',
    recordedAt: '2026-04-11',
    memo: 'synthetic erroneous payment',
    postings: [line('expense-services', 'general', 'debit', '10000'), line('cash-general', 'general', 'credit', '10000')],
  });
  const reversal = reversalOf(erroneous, 'harbor-pay-error-reversal', '2026-04-12', '2026-04-13');
  const transferOut = entry({
    id: 'harbor-transfer-out',
    effectiveOn: '2026-05-01',
    recordedAt: '2026-05-02',
    memo: 'synthetic transfer to the water fund',
    postings: [line('expense-transfer-out', 'general', 'debit', '100000'), line('cash-general', 'general', 'credit', '100000')],
  });
  const transferIn = entry({
    id: 'harbor-transfer-in',
    effectiveOn: '2026-05-01',
    recordedAt: '2026-05-02',
    memo: 'synthetic transfer from the general fund',
    postings: [line('cash-water', 'water', 'debit', '100000'), line('revenue-transfer-in', 'water', 'credit', '100000')],
  });

  for (const [key, row] of [
    ['harbor-key-revenue', revenue],
    ['harbor-key-encumbrance', encumbrance],
    ['harbor-key-payment', payment],
    ['harbor-key-refund', refund],
    ['harbor-key-error', erroneous],
    ['harbor-key-reversal', reversal],
  ] as const) {
    post(key, row);
  }

  const earlyCheckpoint = log.checkpoint(LEDGER, 1, signer.secretKey);
  assertAuthority(policy, signer.publicKey, 'sign-checkpoint', []);
  const earlyWitness = signWitness(earlyCheckpoint, witnessKey.secretKey);
  assertAuthority(policy, witnessKey.publicKey, 'witness-checkpoint', []);
  post('harbor-key-transfer-out', transferOut);
  post('harbor-key-transfer-in', transferIn);

  const preClose = book.asOf('2026-09-30', '2026-09-30').flatMap((row) => row.entry.postings);
  const closeGeneral = closingEntry({
    id: 'harbor-close-general',
    ledgerId: LEDGER,
    jurisdictionId: JURISDICTION,
    fundId: 'general',
    effectiveOn: '2026-09-30',
    recordedAt: '2026-10-05',
    policyId: POLICY_ID,
    fundBalanceAccountId: 'fund-balance-general',
    nominal: [
      { accountId: 'revenue-tax', normal: 'credit', balance: requiredBalance(preClose, 'revenue-tax', 'credit') },
      { accountId: 'expense-services', normal: 'debit', balance: requiredBalance(preClose, 'expense-services', 'debit') },
      { accountId: 'expense-transfer-out', normal: 'debit', balance: requiredBalance(preClose, 'expense-transfer-out', 'debit') },
    ],
  });
  const closeWater = closingEntry({
    id: 'harbor-close-water',
    ledgerId: LEDGER,
    jurisdictionId: JURISDICTION,
    fundId: 'water',
    effectiveOn: '2026-09-30',
    recordedAt: '2026-10-05',
    policyId: POLICY_ID,
    fundBalanceAccountId: 'fund-balance-water',
    nominal: [{ accountId: 'revenue-transfer-in', normal: 'credit', balance: requiredBalance(preClose, 'revenue-transfer-in', 'credit') }],
  });
  post('harbor-key-close-general', closeGeneral);
  post('harbor-key-close-water', closeWater);
  const finalCheckpoint = log.checkpoint(LEDGER, 2, signer.secretKey);
  const finalWitness = signWitness(finalCheckpoint, witnessKey.secretKey);

  const edges = [
    edge({ id: 'e-revenue', from: 'taxpayers-recorded', to: 'general', kind: 'revenue', minor: '10000000', classification: 'explicitly-reported', ruleId: 'harbor-script', sourceIds: ['harbor-revenue-tax'], payeeId: null, occurredOn: '2026-01-15', duplicateOf: null }),
    edge({ id: 'e-appropriation', from: 'budget-2026', to: 'services', kind: 'appropriation', minor: '8000000', classification: 'explicitly-reported', ruleId: 'harbor-script', sourceIds: ['harbor-appropriation'], payeeId: null, occurredOn: '2025-10-01', duplicateOf: null }),
    edge({ id: 'e-obligation', from: 'services', to: 'contract-services', kind: 'obligation', minor: '2000000', classification: 'explicitly-reported', ruleId: 'harbor-script', sourceIds: ['harbor-obligation'], payeeId: 'vendor-acme', occurredOn: '2026-02-01', duplicateOf: null }),
    edge({ id: 'e-pay', from: 'general', to: 'vendor-acme', kind: 'disbursement', minor: '500000', classification: 'explicitly-reported', ruleId: 'harbor-script', sourceIds: ['harbor-pay-partial'], payeeId: 'vendor-acme', occurredOn: '2026-03-15', duplicateOf: null }),
    edge({ id: 'e-pay-duplicate', from: 'general', to: 'vendor-acme', kind: 'disbursement', minor: '500000', classification: 'explicitly-reported', ruleId: 'duplicate-detector', sourceIds: ['harbor-pay-duplicate-report'], payeeId: 'vendor-acme', occurredOn: '2026-03-15', duplicateOf: 'e-pay' }),
    edge({ id: 'e-refund', from: 'vendor-acme', to: 'general', kind: 'refund', minor: '50000', classification: 'explicitly-reported', ruleId: 'harbor-script', sourceIds: ['harbor-refund-services'], payeeId: 'vendor-acme', occurredOn: '2026-04-02', duplicateOf: null }),
    edge({ id: 'e-error', from: 'general', to: 'vendor-acme', kind: 'disbursement', minor: '10000', classification: 'explicitly-reported', ruleId: 'harbor-script', sourceIds: ['harbor-pay-error'], payeeId: 'vendor-acme', occurredOn: '2026-04-10', duplicateOf: null }),
    edge({ id: 'e-reversal', from: 'vendor-acme', to: 'general', kind: 'reversal', minor: '10000', classification: 'explicitly-reported', ruleId: 'harbor-script', sourceIds: ['harbor-pay-error-reversal'], payeeId: 'vendor-acme', occurredOn: '2026-04-12', duplicateOf: null }),
    edge({ id: 'e-transfer', from: 'general', to: 'water', kind: 'transfer', minor: '100000', classification: 'explicitly-reported', ruleId: 'harbor-script', sourceIds: ['harbor-transfer-out', 'harbor-transfer-in'], payeeId: null, occurredOn: '2026-05-01', duplicateOf: null }),
    edge({ id: 'e-suggested', from: 'vendor-acme', to: 'vendor-acme-llc', kind: 'disbursement', minor: '500000', classification: 'probabilistically-suggested', ruleId: 'name-similarity', sourceIds: ['harbor-name-guess'], payeeId: 'vendor-acme-llc', occurredOn: '2026-03-15', duplicateOf: null }),
    edge({ id: 'e-conflict', from: 'general', to: 'vendor-acme', kind: 'disbursement', minor: '999900', classification: 'contradictory', ruleId: 'conflicting-report', sourceIds: ['harbor-conflict-report'], payeeId: 'vendor-acme', occurredOn: '2026-03-15', duplicateOf: null }),
  ];

  const spent = requiredBalance(preClose, 'expense-services', 'debit');
  const authorized = usd('8000000');
  const obligated = usd('2000000');
  const disbursed = usd('450000');
  const unpaid = unpaidObligation(obligated, disbursed);
  const comparisons: Comparison[] = [
    compareFigures({
      period: 'FY2026',
      left: { label: 'journal service expenditure', basis: 'cash', amount: spent, sourceId: 'harbor-journals' },
      right: { label: 'second synthetic cash report', basis: 'cash', amount: usd('440000'), sourceId: 'harbor-cash-report-2' },
    }),
    compareFigures({
      period: 'FY2026',
      left: { label: 'accrual working paper', basis: 'accrual', amount: usd('460000'), sourceId: 'harbor-accrual-paper' },
      right: { label: 'journal service expenditure', basis: 'cash', amount: spent, sourceId: 'harbor-journals' },
    }),
    compareFigures({
      period: 'FY2026',
      left: { label: 'journal service expenditure', basis: 'cash', amount: spent, sourceId: 'harbor-journals' },
      right: { label: 'cash tie-out', basis: 'cash', amount: spent, sourceId: 'harbor-cash-tie-out' },
    }),
  ];
  const duplicates = findDuplicateDisbursements(edges);
  const anomalies: Anomaly[] = [
    duplicatePaymentLead(duplicates[0]?.ids ?? []),
    {
      kind: 'reporting-gap',
      recordIds: ['FY2026-october'],
      explanation: 'Harbor has no source file for October 2025. The gap is a missing report, not a measured loss.',
      determination: 'investigation-lead',
    },
  ];
  const postClose = book.asOf('2026-09-30', '2026-10-05').flatMap((row) => row.entry.postings);
  const generalBalance = requiredBalance(postClose, 'fund-balance-general', 'credit');
  const waterBalance = requiredBalance(postClose, 'fund-balance-water', 'credit');
  const records: FiscalRecord[] = [
    fiscalRecord({ schema: 'vfl-financial-record-v1', kind: 'jurisdiction', mode: 'native', id: JURISDICTION, ledgerId: LEDGER, jurisdictionId: JURISDICTION, period: 'FY2026', label: 'Harbor City (synthetic)', figure: null, sourceIds: ['harbor-charter'], authority: 'native-policy' }),
    fiscalRecord({ schema: 'vfl-financial-record-v1', kind: 'fund', mode: 'native', id: 'general', ledgerId: LEDGER, jurisdictionId: JURISDICTION, period: 'FY2026', label: 'General fund', figure: null, sourceIds: ['harbor-charter'], authority: 'native-policy' }),
    fiscalRecord({ schema: 'vfl-financial-record-v1', kind: 'fund', mode: 'native', id: 'water', ledgerId: LEDGER, jurisdictionId: JURISDICTION, period: 'FY2026', label: 'Water fund', figure: null, sourceIds: ['harbor-charter'], authority: 'native-policy' }),
    fiscalRecord({ schema: 'vfl-financial-record-v1', kind: 'budget', mode: 'native', id: 'harbor-budget', ledgerId: LEDGER, jurisdictionId: JURISDICTION, period: 'FY2026', label: 'Adopted services budget', figure: authorized, sourceIds: ['harbor-budget'], authority: 'native-policy' }),
    fiscalRecord({ schema: 'vfl-financial-record-v1', kind: 'appropriation', mode: 'native', id: 'harbor-appropriation', ledgerId: LEDGER, jurisdictionId: JURISDICTION, period: 'FY2026', label: 'Services appropriation', figure: authorized, sourceIds: ['harbor-appropriation'], authority: 'native-policy' }),
    fiscalRecord({ schema: 'vfl-financial-record-v1', kind: 'contract', mode: 'native', id: 'contract-services', ledgerId: LEDGER, jurisdictionId: JURISDICTION, period: 'FY2026', label: 'Services contract maximum after amendment', figure: usd('5500000'), sourceIds: ['harbor-contract', 'harbor-amendment'], authority: 'native-policy' }),
    fiscalRecord({ schema: 'vfl-financial-record-v1', kind: 'contract-amendment', mode: 'native', id: 'harbor-amendment', ledgerId: LEDGER, jurisdictionId: JURISDICTION, period: 'FY2026', label: 'Amendment increases the maximum by 5000.00', figure: usd('500000'), sourceIds: ['harbor-amendment'], authority: 'native-policy' }),
    fiscalRecord({ schema: 'vfl-financial-record-v1', kind: 'obligation', mode: 'native', id: 'harbor-obligation', ledgerId: LEDGER, jurisdictionId: JURISDICTION, period: 'FY2026', label: 'Current obligation', figure: obligated, sourceIds: ['harbor-obligation'], authority: 'native-policy' }),
    fiscalRecord({ schema: 'vfl-financial-record-v1', kind: 'vendor', mode: 'native', id: 'vendor-acme', ledgerId: LEDGER, jurisdictionId: JURISDICTION, period: null, label: 'Acme Civic Supply (synthetic)', figure: null, sourceIds: ['harbor-vendor'], authority: 'native-policy' }),
    fiscalRecord({ schema: 'vfl-financial-record-v1', kind: 'invoice', mode: 'native', id: 'harbor-invoice-1', ledgerId: LEDGER, jurisdictionId: JURISDICTION, period: 'FY2026', label: 'Invoice for the partial services delivery', figure: usd('800000'), sourceIds: ['harbor-invoice-1'], authority: 'native-policy' }),
  ];

  return {
    label: 'synthetic',
    disclaimer: 'Harbor City is fictional. No bank, tax authority, or vendor was contacted.',
    ledgerId: LEDGER,
    jurisdictionId: JURISDICTION,
    policy,
    book,
    log,
    early: { checkpoint: earlyCheckpoint, witness: earlyWitness },
    final: { checkpoint: finalCheckpoint, witness: finalWitness },
    edges,
    comparisons,
    anomalies,
    records,
    settlements: [simulatedSettlement('harbor-pay-partial')],
    serviceExpenditure: spent,
    unobligated: unobligatedAuthority(usd('5500000'), obligated),
    unpaid: unpaid.unpaid,
    withinBudget: withinEncodedBudget(spent, authorized),
    recognizedDisbursements: recognizedDisbursement(edges, 'USD', 2),
    consolidatedFundBalance: addBalances(generalBalance, waterBalance),
  };
}

function requiredBalance(postings: Posting[], accountId: string, normal: 'debit' | 'credit'): ExactAmount {
  const balance = balanceOf(postings, accountId, normal);
  if (!balance) throw new Error(`missing balance for ${accountId}`);
  return balance;
}

function addBalances(left: ExactAmount, right: ExactAmount): ExactAmount {
  return exactAmount(left.currency, left.scale, (BigInt(left.minor) + BigInt(right.minor)).toString());
}

export function harborExpenditure(rows: Posting[]): ExactAmount | null {
  return recognizedExpenditure(rows, 'expense-services');
}
