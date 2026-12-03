// Operational fiscal data lives only in vfl-postgres on 127.0.0.1:5436.
// Destructive commands may name a disposable container or volume, and nothing else.

export const OPERATIONAL_CONTAINER = 'vfl-postgres';
export const OPERATIONAL_PORT = 5436;
export const DISPOSABLE_PREFIX = 'vfl-disposable-';

const OPERATIONAL_NAMES = new Set([
  OPERATIONAL_CONTAINER,
  'vfl-pg-data',
  'vfl-operational',
  'vfl-postgres-data',
]);

export function assertDisposableName(target: string): void {
  if (OPERATIONAL_NAMES.has(target) || target === OPERATIONAL_CONTAINER || target.includes('vfl-postgres')) {
    throw new Error(`refusing to destroy ${target}. Operational fiscal data stays in ${OPERATIONAL_CONTAINER} on 127.0.0.1:${OPERATIONAL_PORT}.`);
  }
  if (!target.startsWith(DISPOSABLE_PREFIX)) {
    throw new Error(`refusing to destroy ${target}. A disposable name starts with ${DISPOSABLE_PREFIX}.`);
  }
}

export function refuseOperationalDestruction(target: string): void {
  if (target === OPERATIONAL_CONTAINER || target.includes('vfl-postgres') || OPERATIONAL_NAMES.has(target)) {
    throw new Error(`refusing to destroy ${target}. Routine qualification uses a ${DISPOSABLE_PREFIX}* database and does not replace /tmp/vfl-pg.env.`);
  }
}
