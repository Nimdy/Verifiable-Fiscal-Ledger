// Append-only checkpoint continuity.
// A later root extends an earlier prefix the caller holds.
// An anchor, when one exists, commits to bytes. It does not prove that the
// publisher's accounts are complete or correct. The ledger works with no chain.

import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { consistencyProof, inclusionProof, merkleHash, verifyConsistency, verifyInclusion } from './merkle.ts';

export function rootOf(texts: string[]): string {
  return bytesToHex(merkleHash(texts.map((text) => utf8ToBytes(text))));
}

export function prefixExtends(prefix: string[], extra: string[]): boolean {
  if (prefix.length === 0) return false;
  const combined = prefix.concat(extra);
  const oldRoot = rootOf(prefix);
  const newRoot = rootOf(combined);
  const leaves = combined.map((text) => utf8ToBytes(text));
  const proof = extra.length === 0 ? [] : consistencyProof(leaves, prefix.length);
  return verifyConsistency(prefix.length, combined.length, oldRoot, newRoot, proof);
}

export function historiesConflict(left: string[], right: string[]): boolean {
  return left.length === right.length && rootOf(left) !== rootOf(right);
}

export function modifiedPrefixRejected(prefix: string[]): boolean {
  if (prefix.length === 0) return false;
  const changed = prefix.slice();
  changed[0] = `${changed[0]} `;
  return rootOf(changed) !== rootOf(prefix);
}

export function leafIncluded(texts: string[], index: number): boolean {
  if (index < 0 || index >= texts.length) return false;
  const leaves = texts.map((text) => utf8ToBytes(text));
  const root = bytesToHex(merkleHash(leaves));
  return verifyInclusion(leaves[index]!, index, inclusionProof(leaves, index), root, leaves.length);
}
