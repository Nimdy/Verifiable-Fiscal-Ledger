# Curated public snapshot

This directory is a reviewed extract of stored publisher facts. It is the fiscal research-preview demonstration of real public records. It is not the operational database.

`snapshot.json` is the record. `index.html` renders the same rows for a browser, including GitHub Pages. Harbor City is not in either file. File mode (`npm start` with no reader URL) still serves only the synthetic Harbor City ledger.

The export script is `scripts/export-public-snapshot.ts`. It reads `VFL_READER_URL`, refuses a writer URL and a signing key, and does not invent signatures. Re-running it needs the operator's reader credential and is not part of `npm test`.

United States Treasury and USAspending rows are United States government works. Credit Fiscal Data and USAspending.gov. Sanford and Seminole County lines are extracts. The source PDFs are not published from this repository. Account-code units are account numbers, not dollars.

The budget-gap sentence in the page is the stored limit: EDR workbook actuals and these PDF lines do not share an account-level key. No budget-to-actual comparison is established.

Checkpoint signatures in the JSON are the signatures already stored for `observer-us`. `policy_keys` still has no `sign-checkpoint` or `witness-checkpoint` grant for that ledger. Do not add one.
