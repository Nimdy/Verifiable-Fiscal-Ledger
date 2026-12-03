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
