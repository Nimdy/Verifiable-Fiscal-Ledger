# Phase IV engineering closure

Date of the recorded commands: 2026-12-03.

This is scoped local engineering closure for the product that is in this repository. It is not nationwide coverage, government adoption, an external audit, or a production security certification. `formal/claims.json` keeps `refinesImplementation` false. Feature classifications are in `docs/engineering/FEATURE_MATRIX.json`. The earlier record in `docs/engineering/CLOSURE.md` stays the Phase I–III history.

Nothing in this phase was pushed, tagged, or released. No payment was sent. The voting repository and the Studio repository were not modified.

## 1. Actual working capabilities

The local application stores exact money, canonical records, append-only leaves, and domain-separated ed25519 checkpoints. A public reader on `127.0.0.1:8890` opens PostgreSQL only as `vfl_reader`. It refuses a signing key and a writer URL. `chainRequired` is false. Ordinary exploration does not need a chain node or the research lab.

Demonstrated in this phase:

- Admission of completed ingestion batches, with evidence checks, canonical commitments, consistency against the previous signed prefix, a signer that does not also witness, durable publication, and resume after an interruption between signing and witnessing.
- Six successive witnessed checkpoints over the operational suffix. The retained 44,511-leaf checkpoint was not replaced and was not given a witness row.
- Continuous synchronization behavior on a disposable database: schedule gating, unchanged responses, new and revised records, withdrawals, interrupted retrieval, failed imports, schema drift, duplicate execution, service restart, database restart, and restore. A failed run does not advance the cursor or delete facts.
- Budget classes for the stored Sanford and Seminole printed lines, with the original location kept and no invented budget-to-actual join.
- Table 5 mapping disposition. Historical discrepancy rows were not rewritten.
- Controlled reader restart, health identity, and a post-admission backup that restored 52,309 facts and 52,309 leaves into a disposable database.
- Browser acceptance of the PostgreSQL-backed workspaces at 1280×800 and 390×844.

`npm test` passed 32 tests. `npm run test:formal`, `npm run test:python`, and `npm run test:pg` passed. `test:pg` used `vfl-disposable-pg-test` on `127.0.0.1:5437` and did not open `vfl-postgres`. `qualify:phase2` was not re-run. It refuses to destroy the operational container, and the operational dataset was already populated.

## 2. Supported financial sources and coverage

The operational database, after admission, holds 52,309 facts and 52,309 leaves. The independent restore counted:

| Jurisdiction | Facts |
| --- | ---: |
| us-federal | 36,494 |
| us-fl-seminole-county | 9,982 |
| us-fl-sanford | 5,831 |
| qualification-fixture | 2 |

Federal coverage in this database is the bounded Monthly Treasury Statement extracts already stored for tables 1, 2, 4, 5, 6, and 9, the frozen USAspending qualification set, and the two-date debt sample from earlier phases. Tables 4 and 5 stay disabled in `config/sync-schedules.json` so a capped refetch cannot replace stored receipts. The latest stored statement date remains 2026-10-31. Parent lines are not added to child lines. Monthly figures are not added to fiscal-year-to-date figures.

Sanford and Seminole County facts come from the four EDR workbooks plus the printed budget tokens whose PDF bytes were hashed and left outside git. Sanford FY2026 and FY2027 dollar lines use `adopted-budget`. The Seminole FY26 file is tentative and is not labeled adopted. Millage, parenthetical source totals, and millions figures stay in the printed form and are not stored as exact cents.

Audited financial-statement lines and procurement line items are externally blocked. The probed landing pages were HTML or HTTP 404. No line was invented from those responses. LogerX stayed a coverage note. The USAspending freeze was not expanded. Obligations are not labeled payments.

## 3. Checkpoint and witness assurance

The retained checkpoint still covers 44,511 leaves. Its root is `62b4f24a49edc59902893e033295048adfeef522b6c58f031730a883a517d3ba`, id `cp62b4f24a49edc5990289`, domain `vfl-ledger-root-v1`. It has the Phase II local anchor and no witness row. That prefix matches the current log. The later leaves extend it.

`evidence/phase4/admission.json` records six published batches. Each was signed by a process that held the reader role and the signer key, then witnessed by a different process. The publisher did not receive the signer key. Signer and witness public keys differ. Facts stayed 52,309.

