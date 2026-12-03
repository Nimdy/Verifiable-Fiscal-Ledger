# Execution ledger

Commands below were run in `/home/nimda/projects/Verifiable-Fiscal-Ledger` on this host. A line here means the command printed the stated result. It is not an external audit.

## Defects fixed before the passing gates

- Treasury `extractQuoted` also matched `meta.labels` and `meta.dataFormats` (`$10.20`). `exactFromDecimalLiteral` then threw `decimal literal is not canonical`. Facts are now taken from the `data` array only. A null or non-canonical cell becomes `unavailable` or `reported` instead of cents.
- `LOCK TABLE log_leaves IN EXCLUSIVE MODE` returned PostgreSQL `42501` for the insert-only writer. Appends use `pg_advisory_xact_lock(84215045)` inside the posting transaction.
- After `docker restart`, an idle pool client raised `terminating connection due to administrator command` and the test runner treated it as a failure even though the assertions had passed. Pools now ignore idle client errors. The following run passed.
- The Python verifier hashed Merkle digests twice and evaluated `fn & 1 == 0` with the wrong precedence. Both were corrected before the passing Python run.

## Passing commands

| Command | Observed result |
| --- | --- |
| `npm test` | 13 passed, 0 failed, about 320 ms, after the empty-directory server fixture and the favicon response |
| `npx tsx --test test/python-verify.test.ts` | `python verifier qualification passed` |
| `npx tsx --test test/formal.test.ts` | `formal qualification passed` in about 2.2 s. `refinesImplementation` remains false |
| `npx tsx --test test/pg.test.ts` | `postgres qualification passed`, including the `vfl_restore` notice that the database did not already exist |
| `npx tsx src/ingest-cli.ts` | `ingest finished 2026-12-03T02:04:06.364Z attempts=5` |
| `npx tsx scripts/bench.ts` | 1000 journals in 48 ms, 5000 journals in 176 ms, root length 32 bytes |
| `node scripts/browser-campaign.mjs` | `browser campaign passed steps=47` at 1280×800 and 390×844 |

OCDS schema pages for 1.1 and `latest` returned HTTP 200 `text/html` when requested on 2026-12-03. The baseline tree did not map releases. Phase II adds a partial projection for the frozen award set only.

## Not run for the baseline

No chain client was started for the baseline commits. Compose was not the runner for the PostgreSQL test. A second host was not installed. The full Debt to the Penny series (8445 rows) was not downloaded. Privacy-proof systems were not executed because they are not implemented.

## Phase II

`npx tsx scripts/qualify-phase2.ts` finished at 2026-12-03T03:23:33.393Z with 46 findings and 0 failures. It recorded 44,511 facts, 9,956 Seminole County facts, 5,820 Sanford facts, and 25 award obligations. PostgreSQL was restarted, the public reader reopened as `vfl_reader` with `signerKeyLoaded` false, `writerCredentialPresent` false, and `chainRequired` false, and a dump restored 44,511 rows into `vfl_restore`. The Python verifier accepted `evidence/phase2/observer-bundle.json` and rejected a bad anchor. That bundle is gitignored. Its sha256 is `2381574cfbb42dd783ce6d91a2e5977bc3f55ebb30068c99448b90f513943bb6` in `evidence/phase2/observer-bundle.sha256`. The file is 118,061,667 bytes.

The same run anchored root `62b4f24a49edc59902893e033295048adfeef522b6c58f031730a883a517d3ba` on local chain id 845845, then stopped Anvil. Reads still returned the facts. Chromium opened the federal receipt page and a Seminole fact at 1280×800 and 390×844. Screenshots are `evidence/browser/phase2-desktop.png` and `evidence/browser/phase2-mobile.png`.

`npm test` remains the offline gate. It includes `test/phase2.test.ts` and does not open PostgreSQL, the network, or Lean. A later run of that command passed 21 tests. `node scripts/browser-campaign.mjs` passed 47 file-mode steps with no reader URL. Health in that mode kept `databaseOpenedByPublicProcess` false. `npm run test:formal` still requires `refinesImplementation` false. Lean statements include `Vfl.monthly_not_fytd` and `Vfl.transfer_conserves`. Those named checks are not a refinement proof.

## Phase III

The operational container stayed up. A disposable restore reproduced the 44,511-fact dump, and a later reader restart after `docker restart vfl-postgres` showed 52,309 leaves whose first 44,511 still match the retained root. Tables 2 and 6 were synchronized twice, the second time unchanged. The Table 5 duplicate labels are a mapping defect. Printed Sanford and Seminole budget tokens were admitted without turning millage, millions, or parentheses into exact cents. `node scripts/browser-phase3.mjs` checked the PostgreSQL-backed server. That is separate from the file-mode campaign. `npm run test:formal` also passed `Vfl.correction_restores`. The phase2 observer bundle was not regenerated and its sidecar hash was not replaced.
