# Architecture

Verifiable Fiscal Ledger (VFL) is a standalone Node application. It records what a publisher reported, what this process observed, what a signature binds, what an abstract proof covers, and what a reconciliation compared. Those labels are not interchangeable.

## Profiles

Observer mode reads public files and HTTP responses. It stores the response bytes when the publication check allows it, then normalizes supported fields. It does not post journals into a government system, and it does not invent a balanced journal from an aggregate.

Native mode is the in-memory Harbor City profile: a fictional municipality, ephemeral keys, double-entry journals, and simulated settlement. The settlement object says `simulated: true` and `no funds were transmitted`.

PostgreSQL is a separate persistence qualification for signed journals. The public HTTP process does not open the database and does not load a signing key. Harbor journals shown in the browser are not the rows in `vfl-postgres`.

## Modules

| Module | Responsibility |
| --- | --- |
| `src/money.ts`, `src/canonical.ts`, `src/domain.ts` | Exact amounts, canonical documents, versioned record kinds |
| `src/accounting.ts`, `src/authority.ts`, `src/native.ts`, `src/harbor.ts` | Journals, separation of duties, synthetic institution |
| `src/ingest.ts`, `src/evidence.ts` | Source literals, observations, publication class |
| `src/graph.ts`, `src/reconcile.ts` | Classified relationships and comparisons |
| `src/merkle.ts`, `src/sign.ts`, `src/ledger.ts`, `src/witness.ts` | Commitments, append-only roots, witness checks |
| `src/pg-ledger.ts`, `db/` | Transactional journal, idempotency row, and leaf |
| `src/public-server.ts`, `src/render.ts` | Loopback HTML and JSON reads |
| `verifier/vfl_verify.py` | Second implementation of bundle checks |
| `formal/` | Abstract Lean model. `refinesImplementation` is false |
| `src/research.ts`, `src/research-pq.ts` | Governed experiments. They are not activated in ordinary verification |

Ordinary operation does not need a blockchain, a GPU, an AI service, or the Riemann research tree.

## What was evaluated and not adopted

Next.js, React, and Tailwind were not used. The public surface is server-rendered HTML. Rust and WASM were not shipped. SQLite was not shipped, and no SQLite equivalence is claimed. A blockchain adapter was not started: this workstation had no local chain client and no cached chain image. A file was not invented to stand in for a chain. Privacy-preserving proof systems were not implemented.

## Deployment

`docker-compose.yml` names a PostgreSQL 16 container `vfl-postgres` and publishes `127.0.0.1:5436` only. The password is required from the environment and is not in the file. The qualification that passed used `docker run` with that image, name, and bind. The compose file itself was not the process that ran the tests.

The trust boundary is this shared host. A Docker administrator and the kernel can see container environment variables. That is not a separate-machine deployment.
