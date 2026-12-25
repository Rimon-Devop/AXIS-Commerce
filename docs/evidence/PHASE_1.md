# Phase 1 results

Recorded on 25 December 2026 on Linux with Node.js 22.24.0, MongoDB 9.0.9 as a one-node replica set, and Chromium through Playwright 1.63.0.

| Check                             | Result                           |
| --------------------------------- | -------------------------------- |
| Lint, formatting, OpenAPI in sync | Pass                             |
| Type check                        | Pass                             |
| Unit tests                        | 20 passed                        |
| Integration tests                 | 116 passed, 1 skipped            |
| End-to-end tests                  | 28 passed                        |
| Production build                  | Pass, main script 118 kB gzipped |
| `pnpm audit --prod`               | No known vulnerabilities         |
| Production server, seed, refusal  | Run by hand, pass                |

The skipped test is the foreign-store check on the one workspace route that takes no store.

## Figures for 1 to 30 November 2026

Calculated in Python from the raw seed and matched by the API and the screen.

| Store          | Net sales  | Orders | Average order | Previous period |
| -------------- | ---------- | ------ | ------------- | --------------- |
| Tarnwood Home  | $10,669.70 | 103    | $103.59       | $12,017.60      |
| Tarnwood Dhaka | ৳62,754.50 | 29     | ৳2,163.95     | ৳63,438.50      |

## Accessibility and layout

Axe found no WCAG 2.2 A or AA violations on sign-in and Overview at 360, 390, 768, 1180, 1440 and 1920 pixels, nor in the open menu and date panel. Nothing overflowed. Keyboard use, focus return, the skip link, touch target height, reduced motion and a 200% zoom layout are tested.

## Found and fixed on the way

- Signing out left the old screen open.
- One inlined font was blocked by the content security policy.
- An impossible date such as 30 February caused a server error instead of a clear message.
- Two buttons had accessible names that did not include their visible text.

## Not tested

- The Docker setup. Docker was not running on the test machine, so MongoDB ran directly.
- Firefox, Safari, a physical phone and a screen reader.
- Load, and response times under load.
- Any hosted environment. Nothing is deployed.

## Screens

Captured from the running app with the demo account: [1440](overview-1440.png), [768](overview-768.png), [390](overview-390.png) and [sign-in](sign-in-1440.png).
