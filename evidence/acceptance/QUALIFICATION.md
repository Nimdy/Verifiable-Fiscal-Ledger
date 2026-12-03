# Fiscal ledger product qualification

Date: 2026-12-03. Baseline: `2774c98164c907e2734fe4bfa9a88adc2a52478b`. Product acceptance is `72a2a5957d0189dd5ed0bfae1879b7b475c90842`. The commit that records this hash is its child. After `npm run reader:ctl -- restart`, `GET /api/health` must equal `git rev-parse HEAD`. This file cannot contain that child's hash.

The machine-readable inventory is `evidence/acceptance/matrix.json`.

The operational dataset was not modified. Continuity remains 52,309 facts, 52,309 leaves, 7 checkpoints, and 6 witnesses. `prefixMatches` is true. `signedThrough` and `witnessedThrough` are 52,309. The retained checkpoint is still size 44,511, root `62b4f24a49edc59902893e033295048adfeef522b6c58f031730a883a517d3ba`, and it is the only prefix with a confirmed local anchor.

## Counts

| Result | Count |
| --- | ---: |
| Inventoried capabilities | 64 |
| Tested | 58 |
| Passed | 52 |
| Passed with an explicit limitation | 6 |
| Failed | 0 |
| Untested | 0 |
| Deferred | 4 |
| Externally blocked | 1 |
| Research only | 1 |

`scripts/bench.ts` was re-run. 1,000 journals took 53 ms and 5,000 took 180 ms, against the prior 48 ms and 176 ms. Root bytes and inclusion nodes did not change. That is timing noise. It is not a PostgreSQL or national-capacity result.

Deferred, and not complete: account-level budget-to-actual comparison, a live Treasury resync of this database, chain anchors for the six newer roots, and a witness on a separate machine.

Externally blocked, and not complete: audited financial statements, procurement line items, a nationwide corpus, government adoption, an external audit, and production certification. `docs/engineering/FEATURE_MATRIX.json` is unchanged on those rows.

Research only, and not activated: post-quantum checkpoints, zeta entropy, compression as an assurance method, and privacy proofs. `refinesImplementation` is false.

## Defects

An independent review of the first acceptance edits found five misleading statements. All five were reproduced and corrected:

- Public leaf inclusion hashed the same leaves it proved, so any in-range index passed. The check now uses the smallest stored checkpoint that covers the index. Leaf 0 reaches retained root `62b4f24a…` at size 44,511. Leaf 50,000 reaches the signed prefix of 52,272. Leaf 999,999 is not in the loaded log of 52,309. The page says a root hashed from the same leaves is not a signature.
- `/api/lab` returned file names while the link said the JSON was the same dispositions. The JSON now includes hypothesis, disposition, activation, and note. All three hypotheses stay not activated.
- `/reconciliation?review=recorded` announced a note when the process had stored none. The banner appears only after a real note. A bare query on a fresh process does not claim one. A fraud determination is still rejected. Notes are process-local.
- The corrected-mapping caption said "each stored period" while rendering 12 rows. It now renders all 25 stored mapping periods, and the caption says so.
- Any stored `us-fl-` id printed both Sanford and Seminole. The page lists only stored ids. `qualification-fixture` is a fixture. Harbor City is synthetic and not a government record. File mode still says Florida is not imported.

Also corrected earlier in this acceptance, and retested: the two inclusion buttons are distinct, the investigation note is not repeated on every row, the lab page shows the recorded dispositions, and the compact navigation starts at 900px. The leaf result now sits with its form, above the hash list, so a phone shows the answer. Investigation totals are grouped as USD for reading. The stored literals are unchanged. The historical note still quotes the ungrouped exact sum.

## Figure to evidence

- Sanford general-fund total revenues `85,590,488.00 USD` open a fact whose source is `sanford-fy2026.pdf` page 71. The fact page is not Harbor.
- Sanford general-fund total expenditures are `75,186,717.00 USD` when `role=total`.
- Federal individual income tax on 2026-10-31 is `186,376,346,288.16`. FY2025-09-30 Total Receipts are `5,234,616,386,315.43 USD`. FY2025-09-30 Total Outlays are `7,009,973,667,049.30 USD`.
- Budgets state that EDR actuals and the PDF lines do not share an account-level key, that millage is not dollars, and that a tentative column is not an adopted budget.
- Award `CONT_AWD_TIRWR18P00020_2050_-NONE-_-NONE-` says no vendor payment was invented.
- Change rows link the prior and later facts.
- Monitoring alerts name a rule and say they are not findings. They do not link a fact id. That limitation remains.

## Visual evidence

Seventeen routes were captured at 1920×1080, 1440×900, 1280×800, 768×1024, and 390×844 under `evidence/acceptance/screenshots/`. Corrected states include `1440x900-public-leaf-stored.png`, `390x844-public-leaf-stored.png`, `1440x900-jurisdictions-stored.png`, `390x844-jurisdictions-stored.png`, `1440x900-investigation-all-periods.png`, and `1440x900-lab-dispositions.png`.

At 768 and 390 the header is 102px and the navigation is one scrolling row. At 1440 the header is 156px. At 1280 the full labels use three rows because the compact scroller starts at 900px. Phone tables scroll horizontally. Page overflow is not hidden by clipping the body.