| Admission | Leaves through | Root |
| --- | ---: | --- |
| a3f910d2ee7381b342ac763a0 | 46,172 | eaf9f0d4be3971ba0602141893052fe967fc55508aae51770b93513a8bce0b5a |
| a23377091670d1a681132927d | 52,272 | f022cafdece32639fba8ed49d0f1ca1ca9568318037596432311600c89f21dd0 |
| a7e4434ffe6701a6dd17088a4 | 52,280 | 3455f193fd9ffafa29c21ffb94bf8a21fc52be9593a4fd031f9f5ac31871235f |
| a55e41b7448b5e3f50c094884 | 52,283 | 9ca46403dfcc3680d696024305b5a3808a002f6cc726fc1be943bfea810d4845 |
| a25e89b8555584895efe277ce | 52,306 | 7b69f12ab1c0b8d3f9c3716a330866297e4b90b5fe440bee3656ecdf93f544b9 |
| af55e698e35189776da9d027f | 52,309 | 2c2630dda0de5996b0b1bebffc3440ad2c4f200ffed3986d3f46254c303bb947 |

The public reader reports signed-through 52,309, witnessed-through 52,309, and checkpoint count 7. Observed, committed, checkpoint-covered, witnessed, anchored, and reconciled are separate labels. The new roots were published without a chain. Anchoring those roots is deferred. The Phase II anchor still applies only to the retained root. A signature does not prove legal authority, truth, or completeness.

The operational Python bundle of all 52,309 leaves was not written. TypeScript `verifyHistory` ran inside each operational witness step. The Python verifier checked the disposable prefix bundle and the disposable sync extension.

## 4. Continuous monitoring results

`npm run qualify:phase4` ran on `vfl-disposable-phase4` at `127.0.0.1:5439` and did not open `vfl-postgres`. `evidence/phase4/isolated-qualification.json` has `ok` true. The disposable container and volume were removed afterward.

The sync dispositions on that run were `updated`, `unchanged`, `updated`, `failed`, `unavailable`, `failed`, `failed`, `updated`, `updated`, `updated`, `unchanged`. The cursor advanced only for updated and unchanged work. `cursorHeld` is true. A duplicate execution grew the fixture facts once and then returned unchanged. Twelve keys were withdrawn by a later complete snapshot. Change events were published 9, revenue-changed 2, revised 2, and withdrawn 12. Schema fingerprint `drift:unexpected_amt` was recorded. The disabled table-9 path stored 0 facts. Schedule gating was false before the interval and true after it.

The synthetic journal `phase4-journal` was created on ledger `phase4-synthetic`. The witnessed sync checkpoint covered 25 leaves. A database restart preserved the rows. Dump and restore reproduced 25 facts and 25 leaves. The public probe on that disposable database refused a signing key, the signer refused the writer role, and the witness refused the signer key. An unidentified revision string was rejected by the health identity check.

The operational database was not synchronized again in this phase. Live treasury resync stays implemented and unqualified against the populated database.

## 5. Reconciliation results

All 25 stored Table 5 periods are classified `mapping-defect`. Lines 5692 and 5693 are the pair whose independent exact sum reproduces published Total Outlays. The corrected reading is derived. It does not mutate the stored finding or the stored literals. The twelve historical discrepancy periods remain: 2024-10-31, 2024-11-30, 2025-03-31, 2025-05-31, 2025-07-31, 2025-09-30, 2025-11-30, 2026-01-31, 2026-03-31, 2026-05-31, 2026-07-31, and 2026-09-30. Comparisons in the reader are 113 matched and the remaining discrepancy rows, including the synthetic revision fixture. None of those rows is labeled fraud or corruption.

EDR workbook actuals and the PDF budget lines do not share an account-level key. The budget page states that gap. No transfer row and no fund-balance row was invented. No vendor payment was inferred from an aggregate.

## 6. Operational deployment evidence

`npx tsx scripts/reader-ctl.ts restart` replaces only a process on `127.0.0.1:8890` whose command line is this repository's `public-server.ts`. It sets `VFL_REVISION` from `git rev-parse HEAD`. `/api/health` reports `packageVersion` 0.1.0, `revisionSource` `VFL_REVISION`, `databaseRole` `reader`, `signerKeyLoaded` false, and `chainRequired` false. A listener that answers without that revision is not this build.

