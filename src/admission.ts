// Checkpoint admission. A signature covers one verified batch that extends the
// previous signed prefix. It does not sign the database merely because rows exist.
// The signer recomputes the root. The witness recomputes it again with a different key.
// An anchor is optional and is not required for publication.

import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { assertAuthority, type Policy } from './authority.ts';
import { prefixExtends, rootOf } from './continuity.ts';
import { signCommitment, verifySignature, type SignatureRecord } from './sign.ts';
import { signWitness, verifyHistory, verifyWitness, type Checkpoint, type WitnessStatement } from './witness.ts';

export type AdmissionStatus = 'opened' | 'evidence-verified' | 'consistent' | 'signed' | 'witnessed' | 'published' | 'rejected';

export type Assurance = 'observed' | 'committed' | 'checkpoint-covered' | 'witnessed' | 'anchored' | 'reconciled';

export type EvidenceLeaf = {
  position: number;
  factId: string;
  canonical: string;
  bodySha256: string;
  observationId: string;
  artifactSha256: string;
};

export type Admission = {
  id: string;
  ledgerId: string;
  fromPosition: number;
  throughPosition: number;
  status: AdmissionStatus;
  previousSize: number;
  previousRoot: string;
  previousSeq: number;
  root: string | null;
  checkpoint: Checkpoint | null;
  witness: WitnessStatement | null;
  rejection: string | null;
};

