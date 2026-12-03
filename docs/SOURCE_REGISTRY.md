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

File import accepts CSV with `id` and `amount` columns. A `millions` unit stays reported. A non-decimal amount is rejected. ZIP workbooks use methods 0 and 8. Data descriptors (flag bit 3) are refused.

Restricted classification runs before public bytes are stored. A fixture containing `ssn 123-45-6789` produces `publicBytes: null` and status `refused-restricted`.

Census government-finances time-series API and a variables document were not a successful JSON feed in the earlier local probe. They were not retried as a bulk adapter. The xlsx file above is the Census artifact this tree stores.
