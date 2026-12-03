// Bounded USAspending records. Award amounts and federal_action_obligation are
// obligations or deobligations. total_outlay is an outlay figure. None of these
// is a vendor payment. Missing outlay fields stay unavailable.

import { extractJsonNumberLiteral, extractQuoted, sliceJsonArray } from './ingest.ts';
import { edgeId, makeFact, moneyFromLiteral, type ExplorerEdge, type ExplorerFact } from './semantics.ts';

export type SpendParse = { facts: ExplorerFact[]; edges: ExplorerEdge[]; coverage: string[] };

export function spendingByAwardFacts(raw: string, observationId: string): SpendParse {
  const rows = jsonObjects(sliceJsonArray(raw, 'results'));
  const facts: ExplorerFact[] = [];
  const edges: ExplorerEdge[] = [];
  for (const row of rows) {
    const awardId = one(extractQuoted(row, 'Award ID'));
    const recipient = one(extractQuoted(row, 'Recipient Name'));
    const agency = one(extractQuoted(row, 'Awarding Agency'));
    const internalId = one(extractQuoted(row, 'generated_internal_id'));
    const amount = one(extractJsonNumberLiteral(row, 'Award Amount'));
    if (!awardId || !internalId || !amount) continue;
    const money = moneyFromLiteral(amount);
    const award = makeFact({
      naturalKey: `usa|award|${internalId}|obligation`,
      observationId,
      jurisdictionId: 'us-federal',
      entityId: agencySlug(agency),
      period: '2025-09-30',
      fiscalYear: '2025',
      basis: 'source-reported-obligation',
      unit: money.unit,
      category: awardId,
      categoryRole: 'leaf',
      series: 'award:obligation',
      eventType: 'obligation',
      recordKind: 'award',
      literal: money.literal,
      figure: money.figure,
      unitNote: 'USAspending Award Amount from spending_by_award. This is an obligation, not a payment. It is not linked to federal tax receipts.',
      sourceLocation: `spending_by_award:${internalId}`,
      parentId: null,
      accountCode: null,
      sequenceLevel: null,
      lineCode: awardId,
      revisionOf: null,
      flowClass: 'explicit',
    });
    facts.push(award);
    if (recipient) {
      const vendor = entityFact(observationId, `vendor|${recipient}`, recipient, 'vendor', 'Recipient named on the award search result.');
      facts.push(vendor);
      edges.push(explicitEdge(vendor.id, award.id, 'recipient', observationId, 'The search result names this recipient on this award. This is not a payment.'));
    }
    if (agency) {
      const agencyFact = entityFact(observationId, `agency|${agency}`, agency, 'agency', 'Awarding agency named on the award search result.');
      facts.push(agencyFact);
      edges.push(explicitEdge(agencyFact.id, award.id, 'awarding-agency', observationId, 'The search result names this awarding agency. Federal receipt totals are not an edge to this award.'));
    }
  }
  return { facts, edges, coverage: ['The qualification search is a bounded page. hasNext means further awards exist and were not fetched.'] };
}

export function awardDetailFacts(raw: string, awardKey: string, observationId: string): SpendParse {
  const facts: ExplorerFact[] = [];
  const edges: ExplorerEdge[] = [];
  const coverage: string[] = [];
  const internalId = one(extractQuoted(raw, 'generated_unique_award_id')) ?? awardKey;
  const fields: [string, string, string, string][] = [
    ['total_obligation', 'award:obligation', 'obligation', 'Published total_obligation. Not a payment and not an outlay.'],
    ['total_outlay', 'award:outlay', 'outlay', 'Published total_outlay. An agency outlay figure, not a vendor payment, and not added to the obligation.'],
    ['total_account_obligation', 'award:account-obligation', 'obligation', 'Published total_account_obligation. It can differ from total_obligation. The difference is not labeled fraud.'],
    ['total_account_outlay', 'award:account-outlay', 'outlay', 'Published total_account_outlay. Not added to total_outlay.'],
    ['base_and_all_options', 'award:potential-value', 'potential-value', 'Base and all options is a potential value, not an obligation and not a payment.'],
  ];
  let primary: ExplorerFact | null = null;
  for (const [field, series, eventType, note] of fields) {
    const literal = numberOrNull(raw, field);
    if (literal === undefined) {
      coverage.push(`${field} was absent on ${internalId}`);
      continue;
    }
    if (literal === null) {
      coverage.push(`${field} was null on ${internalId} and was not stored as zero`);
      continue;
    }
    const money = moneyFromLiteral(literal);
    const fact = makeFact({
      naturalKey: `usa|detail|${internalId}|${field}`,
      observationId,
      jurisdictionId: 'us-federal',
      entityId: 'us-treasury',
      period: '2025-09-30',
      fiscalYear: '2025',
      basis: 'source-reported-obligation',
      unit: money.unit,
      category: internalId,
      categoryRole: 'leaf',
      series,
      eventType,
      recordKind: field === 'total_obligation' ? 'award' : 'normalized-fact',
      literal: money.literal,
      figure: money.figure,
      unitNote: note,
      sourceLocation: `award:${internalId}#${field}`,
      parentId: null,
      accountCode: null,
      sequenceLevel: null,
      lineCode: one(extractQuoted(raw, 'piid')),
      revisionOf: null,
      flowClass: 'explicit',
    });
    facts.push(fact);
    if (field === 'total_obligation') primary = fact;
  }
  const recipient = recipientName(raw);
  if (recipient && primary) {
    const vendor = entityFact(observationId, `vendor|${recipient}`, recipient, 'vendor', 'Recipient named on the award detail.');
    facts.push(vendor);
    edges.push(explicitEdge(vendor.id, primary.id, 'recipient', observationId, 'Award detail names this recipient. This is not a payment.'));
  }
  for (const role of ['awarding_agency', 'funding_agency'] as const) {
    const name = agencyName(raw, role);
    if (!name || !primary) continue;
    const agency = entityFact(observationId, `agency|${role}|${name}`, name, 'agency', `${role} on the award detail.`);
    facts.push(agency);
    edges.push(explicitEdge(agency.id, primary.id, role, observationId, `Award detail reports this ${role.replaceAll('_', ' ')}. This does not connect the award to pooled tax receipts.`));
  }
  if (!raw.includes('federal_account') && !raw.includes('treasury_account_symbol')) {
    coverage.push('The award detail has DEF-code account amounts and no Treasury account symbol. No federal account identifier was invented for the award.');
  }
  if (raw.includes('face_value_loan_guarantee') || raw.includes('"total_subaward_amount": null') || raw.includes('"total_subaward_amount":null')) {
    coverage.push('Null subaward amounts and loan-guarantee fields are not payments and were not coerced to zero.');
  }
  return { facts, edges, coverage };
}

