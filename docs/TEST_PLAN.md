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

## Still to come

Concurrent stock changes and order state changes (Phase 2), idempotent checkout (Phase 3), consent (Phase 5), signed webhooks and retries (Phase 6), a second browser and performance (Phase 7).
