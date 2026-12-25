# Case study: AXIS Commerce

**An independent concept, not a client project.** The shop, its products, its customers and its orders are invented. No real store, payment or advertising account was connected, and AXIS is not hosted yet.

![The start page at 1440 pixels](evidence/intro-1440.png)

## The problem

A shop that sells on its own site, by hand and through a second shop ends up with three versions of the truth. Stock is sold twice, sales reports do not match the orders, and the advertising account counts a purchase that the shop never saw.

## The idea

One order is one record. Everything else follows from it: the reserved stock, the payment, the customer's history, the report and the tracking event. Where two sources must agree, AXIS checks that they do and says so when they do not.

The design follows the same thought. One axis runs through the product: it marks the place in the menu, carries sales and problems on one date line, and separates what the browser reported from what the server knew.

## What it does

- **Orders and stock.** Placing an order reserves its stock in the same transaction. Sending, cancelling, receiving and moving stock each leave an entry that nobody can edit.
- **Returns.** Request, approval, arrival and a simulated refund. Net sales fall only when a return is completed.
- **Demo shop.** A small shop with its own brand and a simulated checkout. The server sets every price.
- **Sales and reports.** Figures come from the orders at the moment of asking. A report and its CSV file are made by the same code.
- **Events and consent.** Nothing is reported before a yes. The browser's and the server's copy of a purchase count once. Delivery to Meta is simulated.
- **A second shop.** Signed webhooks, repeated and late messages, retries and a sync that finds what was missed. The shop is a simulation built after WooCommerce's documentation.
- **Teams.** Six roles, invitation links that work once, and a log of every change.

## Decisions worth explaining

| Question                                 | Answer                                                                                                                  |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| How can the last item not be sold twice? | A conditional update inside a MongoDB transaction. In a test, twelve orders for one unit arrive together and one wins   |
| How is one tenant kept from another?     | Every query passes through one class that adds the workspace. A test reads the list of routes, so none can be forgotten |
| How is a figure known to be right?       | A Python script works out the totals from the raw data, without any code of the app, and the tests compare both         |
| What if a worker dies?                   | Its job is taken over after a minute. If it wakes up later, it can save nothing                                         |
| How can strangers try it safely?         | Each visitor gets a private copy, deleted after an hour                                                                 |

More in [architecture](ARCHITECTURE.md), [security](SECURITY.md) and [decisions](DECISIONS.md).

## Evidence

[Results of the last full review](evidence/PHASE_7.md) with tests, two browsers, load times and what was not tested. [Results of the returns extension](evidence/PHASE_8.md). [How to show it in two minutes](WALKTHROUGH.md).

| Order                                | Phone                                         | Event inspector                               |
| ------------------------------------ | --------------------------------------------- | --------------------------------------------- |
| ![An order](evidence/order-1440.png) | ![Orders on a phone](evidence/orders-390.png) | ![An event](evidence/event-inspector-390.png) |

## Role

A project of Noor Sikder Rimon, Raymond Studio, who owns the product, its scope and its design decisions.

## Where this helps a real shop

- A dashboard for orders and stock in several places
- WooCommerce orders and reports in one view
- Stock workflows with reservations and a full history
- Finding out why tracking and orders disagree

A real shop would first need the connection tested with its own sandbox. That has not been done.
