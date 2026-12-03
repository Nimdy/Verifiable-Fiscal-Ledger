# Fiscal ledger product qualification

Date: 2026-12-03. Baseline: `2774c98164c907e2734fe4bfa9a88adc2a52478b`. Product acceptance is `72a2a5957d0189dd5ed0bfae1879b7b475c90842`. The commit that records this hash is its child. After `npm run reader:ctl -- restart`, `GET /api/health` must equal `git rev-parse HEAD`. This file cannot contain that child's hash.

The machine-readable inventory is `evidence/acceptance/matrix.json`.

The operational dataset was not modified. Continuity remains 52,309 facts, 52,309 leaves, 7 checkpoints, and 6 witnesses. `prefixMatches` is true. `signedThrough` and `witnessedThrough` are 52,309. The retained checkpoint is still size 44,511, root `62b4f24a49edc59902893e033295048adfeef522b6c58f031730a883a517d3ba`, and it is the only prefix with a confirmed local anchor.

## Counts

| Result | Count |
| --- | ---: |
| Inventoried capabilities | 63 |
| Tested | 56 |
| Passed | 51 |
| Passed with an explicit limitation | 5 |
| Failed | 0 |
| Untested | 1 |
| Deferred | 4 |
| Externally blocked | 1 |
| Research only | 1 |

The untested gate is `scripts/bench.ts`. It was not re-run. Page sizes were measured instead.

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

No new `bench.ts` number. Live HTML sizes on the reader: overview about 36 KB, Follow the Money about 59 KB, expenditures about 67 KB, investigation about 26 KB. `test:pg` took about 7 seconds, including disposable container startup.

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

Budget-to-actual joins, live resync, new-root anchors, a separate-machine witness, audited statements, procurement lines, nationwide coverage, adoption, external audit, and certification are not done. Research hypotheses are not activated. `scripts/bench.ts` was not re-run. Monitoring alerts do not link to a fact.
