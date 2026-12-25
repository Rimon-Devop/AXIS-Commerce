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

## Returns

`returns.test.ts` walks a return through different roles and compares stock, refund and sales after each step. It returns an order piece by piece until the last cent, sends the same step twice and at the same moment, and tries foreign, imported, unpaid and already returned goods. Python works out every refund of the sample data on its own.

In the browser, `returns.spec.ts` goes from the order to the refund on a computer and a phone, and checks which steps each role sees.

## Shop and demo copies

`shop.test.ts` tries changed totals, extra price fields, discounts, unknown and archived products, a declined payment and missing stock. After each refusal the number of orders, payments, reservations, movements, receipts, customers and history entries must be unchanged. It also sends eight orders at once for three units, and one order four times.

`demo.test.ts` compares a private copy with the original, changes one and checks the others, and counts every collection before a copy opens and after it is removed.

## Tracking

`tracking.test.ts` runs every answer to the privacy question against both kinds of source, and tries events from before a yes, after a no and with an outdated version. It sends five copies at the same moment, a purchase the server does not know, a purchase from another visit, and prices, links and scripts as extra fields. It lets a source fail once and always, runs three dispatchers at once, interrupts one, and pauses a source while an event waits. A spy proves that nothing connects to another host.

The funnel, the arrivals and the purchase value are compared with Python, which reads values from the order lines.

In the browser, `events.spec.ts` records every request of a visit. It checks that a visitor who says no sends none, that no price or link leaves the page, and follows one purchase into the stream, the inspector, the order and the funnel.

## Integrations and background work

`woocommerce.test.ts` runs the documented example order through the adapter, checks signatures, and lets the HTTP client talk to small local servers that are slow, broken, redirecting, too large or inside a private network.

`integrations.test.ts` sends signed, forged, repeated, late and out-of-order webhooks. It lets the shop time out, limit requests and refuse, stops a sync between two pages, takes a job away from a worker that then comes back, and starts several workers at once. After a sync the figures must equal those of Python, which works them out from the raw data. A spy proves that nothing connects to another host.

`imports.test.ts` checks every refusal of a file, confirms two files with the same order together, and stops an import halfway. `automations.test.ts` follows one product down, up and down again, and compares the daily summary with the dashboard.

In the browser, `integrations.spec.ts` follows a valid, a repeated, a late, a lost, a forged and an unusable webhook from the shop to the order, the activity and the alert.

## Settings and team

`settings.test.ts` uses an invitation twice, late, withdrawn, altered and at the same moment. It lets two owners remove each other at once, after which one must remain. It checks that a changed password ends every other session, that nobody changes their own access, and that people invited into a demo copy disappear with it.

`seed.test.ts` checks that a database that holds anything is never filled again.

## Second browser

`tests/e2e/firefox.ts` drives stock Firefox through its own WebDriver, because Playwright needs a build of its own. It opens a demo, compares net sales with Python, follows a shop order until it is sent, looks for the joined purchase, invites a person and checks the narrowest window for overflow.

## Speed

`tests/e2e/measure.ts` loads four screens three times each without a cache, on a desktop and on a slowed-down phone profile. `scripts/measure-api.ts` copies the seeded orders until one store has 50,250 and times eleven requests forty times each. Both print what they measured and decide nothing.
