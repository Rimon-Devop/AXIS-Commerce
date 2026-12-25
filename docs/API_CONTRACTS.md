# API

The full reference is [openapi.json](openapi.json), generated from the registered routes with `pnpm openapi`. `pnpm lint` fails when it is out of date.

All paths start with `/api/v1`. Workspace paths start with `/workspaces/{workspaceSlug}`.

| Method and path                                                                                                                 | Access                                         |
| ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `GET /health`, `GET /ready`                                                                                                     | public                                         |
| `POST /auth/login`                                                                                                              | public                                         |
| `POST /demo/sessions`                                                                                                           | public                                         |
| `GET /auth/session`                                                                                                             | session                                        |
| `POST /auth/logout`                                                                                                             | session                                        |
| `GET /public/stores/{slug}/catalog`, `/products/{slug}`, `/cart?items=`                                                         | public                                         |
| `POST /public/stores/{slug}/checkout`                                                                                           | session                                        |
| `POST /public/stores/{slug}/events`                                                                                             | session                                        |
| `GET /public/orders/{receiptToken}`                                                                                             | public                                         |
| `POST /webhooks/woocommerce/{address}`                                                                                          | signature                                      |
| `GET …`                                                                                                                         | `workspace:read`                               |
| `GET …/dashboard/summary`                                                                                                       | `overview:read`                                |
| `GET …/dashboard/series`                                                                                                        | `overview:read`                                |
| `GET …/dashboard/channels`                                                                                                      | `overview:read`                                |
| `GET …/dashboard/attention`                                                                                                     | `overview:read`                                |
| `GET …/dashboard/low-stock`                                                                                                     | `overview:read`                                |
| `GET …/orders`, `…/orders/queues`, `…/orders/{id}`, `…/fulfillment`                                                             | `orders:read`                                  |
| `GET …/customer-options`                                                                                                        | `orders:write`                                 |
| `POST …/orders`, `…/orders/quote`, `PATCH …/orders/{id}`                                                                        | `orders:write`                                 |
| `POST …/orders/{id}/confirm`, `/payment`, `/fulfill`, `/cancel`                                                                 | `orders:write`                                 |
| `POST …/orders/{id}/notes`                                                                                                      | `orders:note`                                  |
| `GET …/returns`, `…/returns/{id}`                                                                                               | `returns:read`                                 |
| `POST …/orders/{id}/returns`                                                                                                    | `returns:request`                              |
| `POST …/returns/{id}/approve`, `/reject`, `/complete`                                                                           | `returns:decide`                               |
| `POST …/returns/{id}/receive`                                                                                                   | `returns:receive`                              |
| `GET …/sales/summary`, `/trend`, `/channels`, `/products`                                                                       | `reports:read`                                 |
| `GET …/reports/table`                                                                                                           | `reports:read`, and `orders:read` for orders   |
| `GET …/reports/exports`, `POST …/reports/exports`                                                                               | `reports:export`, and `orders:read` for orders |
| `GET …/pixel-configs`, `…/tracking/diagnostics`, `…/tracking/events`, `…/tracking/events/{id}`, `…/tracking/funnel`             | `pixels:read`                                  |
| `POST …/pixel-configs`, `PATCH …/pixel-configs/{id}`, `POST …/pixel-configs/{id}/test`, `POST …/tracking/deliveries/{id}/retry` | `pixels:write`                                 |
| `GET …/integrations`, `…/integrations/{id}`                                                                                     | `integrations:read`                            |
| `PATCH …/integrations/{id}`                                                                                                     | `integrations:write`                           |
| `POST …/integrations/{id}/test`, `/sync`, `/scenarios`                                                                          | `integrations:run`                             |
| `GET …/imports`, `…/imports/{id}`, `POST …/imports`, `…/imports/{id}/check`, `/commit`                                          | `imports:write`                                |
| `GET …/activity`, `…/activity/{id}`, `…/automations`                                                                            | `activity:read`                                |
| `POST …/activity/{id}/retry`, `/close`                                                                                          | `activity:retry`                               |
| `PATCH …/automations`                                                                                                           | `automations:write`                            |
| `GET …/notifications`                                                                                                           | `workspace:read`, only alerts for the own role |
| `POST …/notifications/{id}/read`                                                                                                | `notifications:write`                          |
| `GET …/customers`, `…/customers/{id}`                                                                                           | `customers:read`                               |
| `PATCH …/customers/{id}/tags`, `POST …/customers/{id}/notes`                                                                    | `customers:write`                              |
| `GET …/products`, `…/products/{id}`, `…/variants`                                                                               | `products:read`                                |
| `POST …/products`, `…/products/{id}/status`, `…/products/{id}/variants`                                                         | `products:write`                               |
| `PATCH …/products/{id}`, `…/variants/{id}`                                                                                      | `products:write`                               |
| `GET …/inventory`, `…/inventory/movements`, `…/inventory/reconciliation`, `…/locations`                                         | `inventory:read`                               |
| `POST …/inventory/receive`, `/adjust`, `/transfer`, `PATCH …/inventory/{id}`                                                    | `inventory:write`                              |
| `POST …/locations`, `PATCH …/locations/{id}`                                                                                    | `locations:write`                              |
| `GET …/settings`, `PATCH …/preferences`                                                                                         | `workspace:read`, `preferences:write`          |
| `PATCH …/settings`, `PATCH …/stores/{id}`                                                                                       | `settings:write`                               |
| `GET …/members`                                                                                                                 | `team:read`                                    |
| `PATCH …/members/{id}`, `POST …/invitations`, `…/invitations/{id}/withdraw`                                                     | `team:write`                                   |
| `GET …/audit-log`                                                                                                               | `audit:read`                                   |
| `POST /invites/lookup`, `/invites/accept`                                                                                       | public, with the token of the link             |
| `GET /account`, `PATCH /account`, `POST /account/password`, `/account/sign-out-others`                                          | session                                        |