export function transactionFacts(raw: string, awardFactId: string, internalId: string, observationId: string): SpendParse {
  let rows: string[] = [];
  try {
    rows = jsonObjects(sliceJsonArray(raw, 'results'));
  } catch {
    return { facts: [], edges: [], coverage: [`transactions for ${internalId} did not contain a results array`] };
  }
  const facts: ExplorerFact[] = [];
  const edges: ExplorerEdge[] = [];
  for (const row of rows) {
    const id = one(extractQuoted(row, 'id'));
    const modification = one(extractQuoted(row, 'modification_number'));
    const actionDate = one(extractQuoted(row, 'action_date'));
    const obligation = one(extractJsonNumberLiteral(row, 'federal_action_obligation'));
    if (!id || obligation === null) continue;
    const negative = obligation.startsWith('-') && obligation !== '-0' && obligation !== '-0.00';
    const money = moneyFromLiteral(obligation);
    const fact = makeFact({
      naturalKey: `usa|transaction|${id}|federal_action_obligation`,
      observationId,
      jurisdictionId: 'us-federal',
      entityId: 'us-treasury',
      period: actionDate,
      fiscalYear: '2025',
      basis: 'source-reported-obligation',
      unit: money.unit,
      category: modification ? `${internalId} modification ${modification}` : internalId,
      categoryRole: 'leaf',
      series: negative ? 'transaction:deobligation' : 'transaction:obligation',
      eventType: negative ? 'deobligation' : 'obligation',
      recordKind: modification && modification !== '0' ? 'contract-amendment' : 'obligation',
      literal: money.literal,
      figure: money.figure,
      unitNote: 'federal_action_obligation on an award transaction. A negative literal is a deobligation. face_value_loan_guarantee is ignored. This is not a vendor payment.',
      sourceLocation: `transactions:${id}`,
      parentId: internalId,
      accountCode: null,
      sequenceLevel: null,
      lineCode: modification,
      revisionOf: null,
      flowClass: 'explicit',
    });
    facts.push(fact);
    edges.push(explicitEdge(awardFactId, fact.id, 'award-transaction', observationId, 'The transaction was fetched for this award identifier. Obligation and outlay remain different series.'));
    if (!row.includes('gross_outlay_amount') && !row.includes('"outlay"')) {
      // recorded once per response below
    }
  }
  const coverage = ['Transaction responses in this qualification set expose federal_action_obligation. They do not include a vendor payment. No payment was invented.'];
  if (raw.includes('"hasNext": true') || raw.includes('"hasNext":true')) coverage.push(`Further transactions exist for ${internalId} beyond the qualification limit.`);
  return { facts, edges, coverage };
}

