// Experimental hybrid checkpoint signatures. This module is not on the ordinary verification path.
// A hybrid signature does not make financial records quantum-resistant, and it is not activated.

import { ed25519 } from '@noble/curves/ed25519';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

export type HybridCheckpoint = {
  alg: 'vfl-hybrid-ed25519-ml-dsa65-1';
  rootHex: string;
  ed25519: { publicKey: string; signature: string };
  mlDsa65: { publicKey: string; signature: string };
};

export function hybridSign(rootHex: string, edSecret: Uint8Array, mlSeed: Uint8Array): HybridCheckpoint {
  if (!/^[0-9a-f]{64}$/.test(rootHex)) throw new Error('checkpoint root must be 32-byte hex');
  if (mlSeed.length !== 32) throw new Error('ml-dsa seed must be 32 bytes');
  const message = utf8ToBytes(`vfl-pq-checkpoint-v1|${rootHex}`);
  const ml = ml_dsa65.keygen(mlSeed);
  return {
    alg: 'vfl-hybrid-ed25519-ml-dsa65-1',
    rootHex,
    ed25519: {
      publicKey: bytesToHex(ed25519.getPublicKey(edSecret)),
      signature: bytesToHex(ed25519.sign(message, edSecret)),
    },
    mlDsa65: {
      publicKey: bytesToHex(ml.publicKey),
      signature: bytesToHex(ml_dsa65.sign(message, ml.secretKey)),
    },
  };
}

export function hybridVerify(bundle: HybridCheckpoint | { alg?: string }): boolean {
  if (!bundle || bundle.alg !== 'vfl-hybrid-ed25519-ml-dsa65-1') return false;
  const candidate = bundle as HybridCheckpoint;
  if (!candidate.ed25519 || !candidate.mlDsa65 || !/^[0-9a-f]{64}$/.test(candidate.rootHex)) return false;
  try {
    const message = utf8ToBytes(`vfl-pq-checkpoint-v1|${candidate.rootHex}`);
    const edOk = ed25519.verify(hexToBytes(candidate.ed25519.signature), message, hexToBytes(candidate.ed25519.publicKey));
    const pqOk = ml_dsa65.verify(hexToBytes(candidate.mlDsa65.signature), message, hexToBytes(candidate.mlDsa65.publicKey));
    return edOk === true && pqOk === true;
  } catch {
    return false;
  }
}

export function measureHybrid(edSecret: Uint8Array, mlSeed: Uint8Array): { publicKeyBytes: number; signatureBytes: number; verified: boolean; elapsedMs: number } {
  const root = '11'.repeat(32);
  const started = performance.now();
  const bundle = hybridSign(root, edSecret, mlSeed);
  const verified = hybridVerify(bundle);
  return {
    publicKeyBytes: bundle.mlDsa65.publicKey.length / 2,
    signatureBytes: bundle.mlDsa65.signature.length / 2,
    verified,
    elapsedMs: Math.round(performance.now() - started),
  };
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
