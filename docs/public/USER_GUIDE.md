# User guide

Start at the home page. Four questions are the map.

## Where did public money come from?

Open **Revenue** or **Money**. Choose a government and a series. Federal fiscal-year-to-date receipts and monthly receipts are different series. Do not add them. Parent lines and child lines are not added.

The latest stored federal Total Receipts line is a publisher figure. Open the fact to see its source observation.

## Where was it reported as spent?

Open **Spending**, **Budgets**, or **Contracts**.

- An outlay is a reported total, not a payment to a named person, unless the source names that person.
- An award obligation is not a payment. Missing outlays were not invented.
- An adopted budget line, a tentative column, and a workbook actual are different. No budget-to-actual comparison is established, because the EDR workbook actuals and the PDF lines do not share an account-level key.

Harbor City sections are labeled synthetic. They are not government records and they are not added to the publisher figures.

## What evidence exists, and what is missing?

Open **Evidence**. Each observation has a dataset, a source URL, a content hash, and a retrieval time. Coverage notes say how many rows were fetched and how many were omitted. **Alerts** links a record-specific alert to the facts, the source, and the rule. A coverage alert links to the dataset and the coverage note. An alert is not a finding of fraud.

## Verify a record

Open **Verify**. Enter a leaf index.

- **Membership** says whether the index is inside a stored prefix.
- **Authenticity** says whether the ed25519 signature checks.
- **Ledger identity** says whether the checkpoints name the same ledger.
- **Signer authorization** says whether a stored policy grants `sign-checkpoint`. For the operational checkpoints, it does not.
- **Witness** says whether an independent witness signed that prefix. The retained prefix has none. Later prefixes have a witness key that differs from the signer. That key is also not in the policy table as `witness-checkpoint`.
- **Completeness** compares the prefix length with the loaded log. A covered leaf is not a complete ledger.

The button **Check synthetic leaf** belongs to Harbor City. It is not the government-record check.

## Research

**Research** explains the formal model and the experiments that were not activated. A passing Lean build does not prove this program. Zeta samples are not signature entropy.
