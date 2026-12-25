# Phase 6 results

Recorded on 25 December 2026 on Linux with Node.js 22.24.0, MongoDB 9.0.9 as a one-node replica set, and Chromium through Playwright 1.63.0.

| Check                                     | Result                           |
| ----------------------------------------- | -------------------------------- |
| Lint, formatting, OpenAPI in sync         | Pass                             |
| Type check                                | Pass                             |
| Unit tests                                | 74 passed                        |
| Integration tests                         | 1,001 passed, 158 skipped        |
| End-to-end tests                          | 95 passed                        |
| Production build, API and worker included | Pass, main script 129 kB gzipped |
| `pnpm audit --prod`                       | No known vulnerabilities         |

The skipped tests are generated per route for cases that do not apply.

**WooCommerce: adapter implemented, simulator tested, external sandbox not verified.** No shop was contacted. [WOOCOMMERCE_ADAPTER.md](../WOOCOMMERCE_ADAPTER.md) names the sources, the gaps and the steps of a real test.

## Figures

Python works these out from the raw data of both shops, without any code of the app. After the sync, the database and the screens agree.

| Tarnwood Dhaka                | Before the sync | After the sync |
| ----------------------------- | --------------- | -------------- |
| Orders in AXIS                | 56              | 60             |
| New, updated                  |                 | 4, 1           |
| Net sales, 1–30 November 2026 |                 | 67,154.50 BDT  |

A second sync changes nothing.

## Webhooks and syncs

| Attempt                                                  | Result                                                      |
| -------------------------------------------------------- | ----------------------------------------------------------- |
| A signed new order                                       | 200 at once, saved by the worker                            |
| One byte changed, wrong secret, or no signature          | 401, nothing saved                                          |
| Unknown or paused address                                | 404, the same for both                                      |
| The same delivery twice, also at the same moment         | One order, the second is counted                            |
| Old news after new                                       | Ignored and shown as older                                  |
| A message that never arrives                             | Found by the next sync                                      |
| An order in another currency                             | Stops after one try, one alert, can be repeated or closed   |
| A shop that does not answer once                         | Second try after about 16 seconds, without anybody watching |
| A shop that never answers                                | Stops after four tries, one alert. A later sync closes it   |
| Too many requests                                        | Waits as long as the shop asks                              |
| Orders changed in the same second, over several pages    | None missed                                                 |
| A stop between two pages                                 | Goes on from the last saved page                            |
| Jobs, integrations, files or alerts of another workspace | 404                                                         |

## Worker

The built programs were run as separate processes. The worker was killed with `SIGKILL`, a webhook was sent, and it waited while Activity said that the worker was not running. A new worker saved the order within four seconds. `SIGTERM` ended both programs with exit code 0. That a job is not lost when its worker dies in the middle, and that a worker coming back late saves nothing, is covered by tests inside one process.

## Order files

| Attempt                                             | Result                                                |
| --------------------------------------------------- | ----------------------------------------------------- |
| Five lines with one unknown SKU and one wrong price | Two orders ready, two refused with line and reason    |
| Import                                              | Two orders with reserved stock                        |
| The same file again                                 | Nothing left to import                                |
| Two files with the same order confirmed together    | One order                                             |
| Price or stock changes after the check              | Confirming is refused until the file is checked again |
| A stop halfway                                      | Goes on with the next order                           |
| Not UTF-8, too large, or no rows                    | Refused with the reason                               |

## Accessibility and layout

Axe found no WCAG 2.2 A or AA violations on the new screens at 360, 390, 768, 1180, 1440 and 1920 pixels, nor in the settings dialog, the alerts and a checked file on a phone. Nothing overflowed. A wide order file scrolls inside its panel.

## Changed on earlier screens

- The top bar has alerts, and the menu has Integrations, Activity and Automations.
- "Out of date" on the Overview opens the integration.
- Failed event deliveries are repeated by the worker instead of the API process. Without a running worker they wait.

## Limits

- No real shop can be connected, and the plan's route for adding an integration was left out for that reason.
- Orders with extra fees, plugin statuses or lines without a SKU are refused. A partial refund changes no amount.
- Alerts appear inside AXIS only.
- The demo clock stands still, so a demo copy gets one daily summary.
- No n8n workflow was made. It needs separate approval.
- Settings, team and audit log screens are not built.

## Not tested

- A WooCommerce shop or sandbox of any kind.
- Speed with a large number of jobs, and workers on several machines.
- Docker, Firefox, Safari, a physical phone and a screen reader.
- Any hosted environment. Nothing is deployed.

## Screens

Captured from the running app with demo data.

| Screen                       | Wide                                | Phone                      |
| ---------------------------- | ----------------------------------- | -------------------------- |
| Integrations                 | [1440](integrations-1440.png)       |                            |
| One integration, out of date | [1440](integration-before-1440.png) |                            |
| The same after a sync        | [1440](integration-1440.png)        | [390](integration-390.png) |
| Activity                     | [1440](activity-1440.png)           | [390](activity-390.png)    |
| A job that failed            | [1440](job-failed-1440.png)         |                            |
| An order file, checked       | [1440](import-1440.png)             | [390](import-390.png)      |
| Automations and alerts       | [1440](alerts-1440.png)             | [390](automations-390.png) |
