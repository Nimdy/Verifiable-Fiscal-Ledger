// Source adapters. Money is taken from publisher text, never from a parsed binary float.
// A fetched page is not a complete dataset. A spreadsheet number is not an exact cent amount.

import { inflateRawSync } from 'node:zlib';
import { fiscalRecord, type FiscalRecord } from './domain.ts';
import { exactFromDecimalLiteral, reportedAmount, type Figure } from './money.ts';

const PARSER = 'vfl-ingest-1';

export function extractQuoted(raw: string, field: string): string[] {
  const pattern = new RegExp(`"${escapeRegex(field)}"\\s*:\\s*"([^"\\\\]*)"`, 'g');
  return [...raw.matchAll(pattern)].map((match) => match[1]!);
}

export function extractJsonNumberLiteral(raw: string, field: string): string[] {
  const pattern = new RegExp(`"${escapeRegex(field)}"\\s*:\\s*(-?(?:0|[1-9]\\d*)(?:\\.\\d+)?)`, 'g');
  return [...raw.matchAll(pattern)].map((match) => match[1]!);
}

export function extractJsonInt(raw: string, field: string): number | null {
  const match = raw.match(new RegExp(`"${escapeRegex(field)}"\\s*:\\s*(0|[1-9]\\d*)`));
  if (!match) return null;
  const literal = match[1]!;
  if (literal.length > 15) return null;
  return Number(literal);
}

/** The Fiscal Data response repeats field names inside `meta` labels and format samples such as `$10.20`. Those are not amounts. */
export function sliceJsonArray(raw: string, field: string): string {
  const match = new RegExp(`"${escapeRegex(field)}"\\s*:\\s*\\[`).exec(raw);
  if (!match) throw new Error(`${field} array was not found`);
  const start = match.index + match[0].length - 1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < raw.length; index += 1) {
    const character = raw[index]!;
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (character === '\\') {
        escaped = true;
        continue;
      }
      if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      continue;
    }
    if (character === '[') depth += 1;
    if (character === ']') {
      depth -= 1;
      if (depth === 0) return raw.slice(start, index + 1);
    }
  }
  throw new Error(`${field} array was not closed`);
}

export function treasuryDebtFacts(raw: string, observationId: string): FiscalRecord[] {
  const rows = topLevelObjects(sliceJsonArray(raw, 'data'));
  if (rows.length === 0) throw new Error('treasury debt page did not contain data rows');
  const facts: FiscalRecord[] = [];
  for (const row of rows) {
    const date = oneQuoted(row, 'record_date');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('treasury debt page did not contain aligned decimal strings');
    const series = [
      ['debt-held-public', 'Debt held by the public', 'debt_held_public_amt'],
      ['intragovernmental', 'Intragovernmental holdings', 'intragov_hold_amt'],
      ['total-public-debt', 'Total public debt outstanding', 'tot_pub_debt_out_amt'],
    ] as const;
    for (const [slug, label, field] of series) {
      const literal = publisherDecimal(row, field);
      const figure = literal === null
        ? { kind: 'unavailable' as const }
        : figureFromPublisherDecimal(literal);
      const note = figure.kind === 'exact'
        ? 'Source-reported stock, not an expenditure and not a journal entry.'
        : 'The publisher value was not stored as cent-accurate exact money.';
      facts.push(fiscalRecord({
        schema: 'vfl-financial-record-v1',
        kind: 'normalized-fact',
        mode: 'observer',
        id: `treasury-debt-${date}-${slug}`,
        ledgerId: 'observer-us',
        jurisdictionId: 'us-federal',
        period: date,
        label: `${label}. ${note}`,
        figure,
        sourceIds: [observationId],
        authority: 'publisher-reported',
      }));
    }
  }
  return facts;
}

