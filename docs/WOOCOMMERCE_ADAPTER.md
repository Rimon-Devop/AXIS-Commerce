# The WooCommerce adapter

**Adapter implemented, simulator tested, external sandbox not verified.** No real WooCommerce shop was ever contacted. AXIS has no field for a shop address or a key, so none can be connected by accident. This page says what the adapter does, where its format comes from and what a real test would have to show.

## What it does

- Reads orders, products and stock levels. It sends only `GET` and has no code that could change a shop.
- Receives the webhooks `order.created`, `order.updated`, `order.deleted` and `order.restored`. Others are answered and ignored.
- Compares orders with the shop on a schedule or on request, because WooCommerce does not repeat a failed webhook and switches one off after five failures in a row.

The simulator and a real shop would be read by the same code. Only the transport below `woocommerce/reader.ts` differs: `simulator.ts` answers from the database, and `http.ts` would ask a shop. Nothing in the running app uses `http.ts` yet.

## Where the format comes from

Read on 25 December 2026. Check again before connecting anything.

| Topic                                                      | Source                                                                                                                                                                                       |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Webhook headers, signature, first ping, switching off      | [Webhooks, REST API](https://developer.woocommerce.com/docs/apis/rest-api/v3/webhooks/), [Webhooks, guide](https://developer.woocommerce.com/docs/best-practices/urls-and-routing/webhooks/) |
| Order fields, `modified_after`, `dates_are_gmt`, `orderby` | [Orders](https://developer.woocommerce.com/docs/apis/rest-api/v3/orders/)                                                                                                                    |
| Products and variations                                    | [Products](https://developer.woocommerce.com/docs/apis/rest-api/v3/products/), [Product variations](https://developer.woocommerce.com/docs/apis/rest-api/v3/product-variations/)             |
| Entry page                                                 | [REST API](https://developer.woocommerce.com/docs/apis/rest-api/)                                                                                                                            |

The separate pages about authentication and paging could not be opened that day. HTTP Basic authentication over HTTPS and `page` with `per_page` are used as known from earlier versions and need a check.

## Rules

| Case                                                                  | What AXIS does                                                                                  |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Signature                                                             | HMAC-SHA256 over the exact bytes received, compared in constant time, before anything is parsed |
| The same delivery ID again                                            | Counted on the first message, not processed again                                               |
| An older `date_modified_gmt` than the stored one                      | Ignored. Late news never replaces newer                                                         |
| Status `pending`, `on-hold`                                           | Confirmed, unpaid                                                                               |
| Status `processing`                                                   | Confirmed, paid                                                                                 |
| Status `completed`                                                    | Completed, paid, sent                                                                           |
| Status `cancelled`, `refunded`, `failed`, `trash`                     | Cancelled                                                                                       |
| Another status, another currency, a line without a SKU, or extra fees | Refused with the reason. Nothing is guessed                                                     |
| Phone, addresses, notes, IP address                                   | Dropped before anything is saved. The name and email leave the message once the job is done     |
| No answer, error 5xx, or 429                                          | Tried again after about 15 seconds, 1 minute and 4 minutes, or later if the shop asks for it    |
| Refused key, unreadable answer                                        | Stopped at once and shown to people                                                             |

## Reading from a real address

`http.ts` is tested against small local servers and invented name lookups. It accepts only approved hosts over HTTPS, no port, no login and no bare IP address. It checks the address it really connects to and refuses private, local and reserved ones. It follows no redirect, stops after 10 seconds or 5 MB, and never repeats what the other server wrote.

## Repeat the contract tests

```bash
pnpm vitest run --project integration apps/api/test/woocommerce.test.ts apps/api/test/integrations.test.ts
```

`apps/api/test/fixtures/woocommerce-order.json` is the example order of the WooCommerce documentation. Its links were removed, and the empty SKU of its first line was filled with `Foo1`, because AXIS needs one. The simulator's own orders pass through the same checks.

## Before a real test

It needs the owner's approval, a throwaway shop with invented orders, and a key with read permission only.

1. Let an integration use `http.ts`, chosen by configuration and off by default. Keep the key in the server's secret store, never in the database, an answer or a log.
2. Use a webhook secret per shop. The simulated ones are derived from `SESSION_SECRET`.
3. Say "Sandbox" on every screen, never "Simulated" or "Connected".

| Step                                           | Passes when                                                          |
| ---------------------------------------------- | -------------------------------------------------------------------- |
| Save the webhook in WooCommerce                | The first ping is answered with 200                                  |
| Place, change, complete and delete one order   | AXIS shows each state, and the content matches the documented fields |
| Read more than 20 orders                       | None is missing, none is doubled                                     |
| Stop AXIS, place an order, start AXIS and sync | The order arrives                                                    |
| Use a wrong key, then a withdrawn one          | The sync stops at once, with a reason and without the key            |
| Look into the shop afterwards                  | Nothing in it was changed                                            |

## Known gaps

- A partial refund changes no amount in AXIS. A full refund shows as cancelled.
- Variations that share the stock of their product have no count of their own, so AXIS leaves their stock alone.
- A shop's stock below zero is stored as zero.
- One integration reads one store in one currency.
- AXIS cannot register the webhook in the shop, because that would be a write.
