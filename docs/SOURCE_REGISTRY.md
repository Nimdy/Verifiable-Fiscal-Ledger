# Source registry

Parser version: `vfl-ingest-1`. A fetched page is not a complete dataset. Money is taken from publisher text. JSON numbers are sliced out of the raw response. `JSON.parse` is not used to obtain a monetary amount.

The ingest command on 2026-12-03T02:04:06.364Z wrote `evidence/public-sources/attempts.json` and the observation files beside it. Statuses below are from that run unless noted.

| Source | Interface used | Result |
| --- | --- | --- |
| U.S. Treasury Fiscal Data, Debt to the Penny | `GET` page 1, size 2, sort `-record_date` | HTTP 200 JSON. `total-count` 8445, `total-pages` 4223. Six exact USD scale-2 stock facts from the `data` array for 2026-12-01 and 2026-11-30. Meta labels and the format sample `$10.20` are not amounts. Coverage is 2 of 8445 source rows. |
| USAspending spending by award | `POST` limit 5, page 1, award type `A`, 2024-10-01 through 2024-10-31 | HTTP 200. Five award facts from raw JSON number literals. They are not disbursements. The page does not establish completeness. |
| U.S. Census Bureau | `GET` `unitrr_lcltable24.xlsx` | HTTP 200. 54 numeric cell literals preserved, including B4 `76.900000000000006`. No exact currency amount is derived. This workbook is not the Annual Survey microdata. |
| Florida CFO transparency | `GET` the public landing page | HTTP 200 HTML. Status `unavailable`. No unauthenticated bulk file was identified. No facts were invented. |
| Florida EDR local revenues and expenditures | `GET` the public landing page | HTTP 200 HTML. Status `unavailable`. The page describes a download interface. No stable bulk file URL was taken from it. |
| Open Contracting Data Standard | Schema reference pages | On 2026-12-03 both `https://standard.open-contracting.org/1.1/en/schema/reference/` and the `latest` page returned HTTP 200 and `text/html`. Vocabulary pin: OCDS 1.1. A release mapper is not implemented. |

## Phase II sources

The qualification at `evidence/phase2/qualification.json` (generated 2026-12-03T03:23:33.393Z) stored 44,511 current facts. A second import of the same bytes created no new fact rows. Table 4 page 1 matched the stored page hash on refetch. This section does not replace the baseline sample above.

| Source | Interface used | Result |
| --- | --- | --- |
| Monthly Treasury Statement, tables 1, 4, 5, and 9 | Fiscal Data API, `record_fiscal_year` in 2025, 2026, and 2027, page size 500 | Tables 1, 4, and 9 were stored in full for that year filter (557, 1,378, and 825 source rows). Table 5 fetched 19,874 rows. Program-detail lines below sequence level 1 were counted and omitted (17,029). Latest statement date in the reader: 2026-10-31, which is month one of FY2027. |
| USAspending | Frozen file `evidence/public-sources/usaspending-qualification-freeze.json`, sha256 `77eeb334e5b54946dd0c034f369e38b81d5eacaeecc283240a681c0153587da2` | Awarding agency Department of the Treasury, 2024-10-01 through 2025-09-30, award types A/B/C/D, 25 awards, up to 8 transactions, up to 5 subaward rows, 10 federal-account aggregates. The freeze is checked before the fetch. This is not the full corpus. |
| Florida EDR Seminole County and City of Sanford workbooks | The four `.xlsx` files linked from the revenues-expenditures pages | HTTP 200. Downloaded bytes matched the fixtures in `test/fixtures/florida/`. Sheets 2022–2025. Identity rule `edr-labeled-funds-sum-to-total-account-v1`. Seminole County 9,956 facts. Sanford 5,820 facts. |
| Florida CFO LogerX, EDR landing page, Sanford financial-services URL | Unauthenticated GET | Coverage notes only. LogerX returned HTML. The EDR landing page is not the dataset. The Sanford URL returned HTTP 404. No login was attempted and no budget fact was invented. |
| OCDS 1.1 | Projection inside the USAspending observation | A partial release for each of the 25 awards. Missing fields are omitted. USAspending is not claimed to publish OCDS. |

Monthly amounts, fiscal-year-to-date amounts, prior fiscal-year-to-date amounts, gross receipts, refunds, net receipts, and offsetting receipts are different series. Parent, child, and published total lines are stored and are not added together in the explorer. A named reconciliation may compare a listed set of lines with one published total. The API text `null` is unavailable, not zero. An estimate in the description stays estimated. MTS literals with at most two fraction digits are stored as USD scale 2 because the format token is `$10.20` and the magnitudes match published dollar totals. The dataset narrative also says millions. This import does not rescale.

