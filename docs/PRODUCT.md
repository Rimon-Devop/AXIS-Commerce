# Product

AXIS gives a small retail team one place to see what sold, what is waiting and what is about to run out.

## People and access

| Role               | Overview | Orders            | Products | Stock and locations | Customers      | Sales and reports             | Pixels and events |
| ------------------ | -------- | ----------------- | -------- | ------------------- | -------------- | ----------------------------- | ----------------- |
| Workspace owner    | See      | See, change, note | Change   | Change              | See, tag, note | See, export                   | See, change       |
| Operations manager | See      | See, change, note | See      | See                 | See, tag, note | See, export                   | No                |
| Inventory manager  | See      | See               | Change   | Change              | No             | See                           | No                |
| Marketing analyst  | See      | No                | See      | No                  | No             | See, export, no single orders | See, change       |
| Support agent      | No       | See, note         | See      | No                  | See, tag, note | No                            | No                |
| Viewer             | See      | See               | See      | See                 | See, no email  | See                           | No                |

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

If more was paid than the lowered total, the order says so. That difference is not refunded in AXIS, because a refund needs a return.

The fulfillment queue lists paid orders with items left, oldest first, with what is reserved for them and where. It can be narrowed to one location.

## Returns

Goods that were sent can come back: request, approve or reject, receive, then record the refund. **The refund is simulated and no money moves.** Damaged pieces are written down and never enter stock. Shipping is not given back. An imported order is returned in its own shop.

Owners and operations managers do every step. Support agents request, inventory managers receive, viewers read, marketing analysts see no returns. The rules are in [returns and refunds](RETURNS.md).

## Sales and reports

Sales shows how gross sales become net sales, the trend by day or week, products and channels. Choosing a channel narrows the whole page. Counts open exactly the orders behind them, for roles that see orders.

Reports show the same figures as tables, one row per day, channel, product variant, order or store. Orders are listed only if they count as a sale, and without customer names. The stores report puts stores side by side, each in its own currency and time zone, and never adds them up.

**Export CSV** gives every row of the report on screen with the same filters and columns, plus the currency on every row. Text that a spreadsheet would run as a formula starts with an apostrophe. A report over 10,000 rows is refused, never cut short. Files are not stored. Who exported what is recorded and listed under the report.

Completed returns are their own figure between discounts and net sales.

There is no advertising spend, visitor or profit figure, because AXIS holds no such data.

## Customers

- The list shows name, tags, orders, net sales and latest order, and never an email. Search finds names, emails and order numbers.
- A customer page has the same figures, every order, tags, internal notes and a history. Orders and net sales follow the metric definitions below.
- Groups are returning (two or more sales), one order, and no sales.

## Demo shop

Tarnwood Home sells the same products and stock as in AXIS, at `/shop/tarnwood-home`.

1. The cart stays on the device and holds products and quantities, never prices.
2. Checkout asks for no name, address or card. The visitor chooses whether the simulated payment is approved or declined.
3. An approved order is placed, paid and reserved in one step, and appears in AXIS under a made-up shopper. A declined one leaves nothing.
4. The receipt follows the order while it is sent or cancelled in AXIS.

The shop asks once whether visits and advertising may be measured. Both are off until chosen, the choice can be changed at the bottom of every page, and ordering never depends on it.

## Pixels and events

**Everything here is simulated.** Events stay in AXIS, and no advertising service is contacted.

- The shop reports five events: page view, product view, add to cart, start of checkout and purchase. It reports nothing before a yes. A visitor who takes a yes back also stops what is still waiting.
- A **source** receives events. It has its own list of events, its own consent rule and can be paused. One kind stores events in AXIS, the other imitates a Meta pixel and can be told to fail.
- A purchase is known to the server and to the browser. Both copies share an ID and count as one event. Its value is the merchandise after discounts from the order itself. A reload adds a repeat and nothing else.
- The **event stream** shows browser arrivals above the time axis and server arrivals below. The inspector shows the arrivals, the consent, every try and the exact content.
- A failed delivery is repeated three times by itself and can then be tried again by hand.
- A **test** sends an invented event down the same path to one source.

