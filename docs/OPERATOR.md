# Operator

Node 22 and npm are required. PostgreSQL qualification also needs Docker and the `postgres:16` image. Formal qualification needs `~/.elan/bin/lake` with the toolchain in `formal/lean-toolchain` (`leanprover/lean4:v4.16.0`). The Python verifier needs the virtualenv described below. Nothing here pushes to a remote or starts a payment.

## Install and ordinary tests

```bash
cd /home/nimda/projects/Verifiable-Fiscal-Ledger
npm install
npm test
```

`npm test` runs the unit, research, and server tests. It does not need PostgreSQL, the network, or Lean. It uses an empty temporary data directory for the HTTP checks.

## Public server

```bash
npm start
```

The process binds `127.0.0.1` and port `VFL_PORT` or 8890. `VFL_DATA` defaults to `data`. If `VFL_SIGNING_KEY` or `VFL_WRITER_URL` is set, the process exits. A `VFL_READER_URL` whose user is `vfl` or `vfl_writer` is also refused. With no reader URL, the process does not open PostgreSQL. Health is `GET /api/health`.

To serve the stored Follow the Money facts, an administrator first migrates, then places a `vfl_reader` URL in mode `0600` `/tmp/vfl-reader.url`. Export that file into `VFL_READER_URL` without printing it. Use an empty `VFL_DATA` directory when Harbor should stay the built-in scenario. The reader password is not in git. `chainRequired` stays false.

Do not point this server at `127.0.0.1:5433` or any voting-platform port. The fiscal database port is `127.0.0.1:5436`, container name `vfl-postgres`.

## Ingest

```bash
npm run ingest:treasury
```

This fetches the Treasury page, a five-row USAspending sample, the Census unit-response workbook, and the two Florida landing pages. It writes `data/` (gitignored) and `evidence/public-sources/`.

`npm run ingest:phase2` loads Monthly Treasury Statement tables, the frozen USAspending qualification set, and the four Florida EDR workbooks. It needs the writer role. `npm run qualify:phase2` now refuses to destroy the container named `vfl-postgres` and does not rewrite its password file. It is not the way to refresh a populated database. `npm run sync:once` fetches the enabled schedules in `config/sync-schedules.json`. A failed or incomplete sync does not delete facts. `npm run import:budgets` admits printed budget lines from local PDFs and leaves an unchanged observation on the same bytes. `npm run investigate:table5` is read-only.

The operator listens on `127.0.0.1:8891` when started with `npm run operator` and `VFL_WRITER_URL`. It does not migrate. The writer cannot create tables. A mode `0600` writer URL may live at `/tmp/vfl-writer.url`. The operator holds the synthetic journal keys. The public server does not.

## Other gates

```bash
npm run test:pg
npm run test:formal
npm run test:python
npx tsx scripts/bench.ts
node scripts/browser-campaign.mjs
```

`test:pg` creates and removes only a container whose name starts with `vfl-disposable-`. The current test container is `vfl-disposable-pg-test` on `127.0.0.1:5437`. It does not remove `vfl-postgres` and it does not write `/tmp/vfl-pg.env`. `npm run backup:operational` writes a new gitignored custom dump and refuses to overwrite an existing file. `npm run restore:check` restores the pre-sync dump into `vfl-disposable-restore` on `127.0.0.1:5438`, then removes that disposable container and volume. `npm run restore:check -- --manifest evidence/phase3/after-sync-backup.json` restores the later dump into that same disposable database. `npm run backup:phase4` writes `data/backups/vfl-operational-2026-12-03-after-admission.dump` and refuses to replace the earlier dumps. Restore that manifest with `npm run restore:check -- --manifest evidence/phase4/backup.json --evidence evidence/phase4/restore.json`. Either restore fails if `vfl-postgres` is not still running. Do not point either command at the operational database.

## Phase IV operation

`npm run migrate:operational` applies pending SQL, including admissions and witnesses, and checks that the smallest checkpoint still matches its leaf prefix. It does not delete facts. `npm run admit:suffix` signs each contiguous dataset after that checkpoint. The signer and the witness are separate processes. Keys, if missing, are created at mode `0600` under `/tmp/vfl-observer-signer.key` and `/tmp/vfl-observer-witness.key`. They are not committed. The publisher does not receive the signer key in its environment.

`npm run reader:ctl -- restart` replaces the public process on `127.0.0.1:8890` only when that process command line is this repository's `public-server.ts`. It sets `VFL_REVISION` from `git rev-parse HEAD`. `/api/health` reports that revision, `packageVersion`, `databaseRole`, and `signerKeyLoaded`. A listener without that revision is not the deployed build. `npm run qualify:phase4` uses `vfl-disposable-phase4` on `127.0.0.1:5439` and does not open `vfl-postgres`.

Ordinary exploration does not need a chain node or the research lab. `chainRequired` stays false.

`test:python` expects `verifier/.venv` with `PyNaCl==1.5.0` from `verifier/requirements.txt`. Create it with `python3 -m venv verifier/.venv && verifier/.venv/bin/pip install -r verifier/requirements.txt`. This virtualenv is not the voting verifier.

The browser campaign uses the Chromium binary at `~/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome` and `playwright-core` at `/tmp/vvp-pw/node_modules/playwright-core`. It binds ephemeral loopback ports. It does not use 5174 or 8787.

## Database profile

`docker-compose.yml` is the documented PostgreSQL profile. Set `POSTGRES_PASSWORD` in the environment. Do not commit it. The passing qualifications used `docker run` rather than Compose. Writer and reader roles are created by the test or by `qualify:phase2`, not by the SQL files. The public server may open only `vfl_reader`. The writer may insert facts and update anchor status. The writer may not update or delete facts. Grants are applied by the administrator, not by a `GRANT` in the committed SQL.

## Stop

Stop the fiscal server you started. Do not stop unrelated voting-platform processes. Do not run `docker rm` against `vfl-postgres` while it holds the operational dataset. A restart of that container is `docker restart vfl-postgres`. Disposable qualification containers use the `vfl-disposable-` prefix and are the only containers the tests remove.
