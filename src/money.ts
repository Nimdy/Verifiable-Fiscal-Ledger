// Exact monetary values. Binary floating point is rejected.
// A figure published in millions stays a reported figure. It is not rewritten as cents.

const CURRENCY = /^[A-Z]{3}$/;
const MINOR = /^-?(0|[1-9][0-9]*)$/;
const DECIMAL = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/;

export type ExactAmount = {
  kind: 'exact';
  currency: string;
  scale: number;
  minor: string;
};

export type ReportedAmount = {
  kind: 'reported';
  currency: string;
  literal: string;
  unit: 'ones' | 'thousands' | 'millions' | 'billions';
  scale: number | null;
};

export type MarkedAmount =
  | { kind: 'missing' }
  | { kind: 'redacted' }
  | { kind: 'unavailable' }
  | { kind: 'estimated'; literal: string; unit: ReportedAmount['unit'] }
  | { kind: 'not-applicable' };

export type Figure = ExactAmount | ReportedAmount | MarkedAmount;

export function parseMinor(text: string): bigint {
  if (typeof text !== 'string' || !MINOR.test(text)) {
    throw new Error('minor units must be a canonical integer string');
  }
  return BigInt(text);
}

export function minorText(value: bigint): string {
  return value.toString();
}

export function exactAmount(currency: string, scale: number, minor: string): ExactAmount {
  if (!CURRENCY.test(currency)) throw new Error('currency must be three letters');
  if (!Number.isInteger(scale) || scale < 0 || scale > 9) throw new Error('scale is out of range');
  parseMinor(minor);
  return { kind: 'exact', currency, scale, minor };
}

export function addExact(left: ExactAmount, right: ExactAmount): ExactAmount {
  if (left.currency !== right.currency || left.scale !== right.scale) {
    throw new Error('exact amounts must share currency and scale');
  }
  return exactAmount(left.currency, left.scale, minorText(parseMinor(left.minor) + parseMinor(right.minor)));
}

export function negateExact(amount: ExactAmount): ExactAmount {
  const value = parseMinor(amount.minor);
  return exactAmount(amount.currency, amount.scale, value === 0n ? '0' : (-value).toString());
}

export function subtractExact(left: ExactAmount, right: ExactAmount): ExactAmount {
  return addExact(left, negateExact(right));
}

export function compareExact(left: ExactAmount, right: ExactAmount): -1 | 0 | 1 {
  if (left.currency !== right.currency || left.scale !== right.scale) {
    throw new Error('exact amounts must share currency and scale');
  }
  const delta = parseMinor(left.minor) - parseMinor(right.minor);
  return delta === 0n ? 0 : delta < 0n ? -1 : 1;
}

/** Interpret a publisher's decimal literal only when its fractional digits fit the declared scale. */
export function exactFromDecimalLiteral(currency: string, scale: number, literal: string): ExactAmount {
  if (typeof literal !== 'string' || !DECIMAL.test(literal)) {
    throw new Error('decimal literal is not canonical');
  }
  const negative = literal.startsWith('-');
  const body = negative ? literal.slice(1) : literal;
  const [whole, frac = ''] = body.split('.');
  if (frac.length > scale) throw new Error('literal is finer than the declared scale');
  const digits = `${whole}${frac.padEnd(scale, '0')}`.replace(/^0+(?=\d)/, '');
  const minor = `${negative ? '-' : ''}${digits === '' ? '0' : digits}`;
  return exactAmount(currency, scale, minor === '-0' ? '0' : minor);
}

export function reportedAmount(
  currency: string,
  literal: string,
  unit: ReportedAmount['unit'],
  scale: number | null,
): ReportedAmount {
  if (!CURRENCY.test(currency)) throw new Error('currency must be three letters');
  if (!DECIMAL.test(literal)) throw new Error('reported literal is not a decimal string');
  if (unit !== 'ones' || scale === null) {
    return { kind: 'reported', currency, literal, unit, scale: null };
  }
  return { kind: 'reported', currency, literal, unit, scale };
}

/** Millions and other scaled units are not promoted to cent-accurate exact amounts. */
export function reportedAsExact(figure: ReportedAmount): ExactAmount | null {
  if (figure.unit !== 'ones' || figure.scale === null) return null;
  return exactFromDecimalLiteral(figure.currency, figure.scale, figure.literal);
}
