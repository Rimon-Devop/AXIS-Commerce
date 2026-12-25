# Test plan

| Layer       | Runs on                               | Proves                                                           |
| ----------- | ------------------------------------- | ---------------------------------------------------------------- |
| Unit        | Node                                  | Rounding, time zones and clock changes, metric rules, filters    |
| Integration | Real MongoDB replica set              | Sessions, roles, isolation, figures, paging, index use           |
| End to end  | Built app, API and database, Chromium | Journeys, failure states, accessibility, layout from 360 to 1920 |

## Independent figures

`scripts/expected_totals.py` reads the raw seed and calculates every total with its own code and Python's own time zone data. It also recalculates each order total and stock reservation. The API and the screen are both tested against its output in `tests/fixtures/expected-totals.json`.

`sales.test.ts` compares gross, discounts, net, units, totals and every product with that output, for each store and both periods. It reads each exported file with its own small CSV reader, compares every cell with the table on screen, and compares every single order with a hash from Python.

## Isolation

`access.test.ts` reads the route list from the running app. A new workspace route fails the suite until it is added there, and then gets checked without a session, from another workspace, with another workspace's store and for five roles.

## Stock and orders

`orders.test.ts` and `stock.test.ts` run commands at the same moment on the replica set: twelve orders for the last unit, eight copies of one request, and opposite actions on one order. After each, balances must match movements and reservations. The Python script replays every seeded movement too.

In the browser, tests that read figures run first on untouched data. Tests that change data run after them, each on its own products.

## Shop and demo copies

`shop.test.ts` tries changed totals, extra price fields, discounts, unknown and archived products, a declined payment and missing stock. After each refusal the number of orders, payments, reservations, movements, receipts, customers and history entries must be unchanged. It also sends eight orders at once for three units, and one order four times.

`demo.test.ts` compares a private copy with the original, changes one and checks the others, and counts every collection before a copy opens and after it is removed.

## Tracking

`tracking.test.ts` runs every answer to the privacy question against both kinds of source, and tries events from before a yes, after a no and with an outdated version. It sends five copies at the same moment, a purchase the server does not know, a purchase from another visit, and prices, links and scripts as extra fields. It lets a source fail once and always, runs three dispatchers at once, interrupts one, and pauses a source while an event waits. A spy proves that nothing connects to another host.

The funnel, the arrivals and the purchase value are compared with Python, which reads values from the order lines.

In the browser, `events.spec.ts` records every request of a visit. It checks that a visitor who says no sends none, that no price or link leaves the page, and follows one purchase into the stream, the inspector, the order and the funnel.

## Still to come

Signed webhooks and retries (Phase 6), a second browser and performance (Phase 7).
