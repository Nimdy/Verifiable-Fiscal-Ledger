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

The curated snapshot redistributes stored figures and citations. It does not include agency logos or the source PDFs.

| Source in the snapshot | What is included | Redistribution basis |
| --- | --- | --- |
| Treasury Fiscal Data, Monthly Treasury Statement tables 1, 2, 4, 5, 6, and 9 | Stored dollar literals and dataset notes | U.S. government work, 17 U.S.C. § 105. Fiscal Data permits copying and redistribution. Credit Fiscal Data. No endorsement. |
| USAspending award search | One stored obligation and its award identifier | U.S. government spending data published by the Treasury. Credit USAspending.gov. An obligation is not a payment. No contractor work product is included. |
| Sanford FY2026 adopted budget and Seminole County FY2026 tentative budget | Extracted printed figures and the public PDF URL | The PDF bytes are not in this repository. The figures are the stored literals. |
| Florida EDR Sanford and Seminole revenue and expenditure workbooks, and the Seminole FY2025 budget-amendment note | Extracted account codes and amounts. The same official workbooks are the tracked test fixtures under `test/fixtures/florida/` | Public records published by the Florida Office of Economic and Demographic Research. Account codes are not dollars. |

A stored Treasury source string contains a space before the table token. That is the stored citation. It was not rewritten for this page.

First-party code is not yet under a public license. The prepared Apache-2.0 text is in `release/pending-apache-2.0/` and is not applied.
