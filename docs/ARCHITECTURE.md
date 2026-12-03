# Architecture

Verifiable Fiscal Ledger (VFL) is a standalone Node application. It records what a publisher reported, what this process observed, what a signature binds, what an abstract proof covers, and what a reconciliation compared. Those labels are not interchangeable.

## Profiles

Observer mode reads public files and HTTP responses. It stores the response bytes when the publication check allows it, then normalizes supported fields. It does not post journals into a government system, and it does not invent a balanced journal from an aggregate.

Native mode is the in-memory Harbor City profile: a fictional municipality, ephemeral keys, double-entry journals, and simulated settlement. The settlement object says `simulated: true` and `no funds were transmitted`.

PostgreSQL stores signed native journals and the observer facts behind Follow the Money. The public HTTP process does not load a signing key. It refuses `VFL_WRITER_URL` and a reader URL whose user is `vfl` or `vfl_writer`. With no `VFL_READER_URL`, it serves the in-memory Harbor scenario and any file snapshot, and health keeps `databaseOpenedByPublicProcess` false. When `VFL_READER_URL` names the `vfl_reader` role, the process loads stored facts at startup. Harbor journals shown in the browser are not the `operator-lab` rows.

## Modules

| Module | Responsibility |
| --- | --- |
| `src/money.ts`, `src/canonical.ts`, `src/domain.ts` | Exact amounts, canonical documents, versioned record kinds |
| `src/accounting.ts`, `src/authority.ts`, `src/native.ts`, `src/harbor.ts` | Journals, separation of duties, synthetic institution |
| `src/ingest.ts`, `src/evidence.ts` | Source literals, observations, publication class |
| `src/graph.ts`, `src/reconcile.ts` | Classified relationships and comparisons |
| `src/merkle.ts`, `src/sign.ts`, `src/ledger.ts`, `src/witness.ts` | Commitments, append-only roots, witness checks |
| `src/pg-ledger.ts`, `src/operations-db.ts`, `db/` | Transactional journals, observer facts, and least-privilege reads |
| `src/mts.ts`, `src/spend.ts`, `src/edr-workbook.ts`, `src/xlsx.ts`, `src/phase2-ingest.ts` | Monthly Treasury Statement, bounded USAspending, and Florida workbook facts |
| `src/semantics.ts`, `src/ocds.ts`, `src/explore-render.ts` | Series rules, a partial OCDS projection, and the Follow the Money HTML |
| `src/anchor.ts`, `src/operator-server.ts` | Optional local checkpoint anchor and the synthetic journal operator |
| `src/public-server.ts`, `src/render.ts` | Loopback HTML and JSON reads |
| `verifier/vfl_verify.py` | Second implementation of bundle checks |
| `formal/` | Abstract Lean model. `refinesImplementation` is false |
| `src/research.ts`, `src/research-pq.ts` | Governed experiments. They are not activated in ordinary verification |

Ordinary operation does not need a blockchain, a GPU, an AI service, or the Riemann research tree.

## What was evaluated and not adopted

Next.js, React, and Tailwind were not used. The public surface is server-rendered HTML, including Follow the Money. Rust and WASM were not shipped. SQLite was not shipped, and no SQLite equivalence is claimed. A local Anvil checkpoint experiment is recorded in ADR 0004. It is optional, and ordinary reads do not call it. Privacy-preserving proof systems were not implemented. Riemann-derived cryptography is not on the production path.

## Deployment

`docker-compose.yml` names a PostgreSQL 16 container `vfl-postgres` and publishes `127.0.0.1:5436` only. The password is required from the environment and is not in the file. The qualification that passed used `docker run` with that image, name, and bind. The compose file itself was not the process that ran the tests.

The trust boundary is this shared host. A Docker administrator and the kernel can see container environment variables. That is not a separate-machine deployment.
