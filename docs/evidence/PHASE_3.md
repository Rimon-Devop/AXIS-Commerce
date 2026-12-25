# Phase 3 results

Recorded on 25 December 2026 on Linux with Node.js 22.24.0, MongoDB 9.0.9 as a one-node replica set, and Chromium through Playwright 1.63.0.

| Check                             | Result                           |
| --------------------------------- | -------------------------------- |
| Lint, formatting, OpenAPI in sync | Pass                             |
| Type check                        | Pass                             |
| Unit tests                        | 26 passed                        |
| Integration tests                 | 484 passed, 84 skipped           |
| End-to-end tests                  | 66 passed                        |
| Production build                  | Pass, main script 125 kB gzipped |
| `pnpm audit --prod`               | No known vulnerabilities         |

The skipped tests are generated per route for cases that do not apply.

## One order, from shop to customer

A browser test follows one order through the real app: two mugs into the cart, a declined payment that leaves nothing, an approved one, the receipt, the same order in AXIS, sending it from the fulfillment queue, the receipt changing to "On its way", and the order in the history of its customer.

## Attempts to break checkout

| Attempt                                                | Result                                                                       |
| ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| A lower total, a price, a discount or another customer | Refused                                                                      |
| A price changed by the merchant after the cart opened  | Refused, and the cart shows the new total                                    |
| A declined payment, or one line out of stock           | No order, payment, reservation, movement, receipt, customer or history entry |
| 8 orders at once for the last 3 units                  | 3 placed, 5 refused                                                          |
| One request sent 4 times, 3 of them at once            | One order, the same receipt                                                  |
| The same key with other contents                       | Refused                                                                      |
| Order number, order ID or a changed token as a receipt | 404                                                                          |
| No session, no CSRF token or no key                    | Refused                                                                      |

## Isolation

- A demo copy shows the same figures as the original and shares no ID with it.
- Changes in one copy are invisible to other visitors and to the original, in lists and by ID.
- After a copy ends, its receipt answers 404. After cleanup, every collection has as many documents as before the copy opened.
- With all copies in use, the next visitor gets the read-only workspace and cannot order.
- Shop answers contain no internal ID, exact stock, email or customer name.
- Emails appear on a customer's page for roles that can write to customers, and nowhere else.

## Figures

Python recalculates the number of customers, their groups, their net sales and the best three from the raw seed. The API agrees for both stores. Earlier figures did not change.

## Accessibility and layout

Axe found no WCAG 2.2 A or AA violations on the shop, its privacy dialog, product, cart, checkout and receipt, nor on the AXIS screens, at 360, 390, 768, 1180, 1440 and 1920 pixels. Nothing overflowed. Touch targets are at least 44 pixels high on phones.

## Found and fixed on the way

- Two files loaded each other, which left the demo account without an email in one start order.
- The test for touch targets did not count the label of a checkbox as part of it.

## Limits

- Payments, shipping, tax and tracking numbers are simulated. There are no refunds or returns.
- A demo copy took about half a second to open on the test machine. This was not measured under load.
- The clock is fixed, so every shop order is placed on 30 November 2026.
- The privacy choice is stored and shown, but nothing reads it yet. Events come in Phase 5.
- The cart is kept on the device and does not follow a visitor to another one.
- The product pictures are rendered models, not photographs. See the [asset register](../ASSET_REGISTER.md).

## Not tested

- Docker, Firefox, Safari, a physical phone and a screen reader.
- A replica set with more than one node, many visitors at once, and any hosted environment. Nothing is deployed.

## Screens

Captured from the running app as a demo visitor.

| Screen         | Wide                           | Phone                        |
| -------------- | ------------------------------ | ---------------------------- |
| Shop           | [1440](shop-1440.png)          | [390](shop-390.png)          |
| Product        | [1440](shop-product-1440.png)  | [390](shop-product-390.png)  |
| Privacy choice |                                | [390](privacy-390.png)       |
| Checkout       | [1440](shop-checkout-1440.png) | [390](shop-checkout-390.png) |
| Receipt        | [1440](shop-receipt-1440.png)  | [390](shop-receipt-390.png)  |
| Fulfillment    | [1440](fulfillment-1440.png)   | [390](fulfillment-390.png)   |
| Customers      | [1440](customers-1440.png)     | [390](customers-390.png)     |
| Customer       | [1440](customer-1440.png)      | [390](customer-390.png)      |
