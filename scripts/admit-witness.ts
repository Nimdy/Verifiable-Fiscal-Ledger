// Witness process. It recomputes the root from the reader role and signs with its own key.
// It refuses the signer key file and a writer URL.

import { readFileSync, writeFileSync } from 'node:fs';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import pg from 'pg';
import { witnessAdmission, type Admission } from '../src/admission.ts';
import { loadCanonicals } from '../src/admission-store.ts';
import type { Policy } from '../src/authority.ts';

if (process.env.VFL_WRITER_URL) throw new Error('the witness refuses a writer credential');
if (process.env.VFL_SIGNING_KEY_FILE) throw new Error('the witness refuses the signer key');

const args = readArgs(process.argv.slice(2));
const saved = JSON.parse(readFileSync(args.in ?? '/tmp/vfl-admission-signed.json', 'utf8')) as Admission;
if (!saved.checkpoint) throw new Error('the witness refuses an unsigned batch');
const url = process.env.VFL_READER_URL ?? readFileSync('/tmp/vfl-reader.url', 'utf8').trim();
const secretKey = Buffer.from(readFileSync(args.key ?? '/tmp/vfl-observer-witness.key', 'utf8').trim(), 'hex');
const witnessPub = bytesToHex(ed25519.getPublicKey(secretKey));
const policy: Policy = {
  schema: 'vfl-policy-v1',
  id: 'observer-admission',
  ledgerId: saved.ledgerId,
  signers: [
    { publicKey: saved.checkpoint.signature.signerPubHex, operations: ['sign-checkpoint'] },
    { publicKey: witnessPub, operations: ['witness-checkpoint'] },
  ],
  separation: [['sign-checkpoint', 'witness-checkpoint']],
};
const pool = new pg.Pool({ connectionString: url });
pool.on('error', () => undefined);
const canonicals = await loadCanonicals(pool, saved.throughPosition);
const witnessed = witnessAdmission({ ...saved, status: 'signed' }, canonicals, secretKey, policy);
writeFileSync(args.out ?? '/tmp/vfl-admission-witnessed.json', JSON.stringify(witnessed));
console.log(`witnessed ${witnessed.id} size ${witnessed.witness?.size}`);
await pool.end();

function readArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const arg of argv) {
    const [key, value] = arg.split('=');
    if (key) out[key.replace(/^--/, '')] = value ?? '';
  }
  return out;
}
