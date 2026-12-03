# Engineering closure record

Date of the recorded commands: 2026-12-03 (UTC timestamps from this host).

This file records scoped local evidence. It does not close the exit gate in the master directive as a finished public financial system. It is not an independent financial audit, a legal compliance certification, a government adoption, or a production security certification. `formal/claims.json` keeps `refinesImplementation` false.

## What the commands showed

- `npm test` passed: exact money, canonical JSON, journals, Merkle sizes 1–9, signatures, Harbor balances, source literals, spreadsheet literals, adversary rejections, research refusals, and the public server on an empty directory.
- A real ingest stored Treasury debt stocks for two dates, five USAspending award literals, the Census 2024 unit-response workbook, and two Florida HTML landing pages with zero invented facts. Coverage gaps are on the observations.
- The Python verifier accepted a fresh Harbor bundle and rejected a changed leaf without opening the database.
- Lean `lake build` succeeded for the abstract model and the checker rejected the `sorry`, `True`, and `1 = 2` fixtures.
- PostgreSQL 16 on `127.0.0.1:5436` committed journals atomically, replayed an identical key, rejected a conflicting payload, collapsed a concurrent duplicate, rolled back a released transaction, dropped a killed in-flight insert, survived a database restart, restored a dump, and enforced writer and reader grants.
- Chromium completed 47 browser steps, including every workspace at desktop and mobile widths, filters, a failed import, an empty data directory, source drill-down, inclusion checks, a review note, and evidence export.
- In-memory throughput for 1000 and 5000 synthetic journals was measured. Those counts are not a national-scale claim.

## Gaps recorded for that baseline

These bullets describe commits `364eb09` and `c63adfc`. Phase II, below, changes several of them. It does not certify the system.

- The public server's Harbor figures were the in-memory scenario and were not loaded from PostgreSQL.
- Florida CFO and EDR landing pages did not yield a bulk dataset. No facts were invented from those HTML responses.
- The Treasury and USAspending imports in that ingest were samples. A successful page was not the whole dataset.
- OCDS 1.1 was pinned as a vocabulary. Releases were not mapped.
- No blockchain anchor, no zero-knowledge financial proof, no Rust or WASM verifier, no SQLite mode, and no Next.js interface were in that tree.
- Hybrid ML-DSA checkpoints were measured (1952-byte public key, 3309-byte signature) and were not activated. The elapsed time is the value in `evidence/research/H-PQ-CHECKPOINT.json`.
- H-ZETA-ENTROPY is unsupported. Gzip was smaller on one 30-times-repeated fixture (2190 bytes to 103 bytes) and that result is not a fiscal codec.
- The trust boundary is this shared host. No separate-machine witness was deployed.
- The voting repository and the Studio repository were not modified. Their code was not vendored.

## Phase II local qualification

`scripts/qualify-phase2.ts` passed with 46 findings and 0 failures at 2026-12-03T03:23:33.393Z. The report is `evidence/phase2/qualification.json`. This is scoped local evidence. It is not an audit, a legal finding, or a certification. `formal/claims.json` still has `refinesImplementation` false.

What that command showed:

- A clean PostgreSQL 16 container `vfl-postgres` on `127.0.0.1:5436` rejected fact updates, fact deletes, anchor-root updates, and review inserts for the least-privilege roles. The writer can insert facts and update anchor status. The public process opens only `vfl_reader` and refuses a signing key.
- Monthly Treasury Statement tables 1, 4, 5, and 9 for FY2025, FY2026, and the available FY2027 months were fetched inside that filter. The reader shows statement date 2026-10-31 and FYTD net individual income taxes `186,376,346,288.16` USD on the parent line. Monthly and fiscal-year-to-date series are not added. Parent and child lines are not added. The millions-versus-dollars narrative conflict is recorded and the literals are not rescaled.
- The frozen USAspending set stored 25 Treasury FY2025 contract obligations, 121 obligation transactions, 31 deobligation transactions, and the outlay fields the API actually returned. Empty subawards and null outlays were not invented. Obligations are not labeled payments. Federal-account totals are not edges to those awards. Pooled receipt-to-award edges: 0.
- Seminole County (9,956 facts) and Sanford (5,820 facts) come from the four official EDR workbooks for sheets 2022–2025. The 2024 Seminole general-fund Ad Valorem literal is stored and was opened by fact id in Chromium. LogerX stayed an HTML coverage note. The probed Sanford financial-services URL returned HTTP 404. No adopted-budget edge was created.
- Follow the Money is server-rendered HTML at `/flows` and `/revenue`. Desktop 1280×800 and mobile 390×844 screenshots are in `evidence/browser/`. Tap height on the checked control was 44. The overview still shows Harbor `4500.00` USD and says those amounts are not added together.
- The Python verifier checked the observer bundle without opening the database. The bundle is gitignored because it is 118,061,667 bytes. The committed sidecar is `evidence/phase2/observer-bundle.sha256`.
- Dump and restore counts were 44,511 and 44,511. After a database restart and a new public process, the federal receipt line and journals `op-browser-1`, `op-browser-2`, and `op-browser-3` were still visible. `op-browser-2` is the duplicate-payment investigation lead. The page says that lead is not a finding of fraud.
- Local Anvil chain id 845845 accepted one checkpoint, rejected a bad root, recorded a duplicate, and dropped a later transaction on `evm_revert` while the original input remained. Anvil was then stopped. Reads continued. The chain is not load-bearing.
- A second import was all duplicates. Table 4 page 1 matched the stored first-page hash. One synthetic revision fixture changed `10.00` to `10.50` and is labeled a fixture. Twelve Table 5 comparisons record that on-budget plus off-budget differs from published Total Outlays. Those rows are discrepancies, not fraud findings.