export function federalAccountFacts(raw: string, observationId: string): SpendParse {
  const rows = jsonObjects(sliceJsonArray(raw, 'results'));
  const facts: ExplorerFact[] = [];
  const coverage = ['Federal account amounts are aggregates for the frozen filter. total_outlays null is unavailable. These rows are not linked to the sample awards.'];
  for (const row of rows) {
    const code = one(extractQuoted(row, 'code'));
    const name = one(extractQuoted(row, 'name'));
    const amount = one(extractJsonNumberLiteral(row, 'amount'));
    if (!code || !name || !amount) continue;
    const money = moneyFromLiteral(amount);
    facts.push(makeFact({
      naturalKey: `usa|federal-account|${code}|obligation`,
      observationId,
      jurisdictionId: 'us-federal',
      entityId: 'us-treasury',
      period: '2025-09-30',
      fiscalYear: '2025',
      basis: 'source-reported-obligation',
      unit: money.unit,
      category: `${code} ${name}`,
      categoryRole: 'leaf',
      series: 'federal-account:obligation',
      eventType: 'obligation',
      recordKind: 'account',
      literal: money.literal,
      figure: money.figure,
      unitNote: 'spending_by_category federal_account amount for the frozen Treasury contract filter. It is an aggregate obligation, not a payment, and not a rollup of the 25-award sample. A null total_outlays value is not stored as zero.',
      sourceLocation: `federal_account:${code}`,
      parentId: null,
      accountCode: code,
      sequenceLevel: null,
      lineCode: null,
      revisionOf: null,
      flowClass: 'aggregate-flow',
    }));
    if (/"total_outlays"\s*:\s*null/.test(row)) {
      facts.push(makeFact({
        naturalKey: `usa|federal-account|${code}|outlay-missing`,
        observationId,
        jurisdictionId: 'us-federal',
        entityId: 'us-treasury',
        period: '2025-09-30',
        fiscalYear: '2025',
        basis: 'source-reported-obligation',
        unit: 'unavailable',
        category: `${code} ${name}`,
        categoryRole: 'leaf',
        series: 'federal-account:outlay',
        eventType: 'outlay',
        recordKind: 'account',
        literal: null,
        figure: { kind: 'unavailable' },
        unitNote: 'total_outlays was null. No outlay was invented for this federal account.',
        sourceLocation: `federal_account:${code}#total_outlays`,
        parentId: null,
        accountCode: code,
        sequenceLevel: null,
        lineCode: null,
        revisionOf: null,
        flowClass: 'unknown',
      }));
    }
  }
  return { facts, edges: [], coverage };
}

export function subawardCoverage(raw: string, internalId: string): string {
  try {
    const rows = jsonObjects(sliceJsonArray(raw, 'results'));
    return rows.length === 0
      ? `Subaward results for ${internalId} were empty. No zero-dollar subaward was invented.`
      : `Subaward results for ${internalId} contained ${rows.length} rows.`;
  } catch {
    return `Subawards for ${internalId} were not available.`;
  }
}

function entityFact(observationId: string, key: string, label: string, kind: 'vendor' | 'agency', note: string): ExplorerFact {
  return makeFact({
    naturalKey: `usa|${key}`,
    observationId,
    jurisdictionId: 'us-federal',
    entityId: agencySlug(label),
    period: '2025-09-30',
    fiscalYear: '2025',
    basis: 'source-reported-obligation',
    unit: 'identifier',
    category: label,
    categoryRole: 'leaf',
    series: kind,
    eventType: kind,
    recordKind: kind === 'vendor' ? 'vendor' : 'agency',
    literal: null,
    figure: null,
    unitNote: note,
    sourceLocation: key,
    parentId: null,
    accountCode: null,
    sequenceLevel: null,
    lineCode: null,
    revisionOf: null,
    flowClass: 'explicit',
  });
}

function explicitEdge(fromFact: string, toFact: string, flow: string, observationId: string, note: string): ExplorerEdge {
  return { id: edgeId(fromFact, toFact, flow, observationId), fromFact, toFact, class: 'explicit', flow, note, observationId };
}

function agencyName(raw: string, role: string): string | null {
  const section = new RegExp(`"${role}"\\s*:\\s*\\{`).exec(raw);
  if (!section) return null;
  const slice = raw.slice(section.index, section.index + 800);
  return one(extractQuoted(slice, 'name'));
}

function recipientName(raw: string): string | null {
  const section = /"recipient"\s*:\s*\{/.exec(raw);
  if (!section) return null;
  return one(extractQuoted(raw.slice(section.index, section.index + 700), 'recipient_name'));
}

function numberOrNull(raw: string, field: string): string | null | undefined {
  const match = new RegExp(`"${field}"\\s*:\\s*(null|-?(?:0|[1-9]\\d*)(?:\\.\\d+)?)`).exec(raw);
  if (!match) return undefined;
  return match[1] === 'null' ? null : match[1]!;
}

function one(values: string[]): string | null {
  return values.length === 1 ? values[0]! : values[0] ?? null;
}

function agencySlug(name: string | null): string {
  if (!name) return 'us-treasury';
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return slug.slice(0, 80) || 'us-treasury';
}

function jsonObjects(arrayText: string): string[] {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < arrayText.length; index += 1) {
    const character = arrayText[index]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === '{') {
      if (depth === 0) start = index;
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        objects.push(arrayText.slice(start, index + 1));
        start = -1;
      }
    }
  }
  return objects;
}
