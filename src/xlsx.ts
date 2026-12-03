// Minimal xlsx reader. Self-closing cells are empty. A cached formula value is the
// published literal. This reader does not recompute formulas.

import { inflateRawSync } from 'node:zlib';

export type SheetCell = {
  ref: string;
  col: string;
  row: number;
  literal: string | null;
  formula: boolean;
};

export type WorkbookSheet = { name: string; cells: SheetCell[] };

export function readWorkbook(bytes: Uint8Array): WorkbookSheet[] {
  const files = unzip(bytes);
  const shared = sharedStrings(textOf(files, 'xl/sharedStrings.xml') ?? '');
  const workbook = textOf(files, 'xl/workbook.xml');
  const rels = textOf(files, 'xl/_rels/workbook.xml.rels');
  if (!workbook || !rels) throw new Error('workbook is missing its sheet list');
  const targets = new Map<string, string>();
  for (const match of rels.matchAll(/<Relationship\b([^>]*)\/>/g)) {
    const id = attr(match[1] ?? '', 'Id');
    const target = attr(match[1] ?? '', 'Target');
    if (id && target) targets.set(id, target.replace(/^\/?xl\//, ''));
  }
  const sheets: WorkbookSheet[] = [];
  for (const match of workbook.matchAll(/<sheet\b([^>]*)\/>/g)) {
    const name = attr(match[1] ?? '', 'name');
    const id = attr(match[1] ?? '', 'r:id');
    if (!name || !id) continue;
    const target = targets.get(id);
    if (!target) continue;
    const xml = textOf(files, `xl/${target}`);
    if (!xml) continue;
    sheets.push({ name: decodeXml(name), cells: cellsFromSheet(xml, shared) });
  }
  return sheets;
}

export function colIndex(col: string): number {
  let value = 0;
  for (const character of col) value = value * 26 + (character.charCodeAt(0) - 64);
  return value;
}

export function colLetters(index: number): string {
  let value = index;
  let out = '';
  while (value > 0) {
    const rem = (value - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    value = Math.floor((value - 1) / 26);
  }
  return out;
}

function cellsFromSheet(xml: string, shared: string[]): SheetCell[] {
  const cells: SheetCell[] = [];
  const pattern = /<c\b([^>]*?)(\/?)>/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(xml))) {
    const attrs = match[1] ?? '';
    const selfClosing = match[2] === '/';
    let body = '';
    if (!selfClosing) {
      const end = xml.indexOf('</c>', pattern.lastIndex);
      if (end < 0) break;
      body = xml.slice(pattern.lastIndex, end);
      pattern.lastIndex = end + 4;
    }
    const ref = /r="([A-Z]+)(\d+)"/.exec(attrs);
    if (!ref) continue;
    const type = /t="([^"]+)"/.exec(attrs)?.[1] ?? 'n';
    const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
    const inline = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(body)?.[1];
    let literal: string | null = null;
    if (type === 's' && value !== undefined) literal = shared[Number(value)] ?? '';
    else if (type === 'inlineStr' && inline !== undefined) literal = decodeXml(inline);
    else if (value !== undefined) literal = decodeXml(value);
    cells.push({
      ref: `${ref[1]}${ref[2]}`,
      col: ref[1]!,
      row: Number(ref[2]),
      literal,
      formula: /<f\b/.test(body),
    });
  }
  return cells;
}

function sharedStrings(xml: string): string[] {
  const items = xml.match(/<si\b[\s\S]*?<\/si>/g) ?? [];
  return items.map((item) => [...item.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1] ?? '')).join(''));
}

function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    if (readU32(bytes, offset) !== 0x04034b50) break;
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

function textOf(files: Map<string, Uint8Array>, name: string): string | null {
  const bytes = files.get(name);
  return bytes ? new TextDecoder().decode(bytes) : null;
}

function attr(source: string, name: string): string | null {
  return new RegExp(`${name}="([^"]*)"`).exec(source)?.[1] ?? null;
}

function decodeXml(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (_entity, token: string) => {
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

function readU16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | ((bytes[offset + 1] ?? 0) << 8);
}

function readU32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! | ((bytes[offset + 1] ?? 0) << 8) | ((bytes[offset + 2] ?? 0) << 16) | ((bytes[offset + 3] ?? 0) << 24)) >>> 0;
}
