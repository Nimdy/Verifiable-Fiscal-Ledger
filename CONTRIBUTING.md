# Contributing

This repository is local. Apache-2.0 text is prepared and is not applied. The copyright holder has not confirmed the notice. Do not open a public pull request, and do not send code under an assumed grant, until the owner applies the license and asks for contributions.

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
