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

OCDS schema pages for 1.1 and `latest` returned HTTP 200 `text/html` when requested on 2026-12-03. No mapper was built.

## Not run

No chain client was started. Compose was not the runner for the PostgreSQL test. A second host was not installed. The full Debt to the Penny series (8445 rows) was not downloaded. Privacy-proof systems were not executed because they are not implemented.