| Figure         | Meaning                                                                                                     |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| Visits by step | Visits with a delivered event at this step or a later one. Blocked, failed, waiting and test events are out |
| Purchase value | Merchandise after discounts of the orders behind delivered purchases, without shipping or tax               |
| Repeats        | Copies that arrived again. They are shown and never counted                                                 |

Sales and the funnel differ on purpose: Sales has every order, the funnel only those of visitors who agreed. An imported store has no events, because AXIS never sees its visitors.

## Other shops

- Tarnwood Dhaka gets its orders and stock from another shop, which is simulated inside AXIS. The other shop stays in charge: AXIS reads and never writes back.
- News arrives by webhook. A sync finds what webhooks missed, by hand or every 15, 60 or 360 minutes.
- **Unchanged** means that AXIS already had it. **Refused** means that it cannot be recorded correctly, with the reason. A refused order is missing from all figures until it is repaired in the shop.
- **Activity** lists everything done in the background with each try. **Stopped** work needs a person, who can try again or close it.
- **Automations** has two rules, low-stock alerts and a daily summary. Both speak only inside AXIS.

## Order files

- Each line is one product. Lines with the same order number make one order. An order with one bad line is refused as a whole, and the others go on.
- Prices, shipping and tax come from AXIS. Stock is reserved, so an order without enough stock is refused.
- An order number is imported once per store, whatever file it comes in.

## Products and stock

- A product has one or more variants, each with its own SKU and price. SKUs never change. Placed orders keep the price they were placed at.
- Archiving takes a product out of sale and keeps its history. Units already reserved can still be sent.
- Stock is received, adjusted or transferred, always with a reason. Taking out reserved stock is refused.
- Every change adds one entry to the movements list. Entries are never edited or deleted. The list checks on the server that balances match the entries and the open orders.
- A location can be closed once it is empty.
- Records from an imported store are read-only. Only internal notes can be added.

## Settings, team and account

- **General** holds the workspace name and, for shops of our own, name, shipping price, tax and whether the online shop is open. New prices apply to new orders. Currency and time zone are fixed, because changing them would change the past.
- **Team** lists people, roles and open invitations. An owner invites somebody by email address and passes the link on, because AXIS sends no email.
- **Audit log** lists every change with person and time, and can be narrowed by area.
- **Your account** holds name, password, the store to start with and the end of other sessions.

Owners change all of this. Operations managers see the team and the log.

## Metric definitions

| Metric                | Meaning                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| Gross sales           | Merchandise at the price it was sold at, before discounts, without shipping or tax               |
| Returns               | Merchandise given back in completed returns, after discounts, on the day of the original order   |
| Net merchandise sales | Merchandise after discounts and returns, without shipping or tax                                 |
| Orders                | Confirmed and completed orders placed in the dates. Drafts and cancelled orders are left out     |
| Average order         | Net merchandise sales divided by orders. No value when there are no orders                       |
| Units                 | Pieces in those orders, returned ones included, without pieces cancelled before sending          |
| Share                 | Part of net sales. No value when there are none                                                  |
| To fulfill            | Confirmed or completed orders with items still to send, now, whatever dates are selected         |
| Late                  | To fulfill, and placed more than 48 hours ago                                                    |
| Low stock             | Available (on hand minus reserved) at or below the reorder point. Archived products are left out |
| Out of date           | An imported store with no sync for over 24 hours                                                 |

Unpaid orders count towards sales, and Sales shows how much of the total is unpaid. A changed or cancelled order changes the day it was placed on. So does a return, once it is completed. A waiting return changes no figure.

Days follow the store's own time zone. The comparison is the period of equal length immediately before. A change is shown only if the store has records for that whole period and sold something in it. Otherwise the screen says why there is none.

## Demo

Tarnwood is an invented homeware business with a US store in dollars and a Dhaka store in taka. A second workspace, Northgate, exists to prove isolation. The demo clock is fixed at 30 November 2026, 22:00 UTC, so figures never drift. Each demo visitor gets a private copy for 60 minutes with every permission, and it is deleted afterwards. When all copies are in use, visitors share a read-only one.