export function hashArtifact(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

export function refuseBlindSignature(request: { coverEveryStoredLeafWithoutABatch: boolean }): void {
  if (request.coverEveryStoredLeafWithoutABatch) {
    throw new Error('refusing to sign the stored leaf log without an admitted batch');
  }
}

export function openAdmission(input: {
  id: string;
  ledgerId: string;
  fromPosition: number;
  throughPosition: number;
  previous: { size: number; root: string; seq: number };
  leafCount: number;
}): Admission {
  if (input.previous.size < 1 || !/^[0-9a-f]{64}$/.test(input.previous.root)) {
    throw new Error('admission extends a signed checkpoint');
  }
  if (input.fromPosition !== input.previous.size + 1) {
    throw new Error('a batch must start at the first leaf after the signed checkpoint');
  }
  if (input.throughPosition < input.fromPosition || input.throughPosition > input.leafCount) {
    throw new Error('a batch must be a contiguous range inside the leaf log');
  }
  return {
    id: input.id,
    ledgerId: input.ledgerId,
    fromPosition: input.fromPosition,
    throughPosition: input.throughPosition,
    status: 'opened',
    previousSize: input.previous.size,
    previousRoot: input.previous.root,
    previousSeq: input.previous.seq,
    root: null,
    checkpoint: null,
    witness: null,
    rejection: null,
  };
}

export function openInitialAdmission(input: {
  id: string;
  ledgerId: string;
  throughPosition: number;
  leafCount: number;
}): Admission {
  if (input.throughPosition < 1 || input.throughPosition > input.leafCount) {
    throw new Error('an initial batch must cover a prefix of the leaf log');
  }
  return {
    id: input.id,
    ledgerId: input.ledgerId,
    fromPosition: 1,
    throughPosition: input.throughPosition,
    status: 'opened',
    previousSize: 0,
    previousRoot: '',
    previousSeq: 0,
    root: null,
    checkpoint: null,
    witness: null,
    rejection: null,
  };
}

export function verifyInitialConsistency(admission: Admission, canonicals: string[]): Admission {
  if (admission.previousSize !== 0) return reject(admission, 'initial consistency is only for the first checkpoint');
  if (admission.status !== 'evidence-verified') return reject(admission, 'consistency runs after evidence verification');
  if (canonicals.length < admission.throughPosition) return reject(admission, 'the leaf log is shorter than the batch');
  return { ...admission, status: 'consistent', root: rootOf(canonicals.slice(0, admission.throughPosition)), rejection: null };
}

export function verifyAdmissionEvidence(admission: Admission, leaves: EvidenceLeaf[], artifactBytes: Map<string, Uint8Array>): Admission {
  if (admission.status === 'rejected') return admission;
  const expected = admission.throughPosition - admission.fromPosition + 1;
  const slice = leaves
    .filter((leaf) => leaf.position >= admission.fromPosition && leaf.position <= admission.throughPosition)
    .sort((left, right) => left.position - right.position);
  if (slice.length !== expected) return reject(admission, 'batch leaves are missing');
  for (let index = 0; index < slice.length; index += 1) {
    const leaf = slice[index]!;
    if (leaf.position !== admission.fromPosition + index) return reject(admission, 'batch positions are not contiguous');
    if (!leaf.factId || !leaf.observationId) return reject(admission, 'a leaf is missing its fact or observation');
    const recomputed = bytesToHex(sha256(utf8ToBytes(leaf.canonical)));
    if (recomputed !== leaf.bodySha256) return reject(admission, `canonical commitment mismatch at position ${leaf.position}`);
    const bytes = artifactBytes.get(leaf.observationId);
    if (!bytes || bytes.byteLength === 0) return reject(admission, `source artifact missing for ${leaf.observationId}`);
    if (hashArtifact(bytes) !== leaf.artifactSha256) return reject(admission, 'artifact bytes do not match the stored observation hash');
  }
  return { ...admission, status: 'evidence-verified', rejection: null };
}

export function verifyAdmissionConsistency(admission: Admission, canonicals: string[], previousSignature: SignatureRecord): Admission {
  if (admission.status !== 'evidence-verified') return reject(admission, 'consistency runs after evidence verification');
  if (!verifySignature(previousSignature) || previousSignature.bodySha256 !== admission.previousRoot) {
    return reject(admission, 'previous checkpoint signature does not bind the previous root');
  }
  if (canonicals.length < admission.throughPosition) return reject(admission, 'the leaf log is shorter than the batch');
  const prefix = canonicals.slice(0, admission.previousSize);
  if (rootOf(prefix) !== admission.previousRoot) return reject(admission, 'previous checkpoint does not match the leaf prefix');
  const extra = canonicals.slice(admission.previousSize, admission.throughPosition);
  if (!prefixExtends(prefix, extra)) return reject(admission, 'the batch does not extend the signed prefix');
  return { ...admission, status: 'consistent', root: rootOf(canonicals.slice(0, admission.throughPosition)), rejection: null };
}

export function signAdmission(admission: Admission, canonicals: string[], signerKey: Uint8Array, policy: Policy): Admission {
  if (admission.status !== 'consistent' || !admission.root) {
    throw new Error('the signer refuses a batch that is not consistent');
  }
  const publicKey = bytesToHex(ed25519.getPublicKey(signerKey));
  assertAuthority(policy, publicKey, 'sign-checkpoint', []);
  const root = rootOf(canonicals.slice(0, admission.throughPosition));
  if (root !== admission.root) throw new Error('the signer recomputed a different root');
  const signature = signCommitment('vfl-ledger-root-v1', admission.ledgerId, 'vfl-ledger-root-v1', root, signerKey);
  const checkpoint: Checkpoint = {
    ledgerId: admission.ledgerId,
    seq: admission.previousSeq + 1,
    size: admission.throughPosition,
    root,
    profile: 'vfl-ed25519-sha256-1',
    signature,
  };
  if (!verifySignature(checkpoint.signature) || checkpoint.signature.bodySha256 !== root) {
    throw new Error('the signer could not verify its own checkpoint');
  }
  return { ...admission, status: 'signed', checkpoint, rejection: null };
}

export function witnessAdmission(admission: Admission, canonicals: string[], witnessKey: Uint8Array, policy: Policy): Admission {
  if (admission.status !== 'signed' || !admission.checkpoint) throw new Error('the witness refuses an unsigned batch');
  const publicKey = bytesToHex(ed25519.getPublicKey(witnessKey));
  const signerPub = admission.checkpoint.signature.signerPubHex;
  assertAuthority(policy, publicKey, 'witness-checkpoint', publicKey === signerPub ? ['sign-checkpoint'] : []);
  const root = rootOf(canonicals.slice(0, admission.throughPosition));
  if (root !== admission.checkpoint.root) throw new Error('the witness recomputed a different root');
  const witness = signWitness(admission.checkpoint, witnessKey);
  const history = verifyHistory(canonicals.slice(0, admission.throughPosition).map((text) => utf8ToBytes(text)), admission.checkpoint, witness);
  if (!history.ok) throw new Error(history.reason);
  return { ...admission, status: 'witnessed', witness, rejection: null };
}

export function markPublished(admission: Admission): Admission {
  if (admission.status !== 'witnessed' || !admission.checkpoint || !admission.witness) {
    throw new Error('publication requires a witnessed checkpoint');
  }
  if (!verifySignature(admission.checkpoint.signature) || !verifyWitness(admission.witness)) {
    throw new Error('publication rejected a signature');
  }
  if (admission.witness.root !== admission.checkpoint.root || admission.witness.size !== admission.checkpoint.size) {
    throw new Error('the witness does not match the checkpoint');
  }
  return { ...admission, status: 'published' };
}

/** Reload a signed or witnessed batch and accept it only when the bytes still match. */
export function resumeAdmission(saved: Admission, canonicals: string[], leaves: EvidenceLeaf[], artifactBytes: Map<string, Uint8Array>, previousSignature: SignatureRecord): Admission {
  if (saved.status === 'published' || saved.status === 'rejected') return saved;
  const reopened = verifyAdmissionEvidence({ ...saved, status: 'opened', root: null, rejection: null }, leaves, artifactBytes);
  if (reopened.status === 'rejected') return reopened;
  const consistent = saved.previousSize === 0
    ? verifyInitialConsistency(reopened, canonicals)
    : verifyAdmissionConsistency(reopened, canonicals, previousSignature);
  if (consistent.status === 'rejected') return consistent;
  if (saved.status === 'opened' || saved.status === 'evidence-verified' || saved.status === 'consistent') return consistent;
  if (!saved.checkpoint || saved.checkpoint.root !== consistent.root || !verifySignature(saved.checkpoint.signature)) {
    return reject(saved, 'stored signature does not match the recomputed root');
  }
  const signed: Admission = { ...consistent, status: 'signed', checkpoint: saved.checkpoint };
  if (saved.status === 'signed') return signed;
  if (!saved.witness || !verifyWitness(saved.witness) || saved.witness.root !== consistent.root) {
    return reject(saved, 'stored witness does not match the recomputed root');
  }
  return { ...signed, status: 'witnessed', witness: saved.witness };
}

export function assurances(input: {
  hasFact: boolean;
  hasLeaf: boolean;
  position: number | null;
  signedThrough: number;
  witnessedThrough: number;
  anchorCoversPosition: boolean;
  reconciled: boolean;
}): Assurance[] {
  const labels: Assurance[] = [];
  if (input.hasFact) labels.push('observed');
  if (input.hasLeaf) labels.push('committed');
  if (input.position !== null && input.position <= input.signedThrough) labels.push('checkpoint-covered');
  if (input.position !== null && input.position <= input.witnessedThrough) labels.push('witnessed');
  if (input.anchorCoversPosition) labels.push('anchored');
  if (input.reconciled) labels.push('reconciled');
  return labels;
}

function reject(admission: Admission, rejection: string): Admission {
  return { ...admission, status: 'rejected', rejection };
}
