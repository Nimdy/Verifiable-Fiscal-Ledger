// Append-only transparency log. Inclusion shows one leaf of one root.
// A checkpoint signature binds the root. It does not prove the root is complete.

import { bytesToHex } from '@noble/hashes/utils';
import { merkleHash, sha256Hex } from './merkle.ts';
import { signCommitment } from './sign.ts';
import type { Checkpoint } from './witness.ts';

export class TransparencyLog {
  readonly leaves: Uint8Array[] = [];

  append(payload: Uint8Array): { index: number; bodySha256: string } {
    const bodySha256 = sha256Hex(payload);
    this.leaves.push(new Uint8Array(payload));
    return { index: this.leaves.length - 1, bodySha256 };
  }

  root(): string {
    return bytesToHex(merkleHash(this.leaves));
  }

  checkpoint(ledgerId: string, seq: number, secretKey: Uint8Array): Checkpoint {
    if (this.leaves.length < 1) throw new Error('a witnessed checkpoint needs at least one leaf');
    const root = this.root();
    return {
      ledgerId,
      seq,
      size: this.leaves.length,
      root,
      profile: 'vfl-ed25519-sha256-1',
      signature: signCommitment('vfl-ledger-root-v1', ledgerId, 'vfl-ledger-root-v1', root, secretKey),
    };
  }
}
