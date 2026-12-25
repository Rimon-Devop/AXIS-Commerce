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

Figures are calculated by MongoDB aggregation at request time from orders and balances. Nothing is precomputed. A replica set is required even locally because Phase 2 reserves stock in transactions.
