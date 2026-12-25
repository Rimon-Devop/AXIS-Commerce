# Phase 2 results

Recorded on 25 December 2026 on Linux with Node.js 22.24.0, MongoDB 9.0.9 as a one-node replica set, and Chromium through Playwright 1.63.0.

| Check                             | Result                           |
| --------------------------------- | -------------------------------- |
| Lint, formatting, OpenAPI in sync | Pass                             |
| Type check                        | Pass                             |
| Unit tests                        | 26 passed                        |
| Integration tests                 | 399 passed, 74 skipped           |
| End-to-end tests                  | 50 passed                        |
| Production build                  | Pass, main script 124 kB gzipped |
| `pnpm audit --prod`               | No known vulnerabilities         |

The skipped tests are generated per route for cases that do not apply, such as a foreign store on a route that takes no store.

## Stock and orders under pressure

Run against real transactions, not mocks.

| Situation                                      | Result                                            |
| ---------------------------------------------- | ------------------------------------------------- |
| 12 orders at the same moment for the last unit | One is placed, 11 are refused, stock ends at zero |
| 8 copies of one request at the same moment     | One order, the same answer for all                |
| Opposite actions on one order at once          | One wins, the other is refused                    |
| A transfer that fails halfway                  | Nothing is saved                                  |
| An edit based on an old version                | Refused, and the screen shows the new values      |
| An answer lost on the way to the browser       | Trying again finds the order already placed       |
| Every command as every role                    | Only the roles in the permission table succeed    |
| IDs from another workspace inside a request    | 404                                               |
| Any command on an imported record              | Refused                                           |

After each of these, every stock balance equals the sum of its movements and its open reservations.

## Figures

The seeded stock now has a full history of 917 movements. Python replays them and recalculates every balance, order total and Overview figure. The Phase 1 sales figures did not change.

## Accessibility and layout

Axe found no WCAG 2.2 A or AA violations on nine order, product and inventory screens at 360, 390, 768, 1180, 1440 and 1920 pixels, nor in the stock dialogs. Nothing overflowed. Focus return, keyboard search and touch target height are tested.

## Found and fixed on the way

- Choosing quickly in a product search could pick an item from the previous search text.
- "Clear search and filters" on orders cleared only the search.
- Two commands with the same key at the same moment needed the unique index details that a bulk insert leaves out.
- Products out of sale still counted as low stock.

## Limits

- Payments, tracking numbers and store imports are simulated. There are no refunds or returns.
- Each order line takes stock from one location. A line is never split.
- Stock and product lists join related records at request time. That suits thousands of rows, not hundreds of thousands.
- The clock is fixed, so new entries carry the demo time.
- Tax is a flat demo rate, and shipping is a flat amount.
- Team settings and invitations are not part of this phase.

## Not tested

- Docker, Firefox, Safari, a physical phone and a screen reader.
- A replica set with more than one node, and response times under load.
- Any hosted environment. Nothing is deployed.

## Screens

Captured from the running app as the workspace owner.

| Screen          | Wide                              | Tablet                   | Phone                    |
| --------------- | --------------------------------- | ------------------------ | ------------------------ |
| Overview        | [1440](overview-phase-2-1440.png) |                          |                          |
| Orders          | [1440](orders-1440.png)           |                          | [390](orders-390.png)    |
| Order           | [1440](order-1440.png)            |                          | [390](order-390.png)     |
| New order       | [1440](new-order-1440.png)        |                          |                          |
| Product         | [1440](product-1440.png)          |                          |                          |
| Inventory       | [1440](inventory-1440.png)        | [820](inventory-820.png) | [390](inventory-390.png) |
| Stock movements |                                   | [820](movements-820.png) |                          |
| Adjust stock    |                                   |                          | [390](adjust-390.png)    |
