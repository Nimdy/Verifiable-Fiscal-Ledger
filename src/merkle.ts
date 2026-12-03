// SHA-256 Merkle tree for opaque fiscal payloads.
// Leaf prefix 0x00, node prefix 0x01. The split is the largest power of two
// strictly below the width. Inclusion shows one leaf of one root.
// Consistency shows that a later root extends an earlier prefix the caller holds.
// Neither check shows that the caller holds every record that ever existed.

import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, concatBytes } from '@noble/hashes/utils';

const LEAF = new Uint8Array([0x00]);
const NODE = new Uint8Array([0x01]);

export type ProofStep = { side: 'L' | 'R'; hash: string };

export function merkleHash(items: Uint8Array[]): Uint8Array {
  if (items.length === 0) return sha256(new Uint8Array());
  if (items.length === 1) return sha256(concatBytes(LEAF, items[0]!));
  const k = largestPowerOfTwoBelow(items.length);
  return sha256(concatBytes(NODE, merkleHash(items.slice(0, k)), merkleHash(items.slice(k))));
}

export function inclusionProof(items: Uint8Array[], index: number): ProofStep[] {
  if (!Number.isInteger(index) || index < 0 || index >= items.length) throw new Error('inclusion index out of range');
  const steps: ProofStep[] = [];
  collect(items, index, steps);
  return steps;
}

export function verifyInclusion(leaf: Uint8Array, index: number, steps: ProofStep[], rootHex: string, size: number): boolean {
  if (!Number.isInteger(index) || !Number.isInteger(size) || index < 0 || index >= size) return false;
  if (!isHex64(rootHex)) return false;
  let hash = sha256(concatBytes(LEAF, leaf));
  for (const step of steps) {
    if (step.side !== 'L' && step.side !== 'R') return false;
    if (!isHex64(step.hash)) return false;
    const sibling = hexToBytes(step.hash);
    hash = step.side === 'R'
      ? sha256(concatBytes(NODE, hash, sibling))
      : sha256(concatBytes(NODE, sibling, hash));
  }
  return bytesToHex(hash) === rootHex;
}

export function consistencyProof(items: Uint8Array[], oldSize: number): string[] {
  if (!Number.isInteger(oldSize) || oldSize < 1 || oldSize > items.length) throw new Error('consistency size out of range');
  if (oldSize === items.length) return [];
  return subproof(items, oldSize, true).map((hash) => bytesToHex(hash));
}

export function verifyConsistency(oldSize: number, newSize: number, oldRoot: string, newRoot: string, proof: string[]): boolean {
  if (!Number.isInteger(oldSize) || !Number.isInteger(newSize) || oldSize < 1 || newSize < oldSize) return false;
  if (!isHex64(oldRoot) || !isHex64(newRoot)) return false;
  if (oldSize === newSize) return proof.length === 0 && oldRoot === newRoot;
  if (proof.length === 0) return false;
  if (proof.some((node) => !isHex64(node))) return false;
  const nodes = [...proof];
  if ((oldSize & (oldSize - 1)) === 0) nodes.unshift(oldRoot);
  let fn = oldSize - 1;
  let sn = newSize - 1;
  while ((fn & 1) === 1) {
    fn >>= 1;
    sn >>= 1;
  }
  let fr = nodes[0];
  let sr = nodes[0];
  if (fr === undefined || sr === undefined) return false;
  for (const node of nodes.slice(1)) {
    if (sn === 0) return false;
    if ((fn & 1) === 1 || fn === sn) {
      fr = bytesToHex(sha256(concatBytes(NODE, hexToBytes(node), hexToBytes(fr))));
      sr = bytesToHex(sha256(concatBytes(NODE, hexToBytes(node), hexToBytes(sr))));
      while ((fn & 1) === 0 && fn !== 0) {
        fn >>= 1;
        sn >>= 1;
      }
    } else {
      sr = bytesToHex(sha256(concatBytes(NODE, hexToBytes(sr), hexToBytes(node))));
    }
    fn >>= 1;
    sn >>= 1;
  }
  return sn === 0 && fr === oldRoot && sr === newRoot;
}

function subproof(slice: Uint8Array[], m: number, complete: boolean): Uint8Array[] {
  const n = slice.length;
  if (m === n) return complete ? [] : [merkleHash(slice)];
  const k = largestPowerOfTwoBelow(n);
  if (m <= k) return [...subproof(slice.slice(0, k), m, complete), merkleHash(slice.slice(k))];
  return [...subproof(slice.slice(k), m - k, false), merkleHash(slice.slice(0, k))];
}

function collect(slice: Uint8Array[], index: number, steps: ProofStep[]): void {
  if (slice.length === 1) return;
  const k = largestPowerOfTwoBelow(slice.length);
  if (index < k) {
    collect(slice.slice(0, k), index, steps);
    steps.push({ side: 'R', hash: bytesToHex(merkleHash(slice.slice(k))) });
  } else {
    collect(slice.slice(k), index - k, steps);
    steps.push({ side: 'L', hash: bytesToHex(merkleHash(slice.slice(0, k))) });
  }
}

function largestPowerOfTwoBelow(n: number): number {
  let k = 1;
  while (k * 2 < n) k *= 2;
  return k;
}

function isHex64(value: string): boolean {
  return /^[0-9a-f]{64}$/.test(value);
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function sha256Hex(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}
