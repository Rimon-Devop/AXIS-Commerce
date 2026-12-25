# Architecture

```text
Browser ── React app ── /api/v1 ── Express
                                     │ session, CSRF, limits
                                     │ route: permission, input schema
                                     │ service: WorkspaceScope
                                     │ response schema
                                     └─ Mongoose ── MongoDB replica set
```

One process serves the API and, in production, the built web app from the same origin. A worker for retries and automation arrives in Phase 6.

## A request

1. `http/middleware.ts` loads the session from an opaque cookie and checks every write for origin, JSON and CSRF token.
2. `http/router.ts` authorizes first and validates second. A workspace route cannot be registered without naming a permission.
3. The service receives a `WorkspaceScope`, which adds the workspace to every query and resolves stores inside it.
4. The response passes its contract schema, so fields outside the contract never leave.

A workspace or store you cannot access answers 404, the same as one that does not exist. A missing permission inside your own workspace answers 403.

## Shared packages

`commerce-domain` holds pure rules without I/O. `contracts` holds Zod schemas used by the API for validation and by the web app for types. The browser does not run the schemas, which keeps Zod out of its bundle.

## Data

Figures are calculated by MongoDB aggregation at request time from orders and balances. `services/sales.ts` holds the one definition of a sale, and Overview, Sales, reports and files all use it. Nothing is precomputed. A replica set is required even locally because transactions need one.

## A change

1. The route requires an `Idempotency-Key` and a permission.
2. `db/command.ts` opens a transaction, stores the key with a fingerprint of the request, and runs the service inside it. A repeated key returns the stored result.
3. The service checks the version the user saw, who owns the record and whether the step is allowed. The rules are pure functions in `commerce-domain`.
4. `services/stock.ts` is the only code that changes balances. It updates a balance only while the condition holds and writes the matching movement.
5. The record, its history entry, the balance and the movement are saved together or not at all.

Two people reaching for the last unit both start a transaction. MongoDB lets one finish, and the other retries, sees no stock and is refused.

## A shop order

```text
Shop ── products, quantities, expected total ── checkout
                                                  │ one transaction
                                                  ├─ order, priced from the catalogue
                                                  ├─ reservation, movement, balance
                                                  ├─ simulated payment
                                                  ├─ shopper, history
                                                  └─ receipt
Shop ── receipt token ── state of the same order after AXIS changes it
```

Manual orders and shop orders share the code that numbers, prices and reserves them. The shop runs with a `WorkspaceScope` that has no permissions. Its visitors order in a workspace they belong to, which for demo visitors is their private copy.

## Demo copies

Opening the demo builds the showcase data under new IDs, with one owner and an end time. `services/demo.ts` creates, ends and removes copies.
