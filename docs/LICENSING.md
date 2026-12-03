# Licensing recommendation

No license is applied. `package.json` remains `UNLICENSED`. The Apache-2.0 text and a NOTICE are prepared in `release/pending-apache-2.0/` and stay there until the owner approves them. The license text is unmodified. Product limits are not license conditions.

## Recommendation

Adopt **Apache License 2.0** for the fiscal application code if the owner wants a public license with an explicit patent grant and a requirement to state changes. Adopt **MIT** if the owner wants the shortest well-known grant and accepts a weaker patent story.

Either choice should ship with a `NOTICE` that says:

- The software does not certify a government and does not establish fraud.
- Digital records here are not a budget-to-actual audit.
- Harbor City is synthetic.
- Dependency notices for MIT and Apache packages must be kept.

Do not use a Creative Commons license for the code. CC-BY is a poor fit for software patents and for the trademark in "ZeroBandwidth".

## What a license would not cover

- The operational database dumps and private keys. They stay unpublished.
- Florida budget PDFs. They are not in this repository as redistributable release files. Extracted lines that came from public budget documents can be described with their source. Confirm the county and city terms before publishing the PDFs themselves.
- United States Treasury Fiscal Data and USAspending records are United States government works. Credit the source. Do not imply Treasury endorsement.
- The 118 MB observer bundle is a generated artifact. Publish it only after a review that it contains no credentials.

## Dependencies observed from direct package manifests

| Package | License named by the package |
| --- | --- |
| `@noble/curves`, `@noble/hashes`, `@noble/post-quantum` | MIT |
| `pg` | MIT |
| `typescript`, `@types/node`, `@types/pg` | MIT or Apache-2.0 depending on the package |

Re-check `node_modules` before publication. Transitive packages can differ. Python `verifier/requirements.txt` and the Lean toolchain have their own terms. The Lean mathlib or toolchain cache must not be vendored accidentally.

## Voting application

The voting repository has no `LICENSE` file. Its Rust crates are marked `UNLICENSED` and its npm packages are private. Choose one license family for both applications if they are presented together, so a contributor is not guessing which grant applies. The recommendation above is the same for the voting TypeScript, with an additional `NOTICE` that the system is not for binding government elections.
