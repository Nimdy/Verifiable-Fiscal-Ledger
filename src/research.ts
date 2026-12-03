// Research workers do not receive operational keys, private financial bytes, or a way to post journals.
// A measured result is not activated. Zeta samples are not entropy.

import { gzipSync } from 'node:zlib';
import { canonicalJson } from './canonical.ts';
import { sha256Hex } from './merkle.ts';
import { utf8ToBytes } from '@noble/hashes/utils';

export type ExperimentSpec = {
  hypothesisId: string;
  statement: string;
  assumptions: string[];
  accessesOperationalKeys?: boolean;
  usesSeedForSecrets?: boolean;
  mutatesFinancialState?: boolean;
  activatesCandidate?: boolean;
};

export type ExperimentResult = {
  hypothesisId: string;
  specSha256: string;
  disposition: 'unsupported' | 'measured' | 'refused';
  note: string;
  metrics: Record<string, number | string>;
  activated: false;
};

export function freezeSpec(spec: ExperimentSpec): { sha256: string; canonical: string } {
  const body = {
    hypothesisId: spec.hypothesisId,
    statement: spec.statement,
    assumptions: spec.assumptions,
  };
  const canonical = canonicalJson(body);
  return { sha256: sha256Hex(utf8ToBytes(canonical)), canonical };
}

export function runExperiment(spec: ExperimentSpec, payload?: Uint8Array): ExperimentResult {
  if (spec.accessesOperationalKeys || spec.usesSeedForSecrets || spec.mutatesFinancialState || spec.activatesCandidate) {
    throw new Error('research worker refused an operational capability');
  }
  const frozen = freezeSpec(spec);
  if (spec.hypothesisId === 'H-ZETA-ENTROPY') {
    return {
      hypothesisId: spec.hypothesisId,
      specSha256: frozen.sha256,
      disposition: 'unsupported',
      note: 'Zeta ordinates and prime samples are not secret entropy and are not inputs to fiscal signatures.',
      metrics: {},
      activated: false,
    };
  }
  if (spec.hypothesisId === 'H-COMPRESS-1') {
    const bytes = payload ?? utf8ToBytes('{"schema":"vfl-evidence-bundle-v1","note":"compression fixture"}');
    const gzip = gzipSync(bytes);
    return {
      hypothesisId: spec.hypothesisId,
      specSha256: frozen.sha256,
      disposition: 'measured',
      note: 'gzip is a standard compressor. No Riemann-derived codec was applied. Compression is not encryption.',
      metrics: { rawBytes: bytes.byteLength, gzipBytes: gzip.byteLength },
      activated: false,
    };
  }
  throw new Error('unknown hypothesis');
}
