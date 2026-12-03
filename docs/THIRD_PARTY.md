# Third-party attribution

Direct dependencies from `package.json` and the licenses recorded in `package-lock.json` for the installed tree. This repository does not vendor `node_modules`. A binary distribution that includes those packages must keep their license texts.

| Package | License |
| --- | --- |
| `@noble/curves`, `@noble/hashes`, `@noble/post-quantum`, `@noble/ciphers` | MIT |
| `pg` and most of its tree | MIT |
| `pg-int8`, `split2` | ISC |
| `tsx`, `@types/node`, `@types/pg`, `esbuild` | MIT |
| `typescript` | Apache-2.0 |

No Rust crate is part of this repository. The Python verifier in `verifier/` lists its own requirements. Lean mathlib, if built locally, is not committed (`formal/.lake/` is gitignored).

United States government works and Florida public-record extracts are data, not code licenses. See `demo/public-snapshot/README.md`.

First-party code is not yet under a public license. The prepared Apache-2.0 text is in `release/pending-apache-2.0/` and is not applied.
