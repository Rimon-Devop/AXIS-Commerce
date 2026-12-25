# Phase 5 results

Recorded on 25 December 2026 on Linux with Node.js 22.24.0, MongoDB 9.0.9 as a one-node replica set, and Chromium through Playwright 1.63.0.

| Check                             | Result                           |
| --------------------------------- | -------------------------------- |
| Lint, formatting, OpenAPI in sync | Pass                             |
| Type check                        | Pass                             |
| Unit tests                        | 58 passed                        |
| Integration tests                 | 697 passed, 117 skipped          |
| End-to-end tests                  | 83 passed                        |
| Production build                  | Pass, main script 127 kB gzipped |
| `pnpm audit --prod`               | No known vulnerabilities         |

The skipped tests are generated per route for cases that do not apply.

**Delivery is simulated.** No advertising service was contacted, and nothing here shows that one would accept these events. [What a real connection needs](../META_ADAPTER.md) is written down and not built.

## Figures

Python counts these from the raw events, the visitors' answers and the order lines, without any code of the app. The API and the screens agree.

| Tarnwood Home, 17–30 November 2026 | Shop visits  | Meta simulator |
| ---------------------------------- | ------------ | -------------- |
| Page view, visits                  | 89           | 74             |
| Product view                       | 67           | 57             |
| Add to cart                        | 44           | 37             |
| Start of checkout                  | 33           | 28             |
| Purchase                           | 27           | 24             |
| Purchase value                     | 2,722.40 USD | 2,343.40 USD   |
| Blocked without consent, events    | 7            | 59             |
| Failed, events                     | 0            | 18             |

These events are invented with the rest of the demo data. A visit that agrees to both purposes and buys one mug at 24.00 raises purchases from 24 to 25 and the value to 2,367.40 USD.

## Behaviour

| Attempt                                                     | Result                                                               |
| ----------------------------------------------------------- | -------------------------------------------------------------------- |
| View, add, check out and buy after a yes                    | One purchase, arrived from server and browser with one ID            |
| Reload the receipt                                          | No further purchase                                                  |
| Send the same checkout twice                                | One order, one event                                                 |
| Five copies of one event at the same moment                 | One event, one delivery per source, four repeats                     |
| Visit and buy after a no                                    | No request about the visit. One blocked entry without value or order |
| Yes to visits only                                          | Delivered to the AXIS store, blocked for the Meta simulator          |
| Take the yes back while a delivery waits                    | Blocked, and never tried again                                       |
| An answer to the earlier privacy text                       | Counts as no answer                                                  |
| Send a price, value, currency, link or script with an event | The whole request is refused                                         |
| Report a purchase that the server does not know             | Refused. The same for a purchase of another visit                    |
| Decline the payment                                         | No order and no event                                                |
| A source that fails once                                    | Second try after 15 to 18 seconds, without anybody watching          |
| A source that always fails                                  | Stops after four tries. By hand up to ten, each in the history       |
| Three dispatchers at once, or one that stops halfway        | One try, and an interrupted one is taken up again                    |
| Pause a source while an event waits                         | Blocked, with the reason                                             |
| A test sent from AXIS                                       | Same path, marked as a test, never in the funnel                     |
| Operations, inventory, support or viewer open the module    | Refused by the API, no link on screen                                |
| A source, event or delivery of another workspace            | 404                                                                  |

A spy on the network functions of Node.js saw no connection to another host during a full purchase. In the browser, every request of the visit went to the app itself.

## Accessibility and layout

Axe found no WCAG 2.2 A or AA violations on the three screens at 360, 390, 768, 1180, 1440 and 1920 pixels, nor in the inspector and the source dialogs on a phone. Nothing overflowed. The chart is a picture of the list below it, which has the same events for the keyboard.

## Changed on earlier screens

- The privacy question has new wording, because measurement now exists. Everybody is asked again.
- A new check compares every table with its panel. The stock list, the order list and the movements of a product were a few pixels too wide at some window widths. They now adapt to the room they have.

## Limits

- Events of the demo clock run on from 17:00 for at most six hours.
- Only purchases are proven by the server. Other events are what the browser says, with prices from the catalogue.
- A visit is one browser tab. The same person in two tabs counts twice.
- Events have no deletion period besides the end of a demo copy.
- Retries run in the API process until Phase 6 brings a worker.
- Campaign links (UTM) are optional in the plan and were left out.

## Not tested

- Any real advertising service.
- Speed with a large number of events.
- Docker, Firefox, Safari, a physical phone and a screen reader.
- Any hosted environment. Nothing is deployed.

## Screens

Captured from the running app after a visit with one purchase.

| Screen            | Wide                           | Phone                                                       |
| ----------------- | ------------------------------ | ----------------------------------------------------------- |
| Events            | [1440](events-1440.png)        | [390](events-390.png), [inspector](event-inspector-390.png) |
| Failed deliveries | [1440](events-failed-1440.png) |                                                             |
| Funnel            | [1440](funnel-1440.png)        | [390](funnel-390.png)                                       |
| Sources           | [1440](sources-1440.png)       |                                                             |
| Privacy choices   |                                | [390](privacy-phase-5-390.png)                              |