Before the Phase IV commit, health reported `9d3568a5ce6468d3105494ac1466e7fec256c3f2` because that was `HEAD`. The restart after this closure commit is what binds the running process to the committed source. The operational container `vfl-postgres` stayed on `127.0.0.1:5436` throughout. Voting ports were not signaled.

The post-admission dump is gitignored at `data/backups/vfl-operational-2026-12-03-after-admission.dump`. sha256 `948163e17035508af94823b04d98a106c91d33274b86e7b4113d496e266f2e98`, 34,142,711 bytes. The manifest `evidence/phase4/backup.json` records 52,309 facts, 52,309 leaves, 7 checkpoints, 6 witnesses, and 7,799 change events. `evidence/phase4/restore.json` records an independent restore of those fact and leaf counts into `vfl-disposable-restore` on `127.0.0.1:5438`, with `ok` true. That disposable container was removed. The earlier dumps were not replaced:

- `data/backups/vfl-operational-2026-12-03.dump`, sha256 `69e425971a7d82670573606563c5972d72d352908b9871f5aec760edfd9d66a4`, restores 44,511 facts.
- `data/backups/vfl-operational-2026-12-03-after-sync.dump`, sha256 `ac526f0fc500048633f6956a42745e2dbcd34c12b22d7f78fe2d06251da87bdf`, restores 52,309 facts and leaves and does not include the six new witnessed checkpoints.

## 7. Browser and visual acceptance

`node scripts/browser-phase4.mjs` exercised the PostgreSQL reader. It does not download the observer bundle. Desktop is 1280×800 and mobile is 390×844. The passing run is `evidence/phase4/browser-qualification.json`, with screenshots in `evidence/phase4/screenshots/`. Document overflow was 0. The desktop header is 207px. The mobile header is 102px and the nav scrolls horizontally. Nav targets are at least 44px. A skip link is present. Console page errors were none.

The first screenshots led with the synthetic Harbor ledger and, on reconciliation, gave the note column about 109px while the description columns took the width. The page order now leads with persistent public records, published budget documents, stored reconciliations, and the federal revenue and expenditure selections. The comparison tables use a fixed layout so the note column is about 365px and the table fits the desktop content width. Harbor remains on the page and is labeled synthetic. It is not added to the observer figures.

Checked figures include federal FY2027 individual income taxes `186,376,346,288.16 USD`, FY2025 total receipts `5,234,616,386,315.43 USD`, FY2025 total outlays `7,009,973,667,049.30 USD`, Sanford general-fund revenue `85,590,488.00 USD`, and the budget tokens named in the browser script. The verification page lists the unwitnessed 44,511-leaf prefix and the six witnessed prefixes. The retained observer-bundle link is counted and not fetched.

## 8. Security limitations

Queried grants on `vfl-postgres`, without recording a password:

- `vfl_reader` has `SELECT` only, including facts, leaves, checkpoints, witnesses, admissions, journals, and sync tables.
- `vfl_writer` has `INSERT` and `SELECT` on facts and leaves, and no `UPDATE` or `DELETE` on facts. It can update admissions and sync cursors. It has no `DELETE` grant on the listed tables.

The public process may open only `vfl_reader`. A URL user of `vfl` or `vfl_writer` is refused, as are `VFL_SIGNING_KEY` and `VFL_WRITER_URL`. Signer and witness keys, when created by admission, are mode `0600` files under `/tmp` and are not in git. Database URLs are mode `0600` files under `/tmp` and are not in git. Qualification evidence was checked for connection URLs before it was kept.

The disposable qualification rejected an unauthorized write, a signer using the writer role, a witness using the signer key, and a public process loading a signing key.

These checks are local. The witness process is a second process on this host, not a second organization. Credential files on this host are a trust boundary. There is no production certification, no external audit, and no claim that the bind address or the role split is a deployed government control.

## 9. Mathematical research results

`refinesImplementation` is false. Lean `lake build` passed for the abstract model, including `correction_restores`. That is not an implementation proof.

H-ZETA-ENTROPY remains unsupported and is not signature entropy. H-COMPRESS-1 remains a measured gzip comparison and is not a fiscal codec. H-PQ-CHECKPOINT remains measured and is not on the ordinary verification path. `npm test` rewrites that file's `elapsedMs`. The measurement committed with Phase III was restored and was not kept as a new result. Privacy-preserving financial proofs are not started. Post-quantum and Riemann-derived cryptography are not activated.

## 10. Remaining defects and future expansion

