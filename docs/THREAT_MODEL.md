# Threat model

This note describes the boundaries the code enforces. It is not a production security certification.

## Assets

Publisher artifacts, normalized facts, synthetic journals, signing keys, database credentials, and research outputs. Restricted bytes (a Social Security number pattern, a private-key block, or a routing/account phrase next to an 8–17 digit number) are hashed for the observation id and are not stored as public artifacts. The hash is not an anonymized copy.

## Actors

A public reader, a native proposer, a native approver, a database superuser used only to migrate and grant, a writer role, a reader role, and a research runner. The public HTTP process is not given a signing key. `createState` throws if `VFL_SIGNING_KEY` is set.

## Assumptions

- Ed25519 as implemented by `@noble/curves` and PyNaCl, and SHA-256, behave as specified.
- The operator keeps signing secrets out of the public process, the database, and research workers.
- Loopback bind is respected. The server listens on `127.0.0.1` only.
- A shared-host administrator can still read process memory, mode `0600` files, and container environments.

## Enforced behavior

- Canonical documents reject JSON numbers, duplicate keys, unsorted keys, and trailing data.
- Journal postings must balance with exact integer minor units. Binary floats are not accepted.
- A signature is checked with its domain, ledger id, schema, and body hash. The signer's public key must be authorized for that operation. The same key cannot both propose and approve when the policy separates those operations.
- An idempotency key returns the earlier result for the same payload and rejects a different payload.
- The writer role used for journals has `INSERT` and `SELECT`. `UPDATE` and `DELETE` on journals were rejected. The Phase II writer may also `UPDATE` anchor status and may not `UPDATE` or `DELETE` facts. The reader role's `INSERT` was rejected. A wrong password was rejected. The public process refuses a writer URL.
- Phase III grants the writer `INSERT` on change events, sync runs, and continuity leaves, and `UPDATE` only on sync cursors. There is still no fact `DELETE`. A failed sync records a disposition and does not replace stored facts. Disposable tests refuse any container name that is `vfl-postgres` or does not start with `vfl-disposable-`. An anchor still commits only to bytes under the stated chain assumptions.
- Appends take a transaction advisory lock. The writer is not granted the table privilege required by `LOCK TABLE ... IN EXCLUSIVE MODE`.
- Witness verification checks the checkpoint signature, then inclusion or consistency against the supplied leaves. A shorter leaf list than a witnessed size fails. Two roots at the same size conflict.
- Research entry points refuse an operational signing key, a seed used as a secret, financial-state mutation, and activation.
- Anomalies are stored and reviewed only as `investigation-lead`. A review that says `fraud` is rejected.

## Explicit non-goals

A valid signature is not legal authority, truth, or completeness. Ledger membership is not proof that every real-world transaction was recorded. An encoded budget comparison is not proof of statutory compliance. A committed set would not, even if a zero-knowledge proof were later added, prove that uncommitted transactions exist. No such proof is implemented.

Equivocation detection assumes someone retains an earlier signed root and compares it with a later view. A witness that signs whatever root it is given, or a host that can rewrite every copy, is outside that assumption. No independent second machine was deployed.

## Out of scope for this tree

Network exposure beyond loopback, production key ceremony, hardware security modules, a production-network chain anchor, real funds, and protection from a malicious operating-system administrator. The local Anvil experiment in ADR 0004 is disposable and is not that production anchor.
