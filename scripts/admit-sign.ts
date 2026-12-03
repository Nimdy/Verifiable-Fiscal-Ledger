// Signer process. It reads with the reader role, recomputes the batch, and writes a
// signed admission file. It refuses a writer URL and it does not publish the checkpoint.

import { readFileSync, writeFileSync } from 'node:fs';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import pg from 'pg';
import { openAdmission, openInitialAdmission, signAdmission, verifyAdmissionConsistency, verifyAdmissionEvidence, verifyInitialConsistency } from '../src/admission.ts';
import { loadCanonicals, loadEvidence, tipCheckpoint } from '../src/admission-store.ts';
import type { Policy } from '../src/authority.ts';

if (process.env.VFL_WRITER_URL) throw new Error('the signer refuses a writer credential');

const args = readArgs(process.argv.slice(2));
const from = Number(args.from);
const through = Number(args.through);
const url = process.env.VFL_READER_URL ?? readFileSync('/tmp/vfl-reader.url', 'utf8').trim();
const secretKey = Buffer.from(readFileSync(args.key ?? '/tmp/vfl-observer-signer.key', 'utf8').trim(), 'hex');
const signerPub = bytesToHex(ed25519.getPublicKey(secretKey));
const policy: Policy = {
  schema: 'vfl-policy-v1',
  id: 'observer-admission',
  ledgerId: args.ledger ?? 'observer-us',
  signers: [{ publicKey: signerPub, operations: ['sign-checkpoint'] }],
  separation: [['sign-checkpoint', 'witness-checkpoint']],
};
const pool = new pg.Pool({ connectionString: url });
pool.on('error', () => undefined);
const canonicals = await loadCanonicals(pool, through);
const evidence = await loadEvidence(pool, from, through);
const tip = await tipCheckpoint(pool);
let admission = from === 1 && Number(args['previous-size'] ?? '0') === 0
  ? openInitialAdmission({ id: args.id ?? 'initial', ledgerId: policy.ledgerId, throughPosition: through, leafCount: canonicals.length })
  : openAdmission({
      id: args.id ?? 'batch',
      ledgerId: policy.ledgerId,
      fromPosition: from,
      throughPosition: through,
      previous: {
        size: tip?.size ?? Number(args['previous-size']),
        root: tip?.root ?? args['previous-root'] ?? '',
        seq: tip?.seq ?? Number(args['previous-seq']),
      },
      leafCount: canonicals.length,
    });
admission = verifyAdmissionEvidence(admission, evidence.leaves, evidence.artifacts);
if (admission.status === 'rejected') throw new Error(admission.rejection ?? 'evidence rejected');
admission = admission.previousSize === 0
  ? verifyInitialConsistency(admission, canonicals)
  : verifyAdmissionConsistency(admission, canonicals, tip!.signature);
if (admission.status === 'rejected') throw new Error(admission.rejection ?? 'consistency rejected');
admission = signAdmission(admission, canonicals, secretKey, policy);
writeFileSync(args.out ?? '/tmp/vfl-admission-signed.json', JSON.stringify(admission));
console.log(`signed ${admission.id} size ${admission.checkpoint?.size}`);
await pool.end();

function readArgs(argv: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const arg of argv) {
    const [key, value] = arg.split('=');
    if (key) out[key.replace(/^--/, '')] = value ?? '';
  }
  return out;
}
