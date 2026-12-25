# Phase 4 results

Recorded on 25 December 2026 on Linux with Node.js 22.24.0, MongoDB 9.0.9 as a one-node replica set, and Chromium through Playwright 1.63.0.

| Check                             | Result                           |
| --------------------------------- | -------------------------------- |
| Lint, formatting, OpenAPI in sync | Pass                             |
| Type check                        | Pass                             |
| Unit tests                        | 44 passed                        |
| Integration tests                 | 594 passed, 99 skipped           |
| End-to-end tests                  | 75 passed                        |
| Production build                  | Pass, main script 125 kB gzipped |
| `pnpm audit --prod`               | No known vulnerabilities         |

The skipped tests are generated per route for cases that do not apply.

## Figures

Python calculates these from the raw order lines, without any code of the app. The API, the screens and the files agree.

| 1–30 November 2026 | Tarnwood Home | Tarnwood Dhaka |
| ------------------ | ------------- | -------------- |
| Gross sales        | 10,903.00 USD | 64,470.00 BDT  |
| Discounts          | 233.30 USD    | 1,715.50 BDT   |
| Net sales          | 10,669.70 USD | 62,754.50 BDT  |
| Orders, units      | 103, 277      | 29, 76         |
| Order total        | 12,141.26 USD | 71,254.86 BDT  |
| Left out           | 7 cancelled   | 1 cancelled    |

Every channel and every product is compared too, for both periods, and a third store in another workspace. The two currencies are never added.

## Exports

Nine files were downloaded in the browser and read with Python's own CSV reader: days, channels, products and orders for both stores, and the stores report. Net sales, currencies and every product row match.

| Attempt                                                                                          | Result                                                  |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------- |
| Names with commas, quotes and line breaks                                                        | Read back unchanged                                     |
| Names starting like a formula, also after spaces, tabs, control characters or in full-width form | Stay text                                               |
| 10,001 rows                                                                                      | Refused with the reason. 10,000 rows are exported whole |
| The same request twice                                                                           | The same file, one entry in the history                 |
| Marketing asks for single orders                                                                 | Refused on screen and as a file                         |
| Inventory, support, viewer or the shared demo exports                                            | Refused                                                 |
| A store or channel of another workspace                                                          | 404                                                     |
| No session, CSRF token or key                                                                    | Refused                                                 |

## Edges

- Dates without orders show zero sales, no average, no share and no change.
- A period before the first order, or only partly covered by records, gives no change and says when records start.
- A recorded period without sales gives "None in", never an endless percentage.
- Pieces cancelled after part of an order was sent leave the figures.
- Each count that is a link opens a list with exactly that many orders.

## Accessibility and layout

Axe found no WCAG 2.2 A or AA violations on Sales and Reports at 360, 390, 768, 1180, 1440 and 1920 pixels. Nothing overflowed. Wide report tables scroll inside their own panel. The chart works with the arrow keys and has a table view. Touch targets are at least 44 pixels high on phones.

## Changed on earlier screens

- The Overview compared Tarnwood Dhaka with a period that its records only partly cover. It no longer does.
- Orders and channels on the Overview now open the orders and sales behind them. Orders have a status filter.

## Limits

- Returns, refunds, advertising spend, visitors and profit are not recorded, so they are not shown.
- Entries in the history carry the fixed demo time.
- Amounts use a decimal point. A spreadsheet set to decimal commas may need its import dialog.
- Figures are calculated on request. Speed was not measured with a large number of orders.

## Not tested

- Opening a file in Excel, Numbers or Google Sheets.
- Docker, Firefox, Safari, a physical phone and a screen reader.
- Any hosted environment. Nothing is deployed.

## Screens

Captured from the running app.

| Screen                              | Wide                              | Phone                  |
| ----------------------------------- | --------------------------------- | ---------------------- |
| Sales                               | [1440](sales-1440.png)            | [390](sales-390.png)   |
| Sales without a comparison, by week | [1440](sales-dhaka-1440.png)      |                        |
| Report by product                   | [1440](reports-1440.png)          | [390](reports-390.png) |
| Stores and recent exports           | [1440](reports-stores-1440.png)   |                        |
| Overview                            | [1440](overview-phase-4-1440.png) |                        |
