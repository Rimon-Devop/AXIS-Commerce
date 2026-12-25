# Phase 8 results: returns and refunds

Recorded on 25 December 2026 on Linux with Node.js 22.24.0, MongoDB 9.0.9 as a one-node replica set, Chromium 159 through Playwright 1.63.0, and Firefox 162.0. The rules are in [returns and refunds](../RETURNS.md).

| Check                                     | Result                    |
| ----------------------------------------- | ------------------------- |
| Lint, formatting, OpenAPI in sync         | Pass                      |
| Type check                                | Pass                      |
| Unit tests                                | 79 passed                 |
| Integration tests                         | 1,166 passed, 193 skipped |
| End-to-end tests in Chromium              | 104 passed                |
| Main journey in Firefox                   | 6 of 6 steps passed       |
| Production build, API and worker included | Pass                      |

The skipped tests are generated per route for cases that do not apply. The journey in Firefox does not include a return.

## Figures

A return changes net sales, so the sample data changed with it. Python worked out the same figures without any code of the app.

| Tarnwood Home, November 2026 | Before     | Now        |
| ---------------------------- | ---------- | ---------- |
| Gross sales                  | $10,903.00 | $10,903.00 |
| Discounts                    | $233.30    | $233.30    |
| Returns                      | none       | $38.00     |
| Net sales                    | $10,669.70 | $10,631.70 |
| Orders                       | 103        | 103        |

Evidence of earlier phases shows the figures of its time.

## Attempts

| Attempt                                                      | Result                                         |
| ------------------------------------------------------------ | ---------------------------------------------- |
| Two people return the last unit at the same moment           | One return                                     |
| The same return received or refunded twice at once           | Once                                           |
| Two returns of one order refunded at once                    | Never more than was paid                       |
| An order returned piece by piece                             | The refunds add up to what was paid, to a cent |
| More units than were sent, or units already in a return      | Refused                                        |
| An order that is unpaid, not sent or from the imported store | Refused                                        |
| Goods received into a closed location                        | Refused                                        |
| A step that is not next, or an old version of the page       | Refused                                        |
| A role without the permission, or another workspace          | Refused                                        |
| Damaged goods                                                | Written down, never in stock                   |

## Found and fixed on the way

- On phones the link to the order was hard to hit, and the first repair came too close to the next link. The browser tests found both.
- With a seventh figure, the line under **Sales** broke badly below 1,380 pixels. It now takes two rows there.

## Accessibility and layout

Axe found no WCAG 2.2 A or AA violations on the list, a waiting return, a completed return and an order with a return at 360, 390, 768, 1180, 1440 and 1920 pixels. Nothing overflowed.

## Limits

- Refunds are simulated. No payment service was connected or tried.
- Shipping is never given back, there is no exchange, and shoppers cannot ask for a return in the shop.
- A completed return cannot be undone.
- Safari, a real phone, a screen reader and Docker were not tested. Page speed was not measured again. Nothing is hosted.

## Pictures

| Returns                                | One return                         | Its order                                 | Sales                                  |
| -------------------------------------- | ---------------------------------- | ----------------------------------------- | -------------------------------------- |
| ![Return list](returns-1440.png)       | ![A return](return-1440.png)       | ![The order](return-order-1440.png)       | ![Sales](sales-phase-8-1440.png)       |
| ![Return list, phone](returns-390.png) | ![A return, phone](return-390.png) | ![The order, phone](return-order-390.png) | ![Sales, phone](sales-phase-8-390.png) |
