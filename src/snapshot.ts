import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fiscalRecord, type FiscalRecord } from './domain.ts';
import type { Observation } from './evidence.ts';
import { buildHarbor, type HarborPublic } from './harbor.ts';
import type { ExplorerView } from './semantics.ts';

export type Review = {
  anomalyId: string;
  explanation: string;
  evidenceIds: string[];
  unresolved: string[];
  determination: 'investigation-lead';
};

export type PublicSnapshot = {
  observations: Observation[];
  facts: FiscalRecord[];
  rejectedFiles: string[];
  harbor: HarborPublic;
  reviews: Review[];
  explorer?: ExplorerView;
};

export function loadSnapshot(dataDir: string, harbor: HarborPublic = buildHarbor()): PublicSnapshot {
  const observations: Observation[] = [];
  const facts: FiscalRecord[] = [];
  const rejectedFiles: string[] = [];
  const observationDir = join(dataDir, 'observations');
  const factDir = join(dataDir, 'facts');
  if (existsSync(observationDir)) {
    for (const name of readdirSync(observationDir)) {
      if (!name.endsWith('.json')) continue;
      try {
        const parsed = JSON.parse(readFileSync(join(observationDir, name), 'utf8')) as Observation;
        if (parsed.schema !== 'vfl-source-observation-v1' || parsed.mode !== 'observer') throw new Error('not an observation');
        observations.push(parsed);
      } catch {
        rejectedFiles.push(name);
      }
    }
  }
  if (existsSync(factDir)) {
    for (const name of readdirSync(factDir)) {
      if (!name.endsWith('.json')) continue;
      try {
        facts.push(fiscalRecord(JSON.parse(readFileSync(join(factDir, name), 'utf8')) as FiscalRecord));
      } catch {
        rejectedFiles.push(name);
      }
    }
  }
  return { observations, facts, rejectedFiles, harbor, reviews: [] };
}
