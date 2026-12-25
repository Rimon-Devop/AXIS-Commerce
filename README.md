# AXIS Commerce

A multi-channel commerce back office: orders, stock and sales in one workspace. Built with MongoDB, Express, React, Node.js and TypeScript.

![The demo shop at 1440 pixels](docs/evidence/shop-1440.png)

**Status: Phase 4 of 7.** The Overview, sales, orders, fulfillment, products, inventory, customers and reports with CSV export work against a real database, and a demo shop sends its orders into them. Pixels and integrations are planned and appear in the app only as labelled plain text. All data is invented. No payment, store, ad account or email provider is connected.

## Run it

You need Node.js 22.22 or newer, pnpm 10 and either Docker or an internet connection for a one-time MongoDB download.

```bash
pnpm install
```

```bash
cp .env.example .env
```

Set `SESSION_SECRET` in `.env` to the output of:

```bash
openssl rand -base64 48
```

Start MongoDB as a one-node replica set with Docker:

```bash
pnpm db:up
```

Or without Docker, in its own terminal:

```bash
pnpm db:local
```

Load the demo data. This deletes what is in the database, so it only runs on a local one. It prints a password for the sample accounts.

```bash
pnpm seed
```

```bash
pnpm dev
```

Open http://localhost:5173 and choose **Open the demo**. You get a private copy that you can change, deleted when you leave or after an hour. The demo shop is at http://localhost:5173/shop/tarnwood-home. An order placed there appears in AXIS with its stock on hold. To work on the original data, sign in as `owner@example.test` with the password that `pnpm seed` printed.

To run the production build instead, set `APP_ORIGIN=http://localhost:4000`, then run `pnpm build` and `pnpm start`.

## Checks

| Command                 | What it covers                                                      |
| ----------------------- | ------------------------------------------------------------------- |
| `pnpm lint`             | ESLint, formatting, and that `docs/openapi.json` matches the routes |
| `pnpm typecheck`        | API, web and end-to-end code                                        |
| `pnpm test`             | Money, dates, metrics, CSV, formatting and filters                  |
| `pnpm test:integration` | API on a real MongoDB replica set                                   |
| `pnpm test:e2e`         | Built app in Chromium. Run `pnpm build` first                       |
| `pnpm fixtures`         | Recalculates expected totals in Python. Needs Python 3.9 or newer   |

The database tests start their own MongoDB. To use an installed one, set `MONGOMS_SYSTEM_BINARY` to its `mongod`.

## Layout

```text
apps/api                  Express API, data models, seed
apps/web                  React app, design system and demo shop
packages/commerce-domain  Money, calendar, metric and CSV rules
packages/contracts        Request and response schemas, roles
scripts                   Local database, fixtures, OpenAPI
tests                     End-to-end tests and expected totals
docs                      Design, architecture and evidence
```

## Documentation

[Product](docs/PRODUCT.md), [design system](docs/DESIGN_SYSTEM.md), [architecture](docs/ARCHITECTURE.md), [data model](docs/DATA_MODEL.md), [API](docs/API_CONTRACTS.md), [security](docs/SECURITY.md), [tests](docs/TEST_PLAN.md), [assets](docs/ASSET_REGISTER.md), [roadmap](docs/ROADMAP.md), [decisions](docs/DECISIONS.md), results of [Phase 1](docs/evidence/PHASE_1.md), [Phase 2](docs/evidence/PHASE_2.md), [Phase 3](docs/evidence/PHASE_3.md) and [Phase 4](docs/evidence/PHASE_4.md).

## Author

Noor Sikder Rimon
