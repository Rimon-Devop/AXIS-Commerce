# Data model

Every commerce document has a `workspaceId`, and every unique or listing index starts with it.

| Collection          | Purpose                                   | Unique by                                                  |
| ------------------- | ----------------------------------------- | ---------------------------------------------------------- |
| `users`             | People. The demo account has no password  | email                                                      |
| `sessions`          | Hashed token, expiry, revocation          | token hash                                                 |
| `workspaces`        | Tenant, and the fixed clock for demo data | slug                                                       |
| `memberships`       | One role per person and workspace         | workspace, user                                            |
| `stores`            | One currency and time zone each           | workspace, slug                                            |
| `channels`          | Where orders come from                    | workspace, store, type                                     |
| `locations`         | Where stock is kept                       | workspace, code                                            |
| `products`          | Catalogue                                 | workspace, store, slug                                     |
| `variants`          | SKU and price                             | workspace, store, SKU                                      |
| `inventoryBalances` | On hand, reserved, reorder point          | workspace, store, variant, location                        |
| `customers`         | Invented people at `example.test`         | workspace, store, email                                    |
| `orders`            | Lines, totals and three states            | workspace, store, number, and channel with external number |

## Rules

- Amounts are whole minor units. `total = merchandise - discount + shipping + tax`. The seed is checked against this, and Phase 2 writes will enforce it.
- An order has separate order, payment and fulfillment states. Payment states are named `simulated…` because no provider exists.
- `available = onHand - reserved` and is never stored.
- Lines keep the title, SKU and price from the time of the order.
- Unknown fields are rejected on write.