`health` and `ready` are infrastructure checks and are not in the OpenAPI file.

## Conventions

- Writes need JSON, our own `Origin`, and `X-CSRF-Token` once signed in. The token comes with the session.
- Every write in a workspace needs an `Idempotency-Key` of 16 to 64 letters, digits, `-` or `_`. Repeating the same request returns the first result. A key used for something else answers 409 `KEY_REUSED`.
- Edits send the `version` they are based on. An older version answers 409 `CHANGED_ELSEWHERE`.
- Amounts in requests and responses are whole minor units. The server calculates every total, and `quote` shows them before an order exists.
- Dates are store-local days, `YYYY-MM-DD`, both ends included, 366 at most.
- Order and movement lists return `nextCursor`. Send it back as `cursor`. `null` means the end. Products and stock take `page` and `limit`.
- Unknown query parameters are refused.

The shop sends `items` and `expectedTotalMinor`. The total is only compared, never used. The cart is a `GET` with `items=MUG-SAND:2,BWL-OAT:1`, because it changes nothing.

The shop reports up to 20 events at once, each with an ID, its age in milliseconds and what the visitor allowed. A price, value, currency or address is an unknown field and refuses the whole request. The answer says for each event whether it was `stored`, `joined`, `repeated`, `blocked` or `refused`. An empty list with a "no" takes consent back.

`POST …/reports/exports` answers with a CSV file: UTF-8 with a byte order mark, amounts as plain decimals, shares and changes in percent. It takes the filters of `reports/table` without paging.

`POST …/imports` takes the file itself as `text/csv`, with `store` and `name` in the address. It is the only write in a workspace that is not JSON. `check` returns a fingerprint of the result, and `commit` must send it back.

The webhook address takes any content, because its signature covers the exact bytes. It answers 200 with `accepted`, `duplicate`, `ignored` or `pong`, 401 for a wrong signature and 404 for an unknown or paused address.

There is no route to add an integration. The plan names one, but it would need an address and keys of a real shop, and connecting one is not approved.

Refusals with their own code include `INSUFFICIENT_STOCK`, `INVALID_TRANSITION`, `PAYMENT_REQUIRED`, `SOURCE_OWNED` for imported records, `ARCHIVED`, `LOCATION_CLOSED`, `LOCATION_IN_USE`, `PRICES_CHANGED`, `PAYMENT_DECLINED`, `EXPORT_TOO_LARGE`, `ALREADY_RUNNING`, `PAUSED`, `BAD_SIGNATURE`, `DEMO_COPY_NEEDED` and `DEMO_LIMIT`.

Every error has the same shape:

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "Some values are not valid.",
    "requestId": "07c1a5e7-a570-41ef-914e-a48e9ed51709",
    "fieldErrors": [{ "path": "from", "message": "Use a real date in YYYY-MM-DD format." }]
  }
}
```
