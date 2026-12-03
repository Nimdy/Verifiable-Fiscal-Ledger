// Fiscal signatures. A signature binds one domain, one ledger, one schema, and
// the SHA-256 of the canonical bytes. It does not establish that the signer
// had legal authority, that the payload is true, or that the ledger is complete.

import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';

export const DOMAINS = [
  'vfl-source-observation-v1',
  'vfl-financial-record-v1',
  'vfl-journal-entry-v1',
  'vfl-authorization-v1',
  'vfl-acceptance-v1',
  'vfl-ledger-root-v1',
  'vfl-witness-checkpoint-v1',
  'vfl-evidence-bundle-v1',
] as const;

export type Domain = (typeof DOMAINS)[number];

export type SignatureRecord = {
  domain: Domain;
  ledgerId: string;
  schema: string;
  bodySha256: string;
  sigHex: string;
  signerPubHex: string;
};

const LEDGER = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const SCHEMA = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function signBody(domain: Domain, ledgerId: string, schema: string, body: Uint8Array, secretKey: Uint8Array): SignatureRecord {
  return signCommitment(domain, ledgerId, schema, bytesToHex(sha256(body)), secretKey);
}

/** Sign an already-computed SHA-256 hex. The checkpoint root uses this so the signed commitment is the root itself. */
export function signCommitment(domain: Domain, ledgerId: string, schema: string, bodySha256: string, secretKey: Uint8Array): SignatureRecord {
  assertContext(domain, ledgerId, schema);
  if (!/^[0-9a-f]{64}$/.test(bodySha256)) throw new Error('commitment must be a sha256 hex');
  const message = messageBytes(domain, ledgerId, schema, bodySha256);
  const sig = ed25519.sign(message, secretKey);
  return {
    domain,
    ledgerId,
    schema,
    bodySha256,
    sigHex: bytesToHex(sig),
    signerPubHex: bytesToHex(ed25519.getPublicKey(secretKey)),
  };
}

export function verifySignature(record: SignatureRecord): boolean {
  if (!DOMAINS.includes(record.domain)) return false;
  if (!LEDGER.test(record.ledgerId) || !SCHEMA.test(record.schema)) return false;
  if (!/^[0-9a-f]{64}$/.test(record.bodySha256)) return false;
  if (!/^[0-9a-f]{128}$/.test(record.sigHex) || !/^[0-9a-f]{64}$/.test(record.signerPubHex)) return false;
  const message = messageBytes(record.domain, record.ledgerId, record.schema, record.bodySha256);
  return ed25519.verify(hexToBytes(record.sigHex), message, hexToBytes(record.signerPubHex));
}

export function freshKey(): { secretKey: Uint8Array; publicKey: string } {
  const secretKey = ed25519.utils.randomSecretKey();
  return { secretKey, publicKey: bytesToHex(ed25519.getPublicKey(secretKey)) };
}

function assertContext(domain: Domain, ledgerId: string, schema: string): void {
  if (!DOMAINS.includes(domain)) throw new Error('unknown signature domain');
  if (!LEDGER.test(ledgerId)) throw new Error('bad ledger id');
  if (!SCHEMA.test(schema)) throw new Error('bad schema id');
}

function messageBytes(domain: string, ledgerId: string, schema: string, bodySha256: string): Uint8Array {
  return utf8ToBytes(`${domain}|${ledgerId}|${schema}|${bodySha256}`);
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