## Gates after the fixes

- `npm test`: 33 passed. The H-PQ elapsed change was reverted.
- `npm run test:python`: 2 passed. A bad leaf and a bad anchor are rejected. The observer bundle was not regenerated.
- `npm run test:formal`: 1 passed. The Lean model is abstract.
- `npm run test:pg`: 1 passed on disposable `vfl-disposable-pg-test` at `127.0.0.1:5437`. The test removed that container. It did not open `vfl-postgres`.
- `node scripts/browser-campaign.mjs`: 47 steps passed on ephemeral file-mode servers.

`scripts/bench.ts` was not re-run.

## Security and privacy

The public process binds `127.0.0.1:8890`, role `reader`, `signerKeyLoaded` false, and `chainRequired` false. It refuses a signing key and a writer URL. Review notes are not written to PostgreSQL. Harbor is labeled synthetic. The retained prefix has no independent witness. The six later prefixes are witnessed on this machine and are not anchored. An anchor does not establish that the publisher accounts are complete.

## Performance

`npx tsx scripts/bench.ts` wrote `evidence/benchmarks/in-memory.json`. 1,000 journals took 53 ms and 5,000 took 180 ms. The prior file recorded 48 ms and 176 ms. Root bytes stayed 32. Inclusion nodes stayed 8 and 7. That timing difference is not a product regression. The benchmark does not open PostgreSQL.

## Launch

The database is container `vfl-postgres` on `127.0.0.1:5436`. Do not use port 5433.

```bash
# VFL_READER_URL is the mode 0600 file /tmp/vfl-reader.url. Do not print it.
export VFL_READER_URL="$(cat /tmp/vfl-reader.url)"
export VFL_DATA=/tmp/vfl-public-empty
export VFL_PORT=8890
export VFL_REVISION="$(git rev-parse HEAD)"
npm run reader:ctl -- restart
```

Open `http://127.0.0.1:8890/`. `GET /api/health` must show that revision, `databaseRole` `reader`, and `signerKeyLoaded` false.

Do not run operational sync, `admit:suffix`, or `qualify:phase2` against this database. Do not overwrite the dumps in `data/backups/`. Do not fetch `/api/evidence?profile=observer` from a crawler. The verification page links to it. The Python verifier can check a bundle the operator already holds.

## What remains outside this qualification

Budget-to-actual joins, live resync, new-root anchors, a separate-machine witness, audited statements, procurement lines, nationwide coverage, adoption, external audit, and certification are not done. Research hypotheses are not activated. Signer authorization for the operational checkpoints is not established.

## Final reconciliation

Product implementation remains `72a2a5957d0189dd5ed0bfae1879b7b475c90842`. This reconciliation is a descendant of that commit. It does not expand the roadmap.

Record-specific monitoring alerts link the supporting facts, the source observation, and the comparison rule. The 2025-09-30 Table 5 alert links line 5691 Total Outlays, line 5692 Total On-Budget, and line 5693 Total Off-Budget, plus observation `7b2b294088ac2af0…` for `mts_table_5`. Coverage alerts link `/sources#dataset-…` and `/sources#coverage-…`. They do not pretend to be fact links.

`node scripts/browser-postgresql.mjs` passed 113 steps against `http://127.0.0.1:8890`. It did not post, sync, admit, or download the observer bundle. Continuity stayed 52,309 leaves, retained size 44,511, 7 checkpoints, and 6 witnesses.

Leaf 0: membership in the stored prefix of 44,511; the ed25519 signature verifies for ledger `observer-us`; no stored policy grants that signer `sign-checkpoint`; no witness is stored; the prefix is 44,511 of 52,309 loaded leaves. Leaf 50,000: membership in the prefix of 52,272; the signature verifies; the witness signature verifies and the witness key differs from the signer; no stored policy grants `witness-checkpoint`. Leaf 999,999 is outside the loaded log. These are separate statements. Authorization is not marked passed.

Screenshots at 1920×1080, 1440×900, 1280×800, 768×1024, and 390×844 were inspected, including the new `reconcile-*` captures. No new material layout defect was found. At 1280 the navigation still wraps to three rows. Phone navigation scrolls. Tables scroll inside the page.

`npm test` passed 35 tests. `evidence/research/H-PQ-CHECKPOINT.json` was restored after the suite. `test:pg`, `test:python`, and `test:formal` were not re-run; those paths were not edited.

The three operational dumps were not overwritten. Their sha256 values remain `69e425971a7d82670573606563c5972d72d352908b9871f5aec760edfd9d66a4`, `ac526f0fc500048633f6956a42745e2dbcd34c12b22d7f78fe2d06251da87bdf`, and `948163e17035508af94823b04d98a106c91d33274b86e7b4113d496e266f2e98`.

Reconciliation commit: `5dd71b864c16b98f0c5c87ea83a1e97312a4d39f`. The commit that records this line is its child. After `npm run reader:ctl -- restart`, `/api/health` reports that child. It is not a new product revision. Product implementation remains `72a2a5957d0189dd5ed0bfae1879b7b475c90842`.