export function usaSpendingAwardFacts(raw: string, observationId: string): { facts: FiscalRecord[]; rejected: number } {
  const ids = extractQuoted(raw, 'Award ID');
  const names = extractQuoted(raw, 'Recipient Name');
  const amounts = extractJsonNumberLiteral(raw, 'Award Amount');
  const count = Math.min(ids.length, names.length, amounts.length);
  const facts: FiscalRecord[] = [];
  let rejected = Math.max(ids.length, names.length, amounts.length) - count;
  for (let index = 0; index < count; index += 1) {
    const literal = amounts[index]!;
    const fraction = literal.split('.')[1] ?? '';
    if (fraction.length > 2) {
      rejected += 1;
      facts.push(fiscalRecord({
        schema: 'vfl-financial-record-v1',
        kind: 'award',
        mode: 'observer',
        id: `usaspending-${slug(ids[index]!)}-${index}`,
        ledgerId: 'observer-us',
        jurisdictionId: 'us-federal',
        period: null,
        label: `${names[index]} award ${ids[index]}. The raw literal has more than two fraction digits, so it was not rewritten as cents.`,
        figure: reportedAmount('USD', literal, 'ones', null),
        sourceIds: [observationId],
        authority: 'publisher-reported',
      }));
      continue;
    }
    facts.push(fiscalRecord({
      schema: 'vfl-financial-record-v1',
      kind: 'award',
      mode: 'observer',
      id: `usaspending-${slug(ids[index]!)}-${index}`,
      ledgerId: 'observer-us',
      jurisdictionId: 'us-federal',
      period: null,
      label: `${names[index]} award ${ids[index]}. Award amount taken from the raw JSON literal. Not a disbursement.`,
      figure: exactFromDecimalLiteral('USD', 2, literal),
      sourceIds: [observationId],
      authority: 'publisher-reported',
    }));
  }
  return { facts, rejected };
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const character = text[i]!;
    if (quoted) {
      if (character === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += character;
      }
      continue;
    }
    if (character === '"') {
      quoted = true;
      continue;
    }
    if (character === ',') {
      row.push(cell);
      cell = '';
      continue;
    }
    if (character === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    if (character !== '\r') cell += character;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((item) => item.some((value) => value.length > 0));
}

export function factsFromCsv(text: string, observationId: string): { facts: FiscalRecord[]; rejected: number } {
  const table = parseCsv(text);
  if (table.length < 2) return { facts: [], rejected: table.length };
  const header = table[0]!.map((name) => name.trim().toLowerCase());
  const amountAt = header.indexOf('amount');
  const unitAt = header.indexOf('unit');
  const labelAt = header.indexOf('label');
  const idAt = header.indexOf('id');
  if (amountAt < 0 || idAt < 0) throw new Error('csv needs id and amount columns');
  const facts: FiscalRecord[] = [];
  let rejected = 0;
  for (const cells of table.slice(1)) {
    const id = cells[idAt]?.trim() ?? '';
    const literal = cells[amountAt]?.trim() ?? '';
    const unit = (unitAt >= 0 ? cells[unitAt]?.trim() : 'ones') || 'ones';
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,80}$/.test(id) || !/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(literal)) {
      rejected += 1;
      continue;
    }
    const scaled = unit === 'millions' || unit === 'thousands' || unit === 'billions';
    const figure = scaled
      ? reportedAmount('USD', literal, unit as 'millions' | 'thousands' | 'billions', null)
      : /^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(literal)
        ? exactFromDecimalLiteral('USD', 2, literal)
        : reportedAmount('USD', literal, 'ones', null);
    if (figure.kind === 'reported' && !scaled) rejected += 1;
    facts.push(fiscalRecord({
      schema: 'vfl-financial-record-v1',
      kind: 'normalized-fact',
      mode: 'observer',
      id: `csv-${id}`,
      ledgerId: 'observer-file',
      jurisdictionId: 'file-import',
      period: null,
      label: cells[labelAt]?.trim() || id,
      figure,
      sourceIds: [observationId],
      authority: 'publisher-reported',
    }));
  }
  return { facts, rejected };
}

export type SheetCell = { ref: string; literal: string; type: 'shared-string' | 'number-literal' | 'inline-string' };

export function readFirstSheet(bytes: Uint8Array): SheetCell[] {
  const files = unzip(bytes);
  const sharedXml = textFile(files, 'xl/sharedStrings.xml');
  const shared = sharedXml ? sharedStrings(sharedXml) : [];
  const sheet = textFile(files, 'xl/worksheets/sheet1.xml');
  if (!sheet) throw new Error('workbook has no sheet1');
  const cells: SheetCell[] = [];
  for (const match of sheet.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
    const attrs = match[1] ?? '';
    const body = match[2] ?? '';
    const ref = /r="([A-Z]+[0-9]+)"/.exec(attrs)?.[1];
    if (!ref) continue;
    const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? 'n';
    const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
    if (value === undefined) continue;
    if (type === 's') {
      const index = Number(value);
      cells.push({ ref, literal: shared[index] ?? '', type: 'shared-string' });
    } else if (type === 'inlineStr') {
      cells.push({ ref, literal: decodeXml(value), type: 'inline-string' });
    } else {
      cells.push({ ref, literal: value, type: 'number-literal' });
    }
  }
  return cells;
}

