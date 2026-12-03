import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { freshKey } from '../src/sign.ts';
import { runExperiment } from '../src/research.ts';
import { hybridVerify, measureHybrid } from '../src/research-pq.ts';

test('research refuses operational capabilities and does not treat zeta as entropy', () => {
  assert.throws(() => runExperiment({
    hypothesisId: 'H-ZETA-ENTROPY',
    statement: 'use zeros as a key',
    assumptions: [],
    usesSeedForSecrets: true,
  }), /refused/);
  const result = runExperiment({
    hypothesisId: 'H-ZETA-ENTROPY',
    statement: 'Zeta ordinates are candidate entropy.',
    assumptions: ['No reduction to a secret distribution is claimed.'],
  });
  assert.equal(result.disposition, 'unsupported');
  assert.equal(result.activated, false);
  const payload = new TextEncoder().encode('{"schema":"vfl-evidence-bundle-v1","padding":"repeated-financial-record"}'.repeat(30));
  const compression = runExperiment({
    hypothesisId: 'H-COMPRESS-1',
    statement: 'gzip is smaller than this repeated fixture.',
    assumptions: ['One repeated synthetic document. No claim about other financial files or about a Riemann codec.'],
  }, payload);
  assert.equal(compression.disposition, 'measured');
  assert.equal(compression.activated, false);
  assert.equal(Number(compression.metrics.gzipBytes) < Number(compression.metrics.rawBytes), true);
  mkdirSync('evidence/research', { recursive: true });
  writeFileSync('evidence/research/H-ZETA-ENTROPY.json', `${JSON.stringify(result, null, 2)}\n`);
  writeFileSync('evidence/research/H-COMPRESS-1.json', `${JSON.stringify(compression, null, 2)}\n`);
});

test('hybrid checkpoints stay out of ordinary verification', () => {
  const source = readFileSync(new URL('../src/public-server.ts', import.meta.url), 'utf8');
  assert.equal(source.includes('post-quantum'), false);
  assert.equal(source.includes('ml_dsa'), false);
  const key = freshKey();
  const seed = new Uint8Array(32);
  crypto.getRandomValues(seed);
  const measured = measureHybrid(key.secretKey, seed);
  assert.equal(measured.verified, true);
  assert.equal(measured.publicKeyBytes > 64, true);
  assert.equal(measured.signatureBytes > 64, true);
  assert.equal(hybridVerify({ alg: 'ed25519-only' }), false);
  mkdirSync('evidence/research', { recursive: true });
  writeFileSync('evidence/research/H-PQ-CHECKPOINT.json', `${JSON.stringify({
    hypothesisId: 'H-PQ-CHECKPOINT',
    disposition: 'measured',
    activated: false,
    algorithm: 'vfl-hybrid-ed25519-ml-dsa65-1',
    publicKeyBytes: measured.publicKeyBytes,
    signatureBytes: measured.signatureBytes,
    elapsedMs: measured.elapsedMs,
    note: 'Experimental only. Ordinary fiscal verification does not require this signature, and the measurement is not a claim that financial records are quantum-resistant.',
  }, null, 2)}\n`);
});
