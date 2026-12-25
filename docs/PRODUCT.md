# Product

AXIS gives a small retail team one place to see what sold, what is waiting and what is about to run out.

## People and access

| Role               | Overview | Orders            | Products | Stock and locations |
| ------------------ | -------- | ----------------- | -------- | ------------------- |
| Workspace owner    | See      | See, change, note | Change   | Change              |
| Operations manager | See      | See, change, note | See      | See                 |
| Inventory manager  | See      | See               | Change   | Change              |
| Marketing analyst  | See      | No                | See      | No                  |
| Support agent      | No       | See, note         | See      | No                  |
| Viewer (demo)      | See      | See               | See      | See                 |

The API enforces this table. The web app only follows it, and opens the first screen a role can use.

## Orders

An order has three separate states: the order itself, its payment and its fulfillment.

| Step             | Allowed when                       | Effect                                                             |
| ---------------- | ---------------------------------- | ------------------------------------------------------------------ |
| Save draft       | Always, up to 50 lines             | Holds no stock. Saving again uses current prices                   |
| Place order      | Draft, and every line is in stock  | Reserves each line at one location                                 |
| Record payment   | Placed and unpaid                  | Marks it paid. Simulated, no money moves                           |
| Send items       | Paid, with items left              | Takes stock out. Some or all items. The tracking number is made up |
| Cancel order     | Draft, or placed with nothing sent | Releases the stock and voids the payment. Needs a reason           |
| Cancel remaining | Partly sent                        | Releases the rest. The order completes at a lower total            |
| Add note         | Any order, imported ones included  | Internal only                                                      |

If more was paid than the lowered total, the order says so. Refunds are not part of this version.

## Products and stock

- A product has one or more variants, each with its own SKU and price. SKUs never change. Placed orders keep the price they were placed at.
- Archiving takes a product out of sale and keeps its history. Units already reserved can still be sent.
- Stock is received, adjusted or transferred, always with a reason. Taking out reserved stock is refused.
- Every change adds one entry to the movements list. Entries are never edited or deleted. The list checks on the server that balances match the entries and the open orders.
- A location can be closed once it is empty.
- Records from an imported store are read-only. Only internal notes can be added.

## Metric definitions

| Metric                | Meaning                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| Net merchandise sales | Merchandise after discounts, without shipping or tax                                             |
| Orders                | Confirmed and completed orders placed in the dates. Drafts and cancelled orders are left out     |
| Average order         | Net merchandise sales divided by orders. No value when there are no orders                       |
| To fulfill            | Confirmed or completed orders with items still to send, now, whatever dates are selected         |
| Late                  | To fulfill, and placed more than 48 hours ago                                                    |
| Low stock             | Available (on hand minus reserved) at or below the reorder point. Archived products are left out |
| Out of date           | An imported store with no sync for over 24 hours                                                 |

Unpaid orders count towards sales. Returns are not modelled yet, so "net" does not subtract them.

Days follow the store's own time zone. The comparison is the period of equal length immediately before.

## Demo

Tarnwood is an invented homeware business with a US store in dollars and a Dhaka store in taka. A second workspace, Northgate, exists to prove isolation. The demo clock is fixed at 30 November 2026, 22:00 UTC, so figures never drift. Demo visitors share one read-only account and get a 60 minute session.
