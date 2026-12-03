# Contributing

This repository is a public research preview under the Apache License, Version 2.0. Copyright 2026 SoloNerds LLC. The NOTICE is attribution and does not prohibit a field of use. The package stays private.

Pull requests are welcome at [Nimdy/Verifiable-Fiscal-Ledger](https://github.com/Nimdy/Verifiable-Fiscal-Ledger). Do not send a change that weakens a documented limit or that includes a secret.

## What helps

- A failing test that names the guarantee it protects.
- A documentation change that a first-time reader can check against the running page.
- A defect in the public pages: overflow, a missing name on a control, a sentence that treats a signature as authorization, or a synthetic figure presented as a government record.

## What to leave alone

- Do not rewrite `docs/engineering/` to hide an earlier limit.
- Do not insert `policy_keys` rows for historical checkpoints.
- Do not sync, admit, or overwrite the operational database as part of a documentation change.
- Do not put Riemann-derived cryptography or the post-quantum checkpoint profile on the public verification path.
- Do not claim `refinesImplementation`.

## Tests

`npm test` is the file-mode suite. `npm run test:pg` uses a disposable database whose name starts with `vfl-disposable-`. It must not open the operational server. Restore `evidence/research/H-PQ-CHECKPOINT.json` if the suite changes only its elapsed time.

## Secrets

Do not commit connection URLs, passwords, signing keys, witness keys, dumps, or the observer bundle.
