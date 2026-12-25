# Returns and refunds

The first extension after version 1. Written before the code, and kept in step with it.

A shop takes back goods that were sent. AXIS records who asked for it, who agreed, what came back in which condition, and what the customer gets. **Every refund is simulated.** No payment service is connected and no money moves.

## Which orders

- Orders of a store that AXIS runs, completed and paid. An imported order is returned in the shop it comes from.
- Only units that were sent, and each unit once. Units in a rejected return are free again.

## States

| State     | Next                                                            |
| --------- | --------------------------------------------------------------- |
| Requested | Approve, or reject with a reason                                |
| Approved  | Receive the goods, or reject with a reason if they never arrive |
| Received  | Complete, which records the simulated refund                    |
| Completed | None                                                            |
| Rejected  | None                                                            |

## Data

`returns` holds one document per return: workspace, store, order, number (`AX-1010-R1`), status, reason, note, lines, location, amounts, mode `simulated`, version. A line holds the variant, its name at the time, the quantity, how many went back to stock, how many were damaged, and its amount.

The order keeps running sums: `returnedQuantity` and `returnedMinor` on each line, `returnedMinor` and `refundedMinor` on the order. They change only when a return is completed. The total of the order does not change.

A new stock movement, `returned`, adds units to the location that received them. Damaged units never enter stock.

## Money

- A line gives back its share of what was paid for it, after discount: amount for all units returned so far, minus the amount given back before. Rounding therefore cannot add up to more than was paid.
- Tax follows the goods in the same way. Shipping is not given back.
- The server works out the amount when the return is completed. The browser sends the amount it showed, and is refused if it is no longer right.
- An order is _refunded_ when everything that was paid went back, and _part refunded_ before that.

**Net sales** are gross sales minus discounts minus completed returns, without tax and shipping. A return counts on the day of the original order, so a period always describes the same orders. The number of orders and units sold stays. The purchase that was sent to the pixels keeps its value.

## Interface of the server

| Route                        | Permission        | Does                                |
| ---------------------------- | ----------------- | ----------------------------------- |
| `GET /returns`               | `returns:read`    | List, with the number in each state |
| `GET /returns/:id`           | `returns:read`    | One return with its history         |
| `POST /orders/:id/returns`   | `returns:request` | Request a return                    |
| `POST /returns/:id/approve`  | `returns:decide`  | Approve                             |
| `POST /returns/:id/reject`   | `returns:decide`  | Reject with a reason                |
| `POST /returns/:id/receive`  | `returns:receive` | Record what came back and where     |
| `POST /returns/:id/complete` | `returns:decide`  | Record the simulated refund         |

| Role               | Read | Request | Decide | Receive |
| ------------------ | ---- | ------- | ------ | ------- |
| Workspace owner    | Yes  | Yes     | Yes    | Yes     |
| Operations manager | Yes  | Yes     | Yes    | Yes     |
| Inventory manager  | Yes  |         |        | Yes     |
| Support agent      | Yes  | Yes     |        |         |
| Viewer             | Yes  |         |        |         |
| Marketing analyst  |      |         |        |         |

## Safety

- Every command runs in one transaction, needs an idempotency key and the version that was shown. Two people cannot return the same unit, receive twice or refund twice.
- Everything is read and written inside the workspace. A foreign ID is answered with 404.
- Every step is written to the audit log.

## Screens

- **Returns**: one tab per state with its number, and a list.
- **One return**: its lines, the refund, the reason, the history and only the steps that are possible now.
- **Order**: a button to start a return, its returns and what was refunded.
- **Sales, reports**: returns as their own figure between discounts and net sales.
- **Receipt in the shop**: what was refunded, marked as simulated.

## Tests

States and rounding without a database. Then through the API: the whole way, limits, each role, imported orders, two requests at once, repeated keys, damaged goods, the stock ledger, and sales figures against the separate Python calculation. In the browser: from the order to the refund on a computer and a phone, with an accessibility check.

## Cost

None. It adds one collection and no service, account or package.
