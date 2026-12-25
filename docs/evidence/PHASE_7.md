# Phase 7 results

Recorded on 25 December 2026 on Linux with Node.js 22.24.0, MongoDB 9.0.9 as a one-node replica set, Chromium 159 through Playwright 1.63.0, and Firefox 162.0.

| Check                                     | Result                                             |
| ----------------------------------------- | -------------------------------------------------- |
| Lint, formatting, OpenAPI in sync         | Pass                                               |
| Type check                                | Pass                                               |
| Unit tests                                | 74 passed                                          |
| Integration tests                         | 1,096 passed, 179 skipped                          |
| End-to-end tests in Chromium              | 100 passed                                         |
| Main journey in Firefox                   | 6 of 6 steps passed                                |
| Production build, API and worker included | Pass, main script 125 kB gzipped                   |
| `pnpm audit --prod`                       | No known vulnerabilities                           |
| Rehearsal of a production start           | Pass, see [deployment](../DEPLOYMENT.md#rehearsal) |

The skipped tests are generated per route for cases that do not apply.

## Plan against product

| Found                                                              | Done                                                               |
| ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| No settings, team, invitations, account or audit log               | Built                                                              |
| No public start page                                               | Built from captures of the app                                     |
| The history did not name the order or product it was about         | Every entry of the log names its subject                           |
| A hosted demo could not be filled, because seeding is local        | `pnpm seed --first` fills an empty database and deletes nothing    |
| An owner who lost access could return through their own invitation | Their open links are withdrawn with their access                   |
| The shop and the Overview jumped while loading on a phone          | Space is kept from the start                                       |
| Pages were sent uncompressed                                       | Pages and scripts are compressed                                   |
| Adding an integration by hand, n8n, a real shop                    | Left out on purpose. Each needs an account and its own approval    |
| Returns, suppliers, discount codes, shipping, more connectors      | Later extensions. Those named in the app are plain text, not links |

## Speed of pages

`tests/e2e/measure.ts`, seeded demo data, everything on one machine, three loads without a cache, middle value. The phone is imitated: a processor four times slower, 1.6 Mbit/s and 150 ms delay. The plan asks for LCP up to 2.5 s, CLS up to 0.1 and an answer to a tap within 200 ms.

| Screen     | Phone LCP  | Phone CLS | Phone tap | Desktop LCP | Desktop CLS | Desktop click |
| ---------- | ---------- | --------- | --------- | ----------- | ----------- | ------------- |
| Start page | 1.88 s     | 0.000     |           | 0.46 s      | 0.001       |               |
| Demo shop  | 2.05 s     | 0.001     |           | 0.62 s      | 0.012       |               |
| Overview   | **2.60 s** | 0.003     | 96 ms     | 1.02 s      | 0.004       | 32 ms         |
| Orders     | 2.48 s     | 0.000     | 24 ms     | 0.96 s      | 0.000       | under 16 ms   |

Before the fixes the shop had a CLS of 0.284 on the phone and the Overview 0.160 with an LCP of 2.87 s. **The Overview still misses the goal by a tenth of a second** on a first visit with this slow connection. These are laboratory values. Nothing was measured with real visitors or on a real phone.

## Speed of the API

`scripts/measure-api.ts`, one store with 50,250 orders, 40 requests each, one after another, on the same machine.

| Request                     | Middle | 95 of 100 within |
| --------------------------- | ------ | ---------------- |
| Overview figures, one month | 18 ms  | 24 ms            |
| Overview chart, one month   | 38 ms  | 47 ms            |
| Orders, first page          | 33 ms  | 50 ms            |
| Orders, search              | 225 ms | 317 ms           |
| One order                   | 15 ms  | 18 ms            |
| Order queues                | 175 ms | 217 ms           |
| Sales by day, one year      | 314 ms | 410 ms           |
| Sales by product, one year  | 222 ms | 276 ms           |
| Report by day, one year     | 268 ms | 327 ms           |
| Inventory                   | 17 ms  | 25 ms            |
| Audit log                   | 11 ms  | 14 ms            |

Search and the queues read every order of the store. That is fine at this size and would need its own index at a much larger one. Many visitors at once were not measured.

## Team and access

| Attempt                                            | Result                          |
| -------------------------------------------------- | ------------------------------- |
| One link used by two people at the same moment     | One joins                       |
| Expired, withdrawn, used, altered or invented link | The same answer for all         |
| Two owners remove each other at once               | One succeeds, one owner remains |
| Somebody raises their own role                     | Refused                         |
| A smaller role while the person is signed in       | Holds from the next request     |
| Password changed                                   | Every other session ends        |
| A person invited into a demo copy                  | Deleted with it                 |

## Accessibility and layout

Axe found no WCAG 2.2 A or AA violations on the start page and the new screens at 360, 390, 768, 1180, 1440 and 1920 pixels. Nothing overflowed. Browser tests use the keyboard for the skip link, the chart, the menu and the dialogs, which hold the focus and give it back.

## Secrets and authorship

A search through every committed change found no key, token or real password. The passwords and secrets in it belong to tests that run on a local machine. Every commit has the owner as author and committer.

## Limits

- Nothing is hosted, and no hosting company was tried.
- No email is sent. An owner passes an invitation link on by hand.
- Tracking events and the audit log have no end date yet.
- AXIS has not been used by a real shop. Nobody outside the project has reviewed its security.

## Not tested

- Safari and WebKit, which were not available, a physical phone and a screen reader.
- Docker, because no Docker service was available.
- Many visitors at once, and a real store, payment, advertising or email service.

## Screens

Captured from the running app with demo data.

| Screen            | Wide                              | Phone                   |
| ----------------- | --------------------------------- | ----------------------- |
| Start page        | [1440](intro-phase-7-1440.png)    | [390](intro-390.png)    |
| Settings          | [1440](settings-1440.png)         | [390](settings-390.png) |
| Team              | [1440](team-1440.png)             | [390](team-390.png)     |
| A new invitation  | [1440](invitation-link-1440.png)  |                         |
| Accepting it      |                                   | [390](invite-390.png)   |
| Audit log         | [1440](audit-1440.png)            | [390](audit-390.png)    |
| Your account      | [1440](account-1440.png)          | [390](account-390.png)  |
| Overview, Firefox | [1440](firefox-overview-1440.png) |                         |
