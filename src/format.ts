// Display only. The decimal point is inserted into the integer string.
// This function does not parse the amount with a binary float.

import type { ExactAmount } from './money.ts';

export function formatExact(amount: ExactAmount): string {
  const negative = amount.minor.startsWith('-');
  const digits = negative ? amount.minor.slice(1) : amount.minor;
  if (amount.scale === 0) return `${negative ? '-' : ''}${digits} ${amount.currency}`;
  const padded = digits.padStart(amount.scale + 1, '0');
  const whole = padded.slice(0, padded.length - amount.scale);
  const fraction = padded.slice(padded.length - amount.scale);
  return `${negative ? '-' : ''}${whole}.${fraction} ${amount.currency}`;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    if (character === '&') return '&amp;';
    if (character === '<') return '&lt;';
    if (character === '>') return '&gt;';
    if (character === '"') return '&quot;';
    return '&#39;';
  });
}
