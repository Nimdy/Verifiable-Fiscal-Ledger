// What the platform observed. A platform hash is not a government signature.
// Hashing a restricted document does not make it anonymous, so restricted bytes
// are refused from the public artifact store.

import { createHash } from 'node:crypto';
import { canonicalJson } from './canonical.ts';

export type Publication = 'public' | 'restricted';

export type Observation = {
  schema: 'vfl-source-observation-v1';
  id: string;
  publisher: string;
  origin: string;
  datasetId: string;
  retrievedAt: string;
  period: string | null;
  request: Record<string, string>;
  pagination: { page: number | null; pageSize: number | null; totalCount: number | null; fetchedCount: number };
  sourceVersion: string | null;
  contentSha256: string;
  byteLength: number;
  parserVersion: string;
  mappingVersion: string;
  status: 'preserved' | 'refused-restricted' | 'partial' | 'unavailable';
  recordCount: number;
  rejectedCount: number;
  coverageGap: string;
  publication: Publication;
  mode: 'observer';
};

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function publicationClass(bytes: Uint8Array): Publication {
  const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(text)) return 'restricted';
  if (/BEGIN [A-Z0-9 ]*PRIVATE KEY/.test(text)) return 'restricted';
  if (/\b(?:routing number|account number)\b/i.test(text) && /\b\d{8,17}\b/.test(text)) return 'restricted';
  return 'public';
}

export function observe(input: {
  publisher: string;
  origin: string;
  datasetId: string;
  retrievedAt: string;
  period: string | null;
  request: Record<string, string>;
  pagination: Observation['pagination'];
  sourceVersion: string | null;
  bytes: Uint8Array;
  parserVersion: string;
  mappingVersion: string;
  recordCount: number;
  rejectedCount: number;
  coverageGap: string;
  status?: Observation['status'];
}): { observation: Observation; publicBytes: Uint8Array | null } {
  const publication = publicationClass(input.bytes);
  const contentSha256 = sha256Hex(input.bytes);
  const refused = publication === 'restricted';
  const observation: Observation = {
    schema: 'vfl-source-observation-v1',
    id: contentSha256,
    publisher: input.publisher,
    origin: input.origin,
    datasetId: input.datasetId,
    retrievedAt: input.retrievedAt,
    period: input.period,
    request: input.request,
    pagination: input.pagination,
    sourceVersion: input.sourceVersion,
    contentSha256,
    byteLength: input.bytes.byteLength,
    parserVersion: input.parserVersion,
    mappingVersion: input.mappingVersion,
    status: refused ? 'refused-restricted' : (input.status ?? 'preserved'),
    recordCount: refused ? 0 : input.recordCount,
    rejectedCount: input.rejectedCount,
    coverageGap: input.coverageGap,
    publication,
    mode: 'observer',
  };
  return { observation, publicBytes: refused ? null : input.bytes };
}

export function observationBytes(observation: Observation): string {
  return canonicalJson({
    ...observation,
    byteLength: String(observation.byteLength),
    recordCount: String(observation.recordCount),
    rejectedCount: String(observation.rejectedCount),
    pagination: {
      page: observation.pagination.page === null ? null : String(observation.pagination.page),
      pageSize: observation.pagination.pageSize === null ? null : String(observation.pagination.pageSize),
      totalCount: observation.pagination.totalCount === null ? null : String(observation.pagination.totalCount),
      fetchedCount: String(observation.pagination.fetchedCount),
    },
  });
}

export type Revision = { datasetId: string; observations: Observation[] };

export function revisions(observations: Observation[]): Revision[] {
  const groups = new Map<string, Observation[]>();
  for (const observation of observations) {
    const list = groups.get(observation.datasetId) ?? [];
    list.push(observation);
    groups.set(observation.datasetId, list);
  }
  return [...groups.entries()].map(([datasetId, rows]) => ({ datasetId, observations: rows }));
}
