// A witness signs a checkpoint with a different key from the ledger signer.
// Truncation and a conflicting history are detectable only when the verifier
// already holds the witness statement and the earlier root.

import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { consistencyProof, merkleHash, verifyConsistency, verifyInclusion, type ProofStep } from './merkle.ts';
import { verifySignature, type SignatureRecord } from './sign.ts';

export type Checkpoint = {
  ledgerId: string;
  seq: number;
  size: number;
  root: string;
  profile: 'vfl-ed25519-sha256-1';
  signature: SignatureRecord;
};

export type WitnessStatement = {
  ledgerId: string;
  seq: number;
  size: number;
  root: string;
  profile: 'vfl-ed25519-sha256-1';
  sigHex: string;
  witnessPubHex: string;
};

export function signWitness(checkpoint: Checkpoint, secretKey: Uint8Array): WitnessStatement {
  if (!verifySignature(checkpoint.signature)) throw new Error('checkpoint signature rejected');
  if (checkpoint.signature.domain !== 'vfl-ledger-root-v1') throw new Error('checkpoint domain rejected');
  if (checkpoint.signature.bodySha256 !== checkpoint.root) throw new Error('checkpoint does not bind the root');
  if (checkpoint.size < 1) throw new Error('a witnessed checkpoint needs at least one leaf');
  const witnessPubHex = bytesToHex(ed25519.getPublicKey(secretKey));
  if (witnessPubHex === checkpoint.signature.signerPubHex) throw new Error('witness key must differ from the ledger key');
  return {
    ledgerId: checkpoint.ledgerId,
    seq: checkpoint.seq,
    size: checkpoint.size,
    root: checkpoint.root,
    profile: checkpoint.profile,
    sigHex: bytesToHex(ed25519.sign(utf8ToBytes(witnessMessage(checkpoint)), secretKey)),
    witnessPubHex,
  };
}

export function verifyWitness(statement: WitnessStatement): boolean {
  const message = `vfl-witness-checkpoint-v1|${statement.ledgerId}|${statement.seq}|${statement.size}|${statement.root}|${statement.profile}`;
  if (!/^[0-9a-f]{128}$/.test(statement.sigHex) || !/^[0-9a-f]{64}$/.test(statement.witnessPubHex)) return false;
  return ed25519.verify(hexToBytes(statement.sigHex), utf8ToBytes(message), hexToBytes(statement.witnessPubHex));
}

export function verifyHistory(leaves: Uint8Array[], checkpoint: Checkpoint, witness: WitnessStatement): { ok: boolean; reason: string } {
  if (!verifySignature(checkpoint.signature)) return { ok: false, reason: 'checkpoint signature rejected' };
  if (!verifyWitness(witness)) return { ok: false, reason: 'witness signature rejected' };
  if (witness.witnessPubHex === checkpoint.signature.signerPubHex) return { ok: false, reason: 'witness key repeats the ledger key' };
  if (witness.ledgerId !== checkpoint.ledgerId || witness.seq !== checkpoint.seq || witness.root !== checkpoint.root || witness.size !== checkpoint.size) {
    return { ok: false, reason: 'witness does not match the checkpoint' };
  }
  if (leaves.length < checkpoint.size) return { ok: false, reason: 'truncation against a witnessed checkpoint' };
  const prefix = leaves.slice(0, checkpoint.size);
  const prefixRoot = bytesToHex(merkleHash(prefix));
  if (prefixRoot !== checkpoint.root) return { ok: false, reason: 'witnessed prefix was replaced' };
  if (leaves.length === checkpoint.size) return { ok: true, reason: 'witnessed checkpoint matches this history' };
  const proof = consistencyProof(leaves, checkpoint.size);
  const root = bytesToHex(merkleHash(leaves));
  if (!verifyConsistency(checkpoint.size, leaves.length, checkpoint.root, root, proof)) {
    return { ok: false, reason: 'consistency with the witnessed checkpoint failed' };
  }
  return { ok: true, reason: 'history extends the witnessed checkpoint' };
}

export function conflictingRoots(left: Checkpoint, right: Checkpoint): boolean {
  return left.ledgerId === right.ledgerId && left.size === right.size && left.root !== right.root;
}

/** True when an accepted body hash is absent from the leaf payloads the caller holds. */
export function payloadOmitted(bodySha256: string, leaves: Uint8Array[]): boolean {
  return !leaves.some((leaf) => bytesToHex(sha256(leaf)) === bodySha256);
}

export function checkInclusion(leaf: Uint8Array, index: number, steps: ProofStep[], root: string, size: number): boolean {
  return verifyInclusion(leaf, index, steps, root, size);
}

function witnessMessage(checkpoint: Checkpoint): string {
  return `vfl-witness-checkpoint-v1|${checkpoint.ledgerId}|${checkpoint.seq}|${checkpoint.size}|${checkpoint.root}|${checkpoint.profile}`;
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
