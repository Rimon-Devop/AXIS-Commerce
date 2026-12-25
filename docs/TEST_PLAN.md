# Test plan

| Layer       | Runs on                               | Proves                                                           |
| ----------- | ------------------------------------- | ---------------------------------------------------------------- |
| Unit        | Node                                  | Rounding, time zones and clock changes, metric rules, filters    |
| Integration | Real MongoDB replica set              | Sessions, roles, isolation, figures, paging, index use           |
| End to end  | Built app, API and database, Chromium | Journeys, failure states, accessibility, layout from 360 to 1920 |

## Independent figures

`scripts/expected_totals.py` reads the raw seed and calculates every total with its own code and Python's own time zone data. It also recalculates each order total and stock reservation. The API and the screen are both tested against its output in `tests/fixtures/expected-totals.json`.

## Isolation

`access.test.ts` reads the route list from the running app. A new workspace route fails the suite until it is added there, and then gets checked without a session, from another workspace, with another workspace's store and for five roles.

## Stock and orders

`orders.test.ts` and `stock.test.ts` run commands at the same moment on the replica set: twelve orders for the last unit, eight copies of one request, and opposite actions on one order. After each, balances must match movements and reservations. The Python script replays every seeded movement too.

In the browser, tests that read figures run first on untouched data. Tests that change data run after them, each on its own products.

## Still to come

Idempotent checkout (Phase 3), consent (Phase 5), signed webhooks and retries (Phase 6), a second browser and performance (Phase 7).
