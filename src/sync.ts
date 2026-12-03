// In-process synchronization policy. There is no external scheduler.
// A failed or incomplete run does not delete stored facts and does not withdraw them.

export type SyncDisposition = 'unavailable' | 'unchanged' | 'incomplete' | 'updated' | 'failed';

export type SourceSchedule = {
  id: string;
  table: string;
  tableNumber: '1' | '2' | '4' | '5' | '6' | '9';
  cadence: string;
  minIntervalHours: number;
  pageSize: number;
  enabled: boolean;
  keyPrefix: string;
  expectedAmountFields: string[];
  note: string;
};

export function backoffMs(attempt: number): number {
  const step = Math.max(0, Math.min(attempt, 4));
  return Math.min(8000, 500 * 2 ** step);
}

export function shouldRetry(status: number): boolean {
  return status === 429 || status >= 500;
}

export function pageDelayMs(): number {
  return 200;
}

/** Amount fields present in a payload and absent from the source allow-list. */
export function schemaDrift(expected: string[], observed: string[]): string[] {
  const known = new Set(expected);
  return observed.filter((field) => !known.has(field));
}

/** A cursor moves only after a complete response that matched or replaced nothing by failure. */
export function cursorMayAdvance(disposition: SyncDisposition): boolean {
  return disposition === 'updated' || disposition === 'unchanged';
}

export function sourceDue(input: { enabled: boolean; minIntervalHours: number; cursorUpdatedAt: string | null; now: string }): boolean {
  if (!input.enabled || input.minIntervalHours < 0) return false;
  if (!input.cursorUpdatedAt) return true;
  const elapsed = Date.parse(input.now) - Date.parse(input.cursorUpdatedAt);
  if (!Number.isFinite(elapsed)) return false;
  return elapsed >= input.minIntervalHours * 60 * 60 * 1000;
}

export function syncDisposition(input: {
  reachable: boolean;
  httpStatus: number | null;
  pagesComplete: boolean;
  bytesMatchPrior: boolean;
  stored: boolean;
}): SyncDisposition {
  if (!input.reachable || input.httpStatus === null || input.httpStatus === 404) return 'unavailable';
  if (input.httpStatus >= 400) return 'failed';
  if (!input.pagesComplete) return 'incomplete';
  if (input.bytesMatchPrior) return 'unchanged';
  if (input.stored) return 'updated';
  return 'failed';
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
