# AXIS Commerce

A multi-channel commerce back office: orders, stock and sales in one workspace. Built with MongoDB, Express, React, Node.js and TypeScript.

![The start page at 1440 pixels](docs/evidence/intro-1440.png)

**Status: all planned phases and one extension, returns, are built. Nothing is hosted.** The Overview, sales, orders, fulfillment, returns, products, inventory, customers, reports with CSV export, pixels and events, integrations, order files, activity, automations, settings, team and audit log work against a real database, and a demo shop sends its orders and consented events into them. Purchasing is not built and appears in the app only as labelled plain text. All data is invented. No payment, store, ad account or email provider is connected. Payments, refunds, the second shop and event delivery are simulated.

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

Load the demo data. This deletes what is in the database, so it only runs on a local one. `pnpm seed --first` fills an empty database anywhere and deletes nothing. It prints a password for the sample accounts.

```bash
pnpm seed
```

```bash
pnpm dev
```

This starts the API, the worker and the web app. Open http://localhost:5173 and choose **Open the demo**. You get a private copy that you can change, deleted when you leave or after an hour. The demo shop is at http://localhost:5173/shop/tarnwood-home. An order placed there appears in AXIS with its stock on hold. Say yes to its privacy question to watch your visit arrive under **Pixels and events**. Open **Integrations** to let something happen in the simulated second shop, and **Activity** to see how the worker deals with it. To work on the original data, sign in as `owner@example.test` with the password that `pnpm seed` printed.

To run the production build instead, set `APP_ORIGIN=http://localhost:4000`, then run `pnpm build`, `pnpm start` and, in another terminal, `pnpm start:worker`. Without the worker, webhooks and syncs wait and nothing is lost.

## Checks

| Command                 | What it covers                                                       |
| ----------------------- | -------------------------------------------------------------------- |
| `pnpm lint`             | ESLint, formatting, and that `docs/openapi.json` matches the routes  |
| `pnpm typecheck`        | API, web and end-to-end code                                         |
| `pnpm test`             | Money, dates, metrics, consent, retries, CSV, formatting and filters |
| `pnpm test:integration` | API on a real MongoDB replica set                                    |
| `pnpm test:e2e`         | Built app in Chromium. Run `pnpm build` first                        |
| `pnpm fixtures`         | Recalculates expected totals in Python. Needs Python 3.9 or newer    |

Three more scripts need no `pnpm` command of their own and say at their top how to start them: `tests/e2e/firefox.ts` runs the main journey in Firefox, `tests/e2e/measure.ts` measures how fast pages load, and `scripts/measure-api.ts` measures the API with 50,000 orders.

The database tests start their own MongoDB. To use an installed one, set `MONGOMS_SYSTEM_BINARY` to its `mongod`.

## Layout

```text
apps/api                  Express API, worker, data models, seed
apps/web                  React app, design system and demo shop
packages/commerce-domain  Money, calendar, metric and CSV rules
packages/contracts        Request and response schemas, roles
scripts                   Local database, fixtures, OpenAPI
tests                     End-to-end tests and expected totals
docs                      Design, architecture and evidence
```

## Documentation

[Case study](docs/CASE_STUDY.md), [two-minute walkthrough](docs/WALKTHROUGH.md), [deployment and costs](docs/DEPLOYMENT.md), [product](docs/PRODUCT.md), [design system](docs/DESIGN_SYSTEM.md), [architecture](docs/ARCHITECTURE.md), [data model](docs/DATA_MODEL.md), [returns](docs/RETURNS.md), [API](docs/API_CONTRACTS.md), [security](docs/SECURITY.md), [WooCommerce adapter](docs/WOOCOMMERCE_ADAPTER.md), [what a real Meta adapter needs](docs/META_ADAPTER.md), [tests](docs/TEST_PLAN.md), [assets](docs/ASSET_REGISTER.md), [roadmap](docs/ROADMAP.md), [decisions](docs/DECISIONS.md), results of [Phase 1](docs/evidence/PHASE_1.md), [Phase 2](docs/evidence/PHASE_2.md), [Phase 3](docs/evidence/PHASE_3.md), [Phase 4](docs/evidence/PHASE_4.md), [Phase 5](docs/evidence/PHASE_5.md), [Phase 6](docs/evidence/PHASE_6.md), [Phase 7](docs/evidence/PHASE_7.md) and [Phase 8](docs/evidence/PHASE_8.md).

## Author

Noor Sikder Rimon
