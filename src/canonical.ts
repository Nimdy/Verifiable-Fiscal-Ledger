// VFL canonical JSON, version 1.
// Objects, arrays, strings, booleans, and null only. Numbers are rejected.
// No whitespace. Object keys are unique and ordered by UTF-16 code units.
// This is stricter than RFC 8785: fiscal records do not use JSON numbers.

export function canonicalJson(value: unknown): string {
  return encode(value);
}

export function parseCanonical(text: string): unknown {
  if (typeof text !== 'string' || text.length === 0) throw new Error('canonical json is empty');
  const parsed = parseValue(text, 0);
  if (parsed.i !== text.length) throw new Error('trailing data');
  if (canonicalJson(parsed.v) !== text) throw new Error('not canonical');
  return parsed.v;
}

function encode(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return encodeString(value);
  if (typeof value === 'number' || typeof value === 'bigint') {
    throw new Error('numbers are not canonical fiscal values');
  }
  if (Array.isArray(value)) return `[${value.map((item) => encode(item)).join(',')}]`;
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort(compareUtf16);
    return `{${keys.map((key) => `${encodeString(key)}:${encode(record[key])}`).join(',')}}`;
  }
  throw new Error('unsupported fiscal value');
}

function compareUtf16(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function encodeString(value: string): string {
  let out = '"';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0x22) out += '\\"';
    else if (code === 0x5c) out += '\\\\';
    else if (code === 0x08) out += '\\b';
    else if (code === 0x0c) out += '\\f';
    else if (code === 0x0a) out += '\\n';
    else if (code === 0x0d) out += '\\r';
    else if (code === 0x09) out += '\\t';
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, '0')}`;
    else out += value[i];
  }
  return `${out}"`;
}

function parseValue(text: string, index: number): { v: unknown; i: number } {
  const c = text[index];
  if (c === 'n' && text.startsWith('null', index)) return { v: null, i: index + 4 };
  if (c === 't' && text.startsWith('true', index)) return { v: true, i: index + 4 };
  if (c === 'f' && text.startsWith('false', index)) return { v: false, i: index + 5 };
  if (c === '"') return parseString(text, index);
  if (c === '[') return parseArray(text, index);
  if (c === '{') return parseObject(text, index);
  if (c === '-' || (c !== undefined && c >= '0' && c <= '9')) throw new Error('numbers are rejected');
  throw new Error('not canonical');
}

function parseString(text: string, index: number): { v: string; i: number } {
  let i = index + 1;
  let out = '';
  while (i < text.length) {
    const c = text[i]!;
    if (c === '"') return { v: out, i: i + 1 };
    if (c === '\\') {
      const esc = text[i + 1];
      if (esc === '"' || esc === '\\' || esc === '/') {
        out += esc;
        i += 2;
        continue;
      }
      if (esc === 'b') { out += '\b'; i += 2; continue; }
      if (esc === 'f') { out += '\f'; i += 2; continue; }
      if (esc === 'n') { out += '\n'; i += 2; continue; }
      if (esc === 'r') { out += '\r'; i += 2; continue; }
      if (esc === 't') { out += '\t'; i += 2; continue; }
      if (esc === 'u') {
        const hex = text.slice(i + 2, i + 6);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error('bad unicode escape');
        out += String.fromCharCode(Number.parseInt(hex, 16));
        i += 6;
        continue;
      }
      throw new Error('bad escape');
    }
    if (c.charCodeAt(0) < 0x20) throw new Error('unescaped control');
    out += c;
    i += 1;
  }
  throw new Error('unterminated string');
}

function parseArray(text: string, index: number): { v: unknown[]; i: number } {
  const items: unknown[] = [];
  let i = index + 1;
  if (text[i] === ']') return { v: items, i: i + 1 };
  while (i < text.length) {
    const item = parseValue(text, i);
    items.push(item.v);
    i = item.i;
    if (text[i] === ',') {
      i += 1;
      continue;
    }
    if (text[i] === ']') return { v: items, i: i + 1 };
    throw new Error('not canonical');
  }
  throw new Error('unterminated array');
}

function parseObject(text: string, index: number): { v: Record<string, unknown>; i: number } {
  const record: Record<string, unknown> = Object.create(null);
  const keys: string[] = [];
  let i = index + 1;
  if (text[i] === '}') return { v: record, i: i + 1 };
  while (i < text.length) {
    if (text[i] !== '"') throw new Error('object key must be a string');
    const key = parseString(text, i);
    if (text[key.i] !== ':') throw new Error('not canonical');
    if (Object.hasOwn(record, key.v)) throw new Error('duplicate key');
    const value = parseValue(text, key.i + 1);
    record[key.v] = value.v;
    keys.push(key.v);
    i = value.i;
    if (text[i] === ',') {
      i += 1;
      continue;
    }
    if (text[i] === '}') {
      const sorted = [...keys].sort(compareUtf16);
      if (keys.some((keyName, position) => keyName !== sorted[position])) throw new Error('keys are not sorted');
      return { v: record, i: i + 1 };
    }
    throw new Error('not canonical');
  }
  throw new Error('unterminated object');
}