These items are the disposition. They are not a new roadmap.

- Live resynchronization of the operational treasury extracts was not run. The schedule and cursor code is implemented and was qualified on the disposable database.
- The six new checkpoint roots are not chain-anchored. The retained root still has the local Anvil anchor. `chainRequired` stays false.
- The witness is not a separate organization or a separate machine.
- Budget-to-actual comparison is not established. The documents do not share an account-level key.
- Audited statements and procurement lines remain blocked by the public pages that were actually fetched.
- Nationwide coverage, government adoption, external audit, and production certification are not claimed and are not prerequisites for this closure.
- SQLite, a Rust or WASM verifier, and a Next.js interface are not part of this product.
- The operational observer bundle of 52,309 leaves was not regenerated. The Phase II bundle hash was not replaced.
- A commit cannot contain its own hash. Health reports the revision only after a restart onto that commit.

## 11. Installation, operation, backup, and recovery

Install and ordinary tests, from this repository, with Node 22:

```bash
cd /home/nimda/projects/Verifiable-Fiscal-Ledger
npm install
npm test
npm run test:formal
npm run test:python
npm run test:pg
```

`npm test` does not need PostgreSQL, the network, or Lean. `test:formal` needs `~/.elan/bin/lake` and Lean 4.16.0. `test:python` needs `verifier/.venv` with `PyNaCl==1.5.0`. `test:pg` creates and removes only `vfl-disposable-pg-test`.

Serve the operational reader without printing the reader URL:

```bash
npx tsx scripts/reader-ctl.ts restart
curl -sS http://127.0.0.1:8890/api/health
curl -sS http://127.0.0.1:8890/api/continuity
```

Health `revision` must equal `git rev-parse HEAD`. `databaseRole` must be `reader` and `signerKeyLoaded` must be false. Stop with `npx tsx scripts/reader-ctl.ts stop`. Do not signal an unrelated process on another port.

Admission, only when a signed contiguous suffix is actually unsigned:

```bash
npm run migrate:operational
npm run admit:suffix
```

Do not run admission merely to re-sign rows that already have a witnessed prefix. Keys stay in `/tmp/vfl-observer-signer.key` and `/tmp/vfl-observer-witness.key`.

Backups already taken are the three dumps named in section 6. Do not overwrite them. A later admission dump is a new filename. Restore the post-admission manifest into the disposable database:

```bash
npm run restore:check -- --manifest evidence/phase4/backup.json --evidence evidence/phase4/restore.json
```

`npm run restore:check` without arguments stays pinned to the pre-sync dump. Either restore fails if `vfl-postgres` is not still running, and it removes only `vfl-disposable-restore`. `npm run qualify:phase4` uses port 5439 and refuses the operational container name. `npm run qualify:phase2` is not a refresh of the populated database.

Docker on this host is `/mnt/c/Program Files/Docker/Docker/resources/bin/docker.exe`. The operational container name is exactly `vfl-postgres`, bound to `127.0.0.1:5436`. Do not use port 5433. Do not remove that container to qualify a change.

## 12. Local commit history and working-tree status

Local `main` before the Phase IV commit:

- `364eb09` Add the fiscal ledger, ingestion, and local qualification tests.
- `c63adfc` Record the architecture, donor limits, and qualification evidence.
- `6c6b96e` Persist observer facts and connect the public reader.
- `14887d1` Record the Phase II qualification and the limits that remain.
- `9d3568a` Record Phase III continuity, backups, and the limits that remain.

There is no remote. The Phase IV implementation commit is `2d3bf9cc2635ac19c08c8334c09220a900077936` (`2d3bf9c`, "Record Phase IV admission, and the limits that remain."). It adds this file, the admission workflow, the Phase IV tests, `docs/engineering/FEATURE_MATRIX.json`, the operator notes, and `evidence/phase4/`. This note records that hash and does not amend it. A commit cannot contain its own hash, so `/api/health` after `npx tsx scripts/reader-ctl.ts restart` reports the note commit, which is `git rev-parse HEAD`. The working tree after the note is clean apart from gitignored `data/`, `node_modules/`, and local secret files outside the repository.

`evidence/research/H-PQ-CHECKPOINT.json` was restored to the Phase III measurement before the commit. Dumps, PDF bytes, signer keys, database URLs, and `evidence/phase2/observer-bundle.json` are not in the commit.
