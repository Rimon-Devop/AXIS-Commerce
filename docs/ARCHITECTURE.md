# Architecture

```text
Browser ── React app ── /api/v1 ── Express
                                     │ session, CSRF, limits
                                     │ route: permission, input schema
                                     │ service: WorkspaceScope
                                     │ response schema
                                     └─ Mongoose ── MongoDB replica set
```

One process serves the API and, in production, the built web app from the same origin. A second process, the worker, does everything that waits: webhooks, syncs, imports, alerts, daily summaries and repeated event deliveries. They share only the database.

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

## A tracking event

```text
Shop, after a yes ── name, ID, products ──┐
                                          ├─ one event ── one delivery per source ── consent, paused, event on?
Checkout transaction ── value of order ───┘                      │                          │
                                                                 ├─ blocked, with the reason
                                                                 └─ simulator ── delivered, or queued for a retry
```

- `apps/web/src/shop/tracking.ts` is the only code in the shop that reports anything. It knows five events and no other receiver than AXIS.
- `services/tracking.ts` stores and joins arrivals. A purchase from the browser is accepted only if the server already has it, from the same visit.
- `services/dispatch.ts` claims a delivery, checks consent and the source again, tries, and plans the next try after 15 seconds, 1 minute and 4 minutes, each up to a fifth later. After four tries it stops. A person can add tries up to ten.
- `services/events.ts` reads the stream, the inspector and the funnel. Only delivered events that are not tests count in the funnel.

[META_ADAPTER.md](META_ADAPTER.md) says what a real connection would need.

## Background work

```text
Other shop ── signed webhook ── check the bytes ── inbox + job, one transaction ── 200
Person ────── sync, import ──── change + job, one transaction ─────────────────── 200
                                                    │
                               worker ── claim ── work ── result + end of job, one transaction
                                                    │
                                                    ├─ may work later: wait, try again, at most four times
                                                    └─ cannot work, or tries used up: stop and alert people
```

- `services/jobs.ts` adds a job in the transaction of the change that needs it. There is no job without its cause and no cause without its job.
- `worker/engine.ts` claims a job by raising its claim number, so exactly one worker gets it. The claim lasts 60 seconds and is renewed. If a worker falls silent, another one counts the try as lost and goes on. A worker that wakes up later can save nothing, because its claim number is old.
- Jobs of one shop run one after another. Different shops do not wait for each other.
- A job in several steps saves its position with each step. A sync stores its cursor with each page, an import its next order.
- `services/source-orders.ts` is the one way into AXIS for orders of another shop, whether they come by webhook or by sync. It compares the time of the last change and a fingerprint, so repeated and late news change nothing.
- A sync reads the catalogue, then every order changed since ten minutes before the cursor. Reading more than needed costs nothing, because it changes nothing.
- `SIGTERM` lets the worker finish what it began.

[WOOCOMMERCE_ADAPTER.md](WOOCOMMERCE_ADAPTER.md) describes the adapter and what is not verified.

## An order file

The upload is kept as text rows for a day. A check reads it with the chosen columns and shows what would happen, without saving an order. Confirming works only if the result is still the same. The worker then creates one order per transaction through the same code as manual orders. A unique index on store and order number makes a second one impossible.

## Team and access

`services/team.ts` creates and uses invitations. The link holds the invitation's ID and a signature made with `SESSION_SECRET`, and the database holds neither the link nor the signature. Accepting it creates or finds the account and its membership in one transaction.

Every change to a team first raises the workspace's team version in its transaction. Two changes at once therefore run one after the other, and the second one sees the first. That is how at least one owner always remains.

## Pages

The start page is part of the first script and asks the API nothing. Every other page loads its own code. For Overview and Orders that code is fetched while the session is still being checked. The API process compresses pages and scripts, but not its own answers, because packing secrets together with text from outside can reveal them.

## Demo copies

Opening the demo builds the showcase data under new IDs, with one owner and an end time. `services/demo.ts` creates, ends and removes copies.
