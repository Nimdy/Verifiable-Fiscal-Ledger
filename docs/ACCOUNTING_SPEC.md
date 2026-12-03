# Accounting specification

Version: journals use schema `vfl-journal-v1`. Public facts use schema `vfl-financial-record-v1`.

## Amounts

An exact amount is `{ kind: "exact", currency, scale, minor }`. `currency` is three ASCII letters. `scale` is an integer from 0 through 9. `minor` is a canonical integer string. Arithmetic uses `bigint`. Display inserts the decimal point into that string. It does not parse the amount with a binary float.

`exactFromDecimalLiteral` accepts a canonical decimal whose fraction length is at most the declared scale, then pads. A publisher figure in millions, thousands, or billions stays `reported`. It is not rewritten as cents. `missing`, `redacted`, `unavailable`, `estimated`, and `not-applicable` are different kinds. Zero is an exact minor of `0`, not a missing value.

A Treasury stock such as `33085391759486.58` may be stored as exact USD scale 2 because the publisher literal has two fraction digits. That stock is not an expenditure and not a journal. A spreadsheet cell whose text is `76.900000000000006` stays a number literal with no currency amount.

## Journals

A native journal has at least two postings. For each currency, scale, and fund, debits equal credits. Historical entries are not overwritten. A reversal is a new entry whose postings swap sides and whose `reverses` field names the original. A correction is a new entry whose `corrects` field names the original. `asOf(effectiveOn, recordedAt)` returns entries whose effective date and recorded date are both on or before the query. Those dates are different facts.

The Harbor scenario uses USD scale 2, jurisdiction `harbor-city`, and policy `harbor-policy-2026`. Before closing, service expenditure is `450000` minor units (`4500.00 USD`). Recognized disbursements are `450000` after a duplicate edge is excluded. Adding the duplicate back produces `950000`. After the closing entry, `expense-services` is `0`, general-fund balance credit is `9450000`, general cash debit is `9450000`, and consolidated fund balance is `9550000`. The internal transfer is not added a second time. Unobligated authority and unpaid obligation are tracked separately from disbursements. An obligation and its later payment are not summed as two expenditures.

`withinBudget` compares encoded numbers. The Harbor page says that comparison is not a legal conclusion. Jurisdiction-specific statutes are not encoded here.

## Observer facts

Observer records cannot use authority `native-policy`. `observerIsNotAJournal` rejects using an observer fact as a native journal. Aggregate public debt and award amounts stay facts. Award amounts are not disbursements.

## Relationships

Each edge has a classification: explicitly reported, deterministically matched, probabilistically suggested, manually reviewed, contradictory, or unresolved, plus a rule id. A suggested match cannot be relabeled `verified` by changing only the rule id. The graph does not claim that a taxpayer's physical dollars are traced through pooled funds.

## Reconciliation

A comparison names both sides, their bases, the period, and the status: matched, discrepancy, or incomparable-basis. Different bases are not described as missing money. Harbor's incomparable-basis note says that. Anomaly records use determination `investigation-lead` only.

## PostgreSQL

One transaction inserts the idempotency row, the journal row, and the Merkle leaf. The signing secret is not a column. A repeated key with the same body returns the stored position. A repeated key with a different body throws. Concurrent use of one key created one leaf in the qualification. Rolling back an open transaction left `rolled-back` absent. Killing the client during an open insert left `killed-row` absent. After `docker restart`, the journal count was still 2. A `pg_dump` restored into `vfl_restore` on the same instance with the same count, and the dump did not contain the proposer secret or `killed-row`.

## Phase II facts

An explorer fact carries jurisdiction, entity, fiscal period, basis, unit, category, category role, series, event type, source location, literal, revision link, and verification status. The original literal is kept. `sumExactFacts` refuses mixed series and mixed category roles, so a monthly figure is not added to a fiscal-year-to-date figure and a child line is not added to its parent.

The operator posts balanced synthetic journals to ledger `operator-lab`. A repeated idempotency key replays. A reversal swaps the cash and revenue sides and names the original journal. The same payee, effective date, and cash debit under a different journal id is stored as anomaly `duplicate-payment` with determination `investigation-lead`. That lead is not a finding of fraud or corruption. Spending above the encoded appropriation is rejected as outside the encoded amount and is not a legal conclusion.

The Phase II database also holds 113 matched comparisons and 13 discrepancies. Twelve discrepancies say that Table 5 `Total On-Budget` plus `Total Off-Budget` differs from published `Total Outlays` for the same basis and period. The explorer does not replace the published total with that sum. One discrepancy is the synthetic revision fixture `10.00` then `10.50` on jurisdiction `qualification-fixture`. Its note says it is not a publisher revision and not a fraud finding. A source revision is a new row for the same natural key and a different observation. It is not labeled fraud.

## Phase III continuity

A later observation with the same natural key and the same literal does not insert another fact and does not count as a new transaction. A different literal links `revisionOf` and records a change event. The effective date is the publisher period. The observed time is when this process stored the bytes. A withdrawal is a new row. It does not delete the earlier fact, and an incomplete sync does not withdraw keys.

The Table 5 name collision is classified `mapping-defect` when exactly one on-budget line and one off-budget line reproduce the published total. For the stored statements that pair is line 5692 plus line 5693. The stored discrepancy rows stay in history. Future named comparisons can record the explained pair as matched without changing the original literals.

Adopted-budget, tentative-budget, budget-amendment, current-budget, millage, and variance columns are different series. A first stored budget line is a publication. `budget-revised` is used when a later observation changes that literal. A printed increase or variance is not an expenditure. Parenthetical credit-style totals are not exact USD amounts. Millage is not dollars. A figure printed in millions stays in millions. No budget-to-actual edge is created until both sides are the same comparison. None of these rules is a finding of fraud.