## Phase III local qualification

This section records what the local tree did after commits `6c6b96e` and `14887d1`. It is scoped evidence. It is not an audit, a legal finding, a government adoption, nationwide completeness, or a production security certification. `refinesImplementation` stays false.

- Qualification no longer removes `vfl-postgres`. `npm run test:pg` passed against `vfl-disposable-pg-test` on `127.0.0.1:5437`. The pre-sync custom dump `data/backups/vfl-operational-2026-12-03.dump` is gitignored. Its sha256 is `69e425971a7d82670573606563c5972d72d352908b9871f5aec760edfd9d66a4` and its length is 9,946,968 bytes. `npm run restore:check` restored 44,511 facts into `vfl-disposable-restore` and left `vfl-postgres` running. See `evidence/phase3/restore-qualification.json`. A later read-only dump, `data/backups/vfl-operational-2026-12-03-after-sync.dump`, is also gitignored. Its sha256 is `ac526f0fc500048633f6956a42745e2dbcd34c12b22d7f78fe2d06251da87bdf` and its length is 34,136,584 bytes. Restoring that file into the same disposable database reproduced 52,309 facts and 52,309 leaves. It does not replace the earlier dump. See `evidence/phase3/after-sync-backup.json` and `evidence/phase3/after-sync-restore.json`.
- After migration `004_continuity.sql`, the retained checkpoint of 44,511 leaves still matches root `62b4f24a49edc59902893e033295048adfeef522b6c58f031730a883a517d3ba`. Manual sync stored Monthly Treasury Statement tables 2 and 6. A second sync of those sources was `unchanged`. Facts and leaves were then 52,272. Tables 4 and 5 stayed disabled so a capped refetch could not replace stored receipts. No fact was deleted.
- The twelve stored Table 5 discrepancies were investigated for all 25 stored periods. Each period is classified `mapping-defect`: two published lines share the names Total On-Budget and Total Off-Budget, and lines 5692 and 5693 are the pair that reproduces published Total Outlays. The independent minor-unit sum agrees. Stored comparison rows were not rewritten. The classification is not a fraud finding. See `evidence/phase3/table5-investigation.json`.
- Printed budget lines were admitted only where the PDF text contained the token. Sanford FY2026 and FY2027 use `adopted-budget` for dollar lines. Millage stays out of USD. `$228.9 million` stays estimated millions and `$49.3 million` stays reported millions. The Seminole FY26 file is tentative and is not labeled `adopted-budget`. Parenthetical General Fund source totals stay parenthetical. A second import was `unchanged`. No budget-to-actual edge and no vendor payment were created. See `evidence/phase3/budget-import.json`.
- Florida Auditor General, Florida CFO reports, FACTS, and LogerX returned HTML and were not parsed into facts. The probed Sanford and Seminole finance URLs returned HTTP 404. Audited-statement lines and procurement line items remain a gap.
- The public reader on `127.0.0.1:8890` was opened as `vfl_reader` with no signing key and `chainRequired` false. Chromium exercised federal receipts and outlays, Sanford and Seminole pages, budgets, awards, reconciliation, investigation, monitoring, changes, verification, and source coverage at 1280×800 and 390×844. That run is `evidence/phase3/browser-qualification.json`. It is separate from the file-mode campaign in commit `14887d1`. After `docker restart vfl-postgres` and a new public process, the same budget figures and the checkpoint prefix were still present. Leaf count 52,309. See `evidence/phase3/restart-qualification.json`.
- `npm run test:formal` passed, including `Vfl.correction_restores`. That is a named abstract check, not an implementation refinement. Post-quantum and Riemann-derived cryptography stay unactivated. The optional anchor still does not prove publisher completeness or correctness.

## What remains outside Phase II

- USAspending beyond the frozen 25-award qualification, Debt to the Penny beyond the two-date sample, and MTS tables other than the bounded extracts of tables 1, 2, 4, 5, 6, and 9. Tables 2 and 6 are not a full historical extract of every financing line.
- Table 5 program lines below sequence level 1. They were counted and not stored.
- Audited financial statements, procurement line items, and vendor-level local disbursements. Phase III stored only the printed budget tokens named in `evidence/phase3/budget-import.json`. LogerX stayed an HTML coverage note. No access control was bypassed.
- A production chain, a second-machine witness, zero-knowledge financial proofs, Rust or WASM verifiers, SQLite, and Next.js.
- An implementation refinement proof. `refinesImplementation` stays false.
- Any claim that a discrepancy, an investigation lead, or a signature is fraud, corruption, legal authority, or completeness.

## Research dispositions

| Hypothesis | Disposition | Activated |
| --- | --- | --- |
| H-ZETA-ENTROPY | unsupported | false |
| H-COMPRESS-1 | measured | false |
| H-PQ-CHECKPOINT | measured | false |
| Privacy-preserving financial proofs | not-started | false |
| Chain anchoring | local Anvil experiment, not load-bearing | false |

## Phase IV

The Phase IV record is `docs/engineering/PHASE4_CLOSURE.md`. The feature classifications are `docs/engineering/FEATURE_MATRIX.json`. `refinesImplementation` stays false. That record is scoped local engineering closure. It is not nationwide coverage, government adoption, an external audit, or a production certification.