export function spreadsheetFacts(cells: SheetCell[], observationId: string, datasetLabel: string): FiscalRecord[] {
  return cells.filter((cell) => cell.type === 'number-literal').map((cell) => fiscalRecord({
    schema: 'vfl-financial-record-v1',
    kind: 'normalized-fact',
    mode: 'observer',
    id: `sheet-${slug(datasetLabel)}-${cell.ref}`,
    ledgerId: 'observer-census',
    jurisdictionId: 'us-census',
    period: null,
    label: `${datasetLabel} cell ${cell.ref} literal ${cell.literal}. Spreadsheet number text is preserved and is not an exact currency amount.`,
    figure: null,
    sourceIds: [observationId],
    authority: 'publisher-reported',
  }));
}

export const INGEST_PARSER_VERSION = PARSER;

function sharedStrings(xml: string): string[] {
  const items = xml.match(/<si\b[\s\S]*?<\/si>/g) ?? [];
  return items.map((item) => [...item.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1] ?? '')).join(''));
}

function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    const signature = readU32(bytes, offset);
    if (signature !== 0x04034b50) break;
    const flags = readU16(bytes, offset + 6);
    const method = readU16(bytes, offset + 8);
    const compressedSize = readU32(bytes, offset + 18);
    const nameLength = readU16(bytes, offset + 26);
    const extraLength = readU16(bytes, offset + 28);
    const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extraLength;
    if ((flags & 0x08) !== 0) throw new Error('zip data descriptors are not accepted');
    const compressed = bytes.subarray(start, start + compressedSize);
    const data = method === 0 ? compressed : method === 8 ? inflateRawSync(compressed) : null;
    if (!data) throw new Error('unsupported zip method');
    if (!name.endsWith('/')) files.set(name, data);
    offset = start + compressedSize;
  }
  return files;
}

function textFile(files: Map<string, Uint8Array>, name: string): string | null {
  const bytes = files.get(name);
  return bytes ? new TextDecoder().decode(bytes) : null;
}

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0;
}

function decodeXml(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (entity, token: string) => {
    if (token === 'amp') return '&';
    if (token === 'lt') return '<';
    if (token === 'gt') return '>';
    if (token === 'quot') return '"';
    if (token === 'apos') return "'";
    const hex = token.startsWith('#x');
    const code = hex ? Number.parseInt(token.slice(2), 16) : Number(token.slice(1));
    return String.fromCodePoint(code);
  });
}

function publisherDecimal(objectText: string, field: string): string | null {
  const quoted = extractQuoted(objectText, field);
  const isNull = new RegExp(`"${escapeRegex(field)}"\\s*:\\s*null\\b`).test(objectText);
  if (quoted.length === 1 && !isNull) return quoted[0]!;
  if (quoted.length === 0 && isNull) return null;
  throw new Error('treasury debt page did not contain aligned decimal strings');
}

function figureFromPublisherDecimal(literal: string): Figure {
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(literal)) return { kind: 'unavailable' };
  const fraction = literal.split('.')[1] ?? '';
  if (fraction.length > 2) return reportedAmount('USD', literal, 'ones', null);
  return exactFromDecimalLiteral('USD', 2, literal);
}

function oneQuoted(objectText: string, field: string): string {
  const values = extractQuoted(objectText, field);
  if (values.length !== 1) throw new Error('treasury debt page did not contain aligned decimal strings');
  return values[0]!;
}

function topLevelObjects(arrayText: string): string[] {
  const objects: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < arrayText.length; index += 1) {
    const character = arrayText[index]!;
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (character === '\\') {
        escaped = true;
        continue;
      }
      if (character === '"') inString = false;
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

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function slug(value: string): string {
  const cleaned = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return cleaned.slice(0, 40) || 'row';
}