USAspending `Award Amount`, `total_obligation`, and `federal_action_obligation` are obligations or deobligations. A negative transaction obligation is a deobligation. `total_outlay` is an outlay. A null outlay stays unavailable. Empty subaward results are not zero-dollar subawards. Federal-account aggregates cover the frozen filter and are not edges to the 25 awards. No vendor payment was invented. No edge joins a receipt series to an award. DEF codes are not Treasury account symbols.

EDR account codes and per-capita cells are not money. Zero is stored. Cached formula values are not recomputed. These rows are category actuals, not vendor disbursements and not an adopted budget. No budget-to-actual edge was created.

## Phase III sources

The populated database, after the table 2 and table 6 sync and the budget admission, held 52,309 facts and the same number of continuity leaves. The retained checkpoint still covers the first 44,511 leaves. This section does not claim a national corpus.

| Source | Interface used | Result |
| --- | --- | --- |
| Monthly Treasury Statement, table 2 | Fiscal Data API, same fiscal-year filter, one page, 375 source rows | Enabled sync. Stored budget columns as `monthly:budget:t2`, `fytd:budget:t2`, `prior-fytd:budget:t2`, and `estimate:budget:t2`. Estimates stay estimated. These series are not added to Table 4 or Table 5. A second sync was `unchanged`. |
| Monthly Treasury Statement, table 6 | Same filter, three pages, 1,225 source rows | Enabled sync. `fytd_net_txn_amt` is `fytd:financing:t6`. Balances are `balance:financing:t6` and are not period flows. `prior_fytd_net_txn_amt` is not a receipt. A second sync was `unchanged`. |
| Monthly Treasury Statement, tables 4 and 5 | Schedules present and disabled | Not refetched. A failed or capped run must not replace the stored receipt and outlay rows. |
| Sanford FY2026 adopted budget PDF | Local file from `https://sanfordfl.gov/wp-content/uploads/2025/09/2026-Final-Budget-Download-vs-Printing.pdf`, sha256 `73d25ad4a9e55a1e1db1afbbbc53cb4986d455a405340ee59d946d6c831451c3`, 14,915,235 bytes | Eight confirmed lines, including General Fund ad valorem `$46,899,721`, total revenues `85,590,488`, and millage `7.325`. The PDF is not committed. Other fund columns were not stored. |
| Sanford Resolution 2026-3504 | Local file from the city upload, sha256 `a4326096eb7c32e6ac0443de8fba3349e63838bf6829a69d68b2fb1402cea563` | Millage `7.225`, levy `$49.3 million`, and a citywide decrease of `$13,218,982`. The decrease is not a disbursement. `exceeds $215 million` was not stored as an exact total. |
| Seminole County FY26 tentative budget | Local file from the county PDF, sha256 `7e55cc76602fd2dc0a15a2350b4240b8cb6c31b3f21a19f2d5cdaf30a102fc84` | Taxes, sources total, General Fund 00100, and three millage rows. FY26 columns are `tentative-budget`. Millage is not USD. Value-of-a-mill abbreviations were not converted. |
| Seminole County FY2025 budget with amendments | Local file, sha256 `79e13d017da72a448c3f0484a0826a56b7b52407931301683775e6dc615410d1` | General Fund 00100 sources total only, literals `(411,064,579)`, `(25,882,919)`, and `(436,947,498)`. Parentheses were not removed. |
| Florida Auditor General, CFO reports, FACTS, LogerX, Sanford and Seminole finance URLs | Unauthenticated GET | HTML or HTTP 404. Classification is a coverage note. No audited-statement lines and no procurement payments were invented. |

Table 5 coverage for the stored periods is a mapping defect, not a changed amount. All 25 periods have one reproducing on-budget and off-budget pair. The historical discrepancy rows remain. USAspending was not expanded past the frozen 25-award file. OCDS remains that partial projection.

File import accepts CSV with `id` and `amount` columns. A `millions` unit stays reported. A non-decimal amount is rejected. ZIP workbooks use methods 0 and 8. Data descriptors (flag bit 3) are refused.

Restricted classification runs before public bytes are stored. A fixture containing `ssn 123-45-6789` produces `publicBytes: null` and status `refused-restricted`.

Census government-finances time-series API and a variables document were not a successful JSON feed in the earlier local probe. They were not retried as a bulk adapter. The xlsx file above is the Census artifact this tree stores.
