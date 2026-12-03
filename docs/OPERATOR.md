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

The process binds `127.0.0.1` and port `VFL_PORT` or 8890. `VFL_DATA` defaults to `data`. If `VFL_SIGNING_KEY` is set, the process exits. It does not connect to PostgreSQL even when `VFL_DATABASE_URL` is present. Health is `GET /api/health`.

Do not point this server at `127.0.0.1:5433` or any voting-platform port. The fiscal database port is `127.0.0.1:5436`, container name `vfl-postgres`.

## Ingest

```bash
npm run ingest:treasury
```

This fetches the Treasury page, a five-row USAspending sample, the Census unit-response workbook, and the two Florida landing pages. It writes `data/` (gitignored) and `evidence/public-sources/`.

## Other gates

```bash
npm run test:pg
npm run test:formal
npm run test:python
npx tsx scripts/bench.ts
node scripts/browser-campaign.mjs
```

`test:pg` deletes and recreates a container named exactly `vfl-postgres`, writes a mode `0600` password file at `/tmp/vfl-pg.env`, and does not print the password. The Docker administrator can still see the container environment.

`test:python` expects `verifier/.venv` with `PyNaCl==1.5.0` from `verifier/requirements.txt`. Create it with `python3 -m venv verifier/.venv && verifier/.venv/bin/pip install -r verifier/requirements.txt`. This virtualenv is not the voting verifier.

The browser campaign uses the Chromium binary at `~/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome` and `playwright-core` at `/tmp/vvp-pw/node_modules/playwright-core`. It binds ephemeral loopback ports. It does not use 5174 or 8787.

## Database profile

`docker-compose.yml` is the documented PostgreSQL profile. Set `POSTGRES_PASSWORD` in the environment. Do not commit it. The passing qualification used `docker run` rather than Compose. Writer and reader roles are created by the test, not by the SQL files. The public server is not a client of this database.

## Stop

Stop the fiscal server you started. Do not stop unrelated voting-platform processes. To remove only the fiscal database container after a local lab: `docker rm -f vfl-postgres`.
