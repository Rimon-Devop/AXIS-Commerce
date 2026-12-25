# Data model

Every commerce document has a `workspaceId`, and every unique or listing index starts with it.

| Collection             | Purpose                                                               | Unique by                                                  |
| ---------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------- |
| `users`                | People. The demo account has no password                              | email                                                      |
| `sessions`             | Hashed token, expiry, revocation                                      | token hash                                                 |
| `workspaces`           | Tenant, the fixed clock, and the end of a demo copy                   | slug, except demo copies                                   |
| `memberships`          | One role per person and workspace                                     | workspace, user                                            |
| `invitations`          | Email, role, end and state. Never the link                            | none. One open per email, kept by the team version         |
| `stores`               | One currency and time zone each                                       | workspace, slug                                            |
| `channels`             | Where orders come from                                                | workspace, store, type                                     |
| `locations`            | Where stock is kept                                                   | workspace, code                                            |
| `products`             | Catalogue                                                             | workspace, store, slug                                     |
| `variants`             | SKU, price and picture                                                | workspace, store, SKU                                      |
| `inventoryBalances`    | On hand, reserved, reorder point                                      | workspace, store, variant, location                        |
| `customers`            | Invented people at `example.test`, with tags                          | workspace, store, email                                    |
| `orders`               | Lines, totals and three states                                        | workspace, store, number, and channel with external number |
| `inventoryMovements`   | One entry per stock change, with the levels after it                  | none, entries are only added                               |
| `reservations`         | Stock held for one order line                                         | workspace, order, variant, location                        |
| `fulfillments`         | What was sent, with a simulated tracking number                       | none                                                       |
| `payments`             | Simulated payment of an order                                         | workspace, order                                           |
| `returns`              | One return of sent goods with its lines, state and simulated refund   | workspace, store, number                                   |
| `receipts`             | Hashed link to one shop order                                         | token hash                                                 |
| `internalNotes`        | Team notes on an order or a customer                                  | none                                                       |
| `pixelConfigs`         | Tracking sources: events, consent rule, paused or not                 | workspace, store, name                                     |
| `trackingEvents`       | One event with its arrivals and what the visitor allowed              | workspace, store, event name, event ID                     |
| `eventDeliveries`      | One event for one source: state, reason and tries                     | workspace, store, source, event name, event ID             |
| `integrations`         | The other shop: state, schedule, cursor, last problem                 | webhook address, and workspace with store                  |
| `webhookInbox`         | One received webhook, how often it came and its result                | workspace, integration, delivery ID                        |
| `syncRuns`             | One sync with its counts and refused orders                           | workspace, job                                             |
| `jobs`                 | Background work with state, tries, claim and lease                    | workspace, key                                             |
| `notifications`        | An alert inside AXIS and who has read it                              | workspace, key                                             |
| `automations`          | Which rules are on                                                    | workspace                                                  |
| `dailySummaries`       | One finished day in figures                                           | workspace, day                                             |
| `importRuns`           | An order file: rows, columns, check and result                        | none                                                       |
| `simulatedShopRecords` | What the simulated shop holds. AXIS reads it only through the adapter | workspace, integration, kind, number                       |
| `workers`              | When each worker was last seen, for a day                             | worker                                                     |
| `auditLogs`            | Who changed what                                                      | none, entries are only added                               |
| `counters`             | Next order number                                                     | workspace, store                                           |
| `idempotencyKeys`      | Request key, fingerprint and result, for 7 days                       | workspace, key                                             |

## Rules

- Amounts are whole minor units. `total = merchandise - discount + shipping + tax`. The seed and every write are checked against this.
- An order has separate order, payment and fulfillment states. Payment states are named `simulated…` because no provider exists.
- `available = onHand - reserved` and is never stored.
- A completed return adds to running sums on the order and its lines. The total of the order never changes.
- Lines keep the title, SKU and price from the time of the order.
- Unknown fields are rejected on write.
- The movements of a stock balance add up to its on hand and reserved figures, and its open reservations add up to what is reserved. The app, the seed check and the tests all verify this.
- Records are archived or closed, not deleted. Only an ended demo copy is deleted, as a whole.
- A demo copy keeps the slug of its original. People reach a workspace through their membership, so the same address opens each visitor's own copy.
- An event holds product codes, amounts and a random visit ID. It never holds an address, a link, a browser name, an IP address or a person. Without consent it holds only its name, time and the decision.
- A source holds no script, address or token. Its public ID is invented.
- Events are deleted with their demo copy. There is no other automatic deletion yet.
- An order from another shop keeps the time of its last change there and a fingerprint of what AXIS uses. An older one is never applied.
- A received webhook keeps no address or phone number. Its name and email go when its job has succeeded or was closed.
- A file nobody confirms is deleted after a day. A confirmed one loses its rows at once and its orders when the import ends or is closed. Its counts stay.
- A job that failed is never deleted or repeated for ever: four tries by itself, ten with those of people.
- A customer's totals are never stored. They are calculated from the orders.
