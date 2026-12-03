# Cryptographic specification

Profile for ordinary records: `vfl-ed25519-sha256-1`.

## Canonical encoding

`canonicalJson` encodes objects, arrays, strings, booleans, and null. It rejects numbers and bigints. Objects have unique keys sorted by UTF-16 code units. There is no insignificant whitespace. The parser requires the re-encoded bytes to equal the input. Duplicate keys, unsorted keys, and trailing data fail. Solidus is not escaped. Journal and observation documents stringify integer fields before canonicalization so the hash input contains no JSON numbers. In-memory `ExactAmount.scale` remains a number until that step.

## Domains

A signature message is the UTF-8 string `domain|ledgerId|schema|bodySha256`.

The only accepted domains are:

- `vfl-source-observation-v1`
- `vfl-financial-record-v1`
- `vfl-journal-entry-v1`
- `vfl-authorization-v1`
- `vfl-acceptance-v1`
- `vfl-ledger-root-v1`
- `vfl-witness-checkpoint-v1`
- `vfl-evidence-bundle-v1`

Voting domains are not fiscal objects. The Python verifier rejects a domain that starts with `vvp-`.

`signCommitment` signs an already computed SHA-256 hex digest. For a checkpoint, that digest is the Merkle root.

## Merkle tree

Leaf prefix `0x00`, node prefix `0x01`, SHA-256. The split is the largest power of two strictly below the leaf count. The empty tree is SHA-256 of the empty byte string. Inclusion and consistency follow that shape. Unit tests cover sizes 1 through 9 and compare with `node:crypto`. The Python verifier implements the same walk independently. A passing inclusion proof shows that one leaf is in one root of one size. It does not show that the leaf list is complete.

## Witnesses

A witness message is `vfl-witness-checkpoint-v1|ledgerId|seq|size|root|profile`. The witness signs that string. Verification checks the signature, then checks consistency between the witnessed size and the supplied leaves. Truncation, a replaced prefix, and a conflicting root fail in the Harbor tests and in the adversary page.

No second machine witnessed a checkpoint in this repository. The Harbor witness key is created inside `buildHarbor` and is not returned. Detecting equivocation requires a retained earlier signed root. A blockchain outage cannot block ordinary ingestion or browsing. The optional local anchor in `src/anchor.ts` is a transaction payload, not one of the eight signature domains. ADR 0004 records the Anvil experiment. The public export does not sign.

## Experimental hybrid signatures

`src/research-pq.ts` measures ML-DSA-65 with Ed25519 under the label `vfl-hybrid-ed25519-ml-dsa65-1`. `evidence/research/H-PQ-CHECKPOINT.json` records a public key of 1952 bytes and a signature of 3309 bytes. `activated` is false. `public-server.ts` and `sign.ts` do not import it. The measurement is not a claim that financial records are quantum-resistant. Riemann-derived cryptography is not used to anchor or to sign fiscal records.

## What a signature does not mean

The signature does not prove the signer has legal authority beyond the policy object that was supplied. It does not prove the payload is true. It does not prove every transaction was included.
