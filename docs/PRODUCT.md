# Product

AXIS gives a small retail team one place to see what sold, what is waiting and what is about to run out.

## People and access

| Role               | Overview | Orders |
| ------------------ | -------- | ------ |
| Workspace owner    | Yes      | Yes    |
| Operations manager | Yes      | Yes    |
| Inventory manager  | Yes      | Yes    |
| Marketing analyst  | Yes      | No     |
| Support agent      | No       | Yes    |
| Viewer (demo)      | Yes      | Yes    |

The API enforces this table. The web app only follows it. Support agents have no screen of their own until Phase 2.

## Metric definitions

| Metric                | Meaning                                                                                      |
| --------------------- | -------------------------------------------------------------------------------------------- |
| Net merchandise sales | Merchandise after discounts, without shipping or tax                                         |
| Orders                | Confirmed and completed orders placed in the dates. Drafts and cancelled orders are left out |
| Average order         | Net merchandise sales divided by orders. No value when there are no orders                   |
| To fulfill            | Confirmed or completed orders with items still to send, now, whatever dates are selected     |
| Late                  | To fulfill, and placed more than 48 hours ago                                                |
| Low stock             | Available (on hand minus reserved) at or below the reorder point                             |
| Out of date           | An imported store with no sync for over 24 hours                                             |

Unpaid orders count towards sales. Returns are not modelled yet, so "net" does not subtract them.

Days follow the store's own time zone. The comparison is the period of equal length immediately before.

## Demo

Tarnwood is an invented homeware business with a US store in dollars and a Dhaka store in taka. A second workspace, Northgate, exists to prove isolation. The demo clock is fixed at 30 November 2026, 22:00 UTC, so figures never drift. Demo visitors share one read-only account and get a 60 minute session.
