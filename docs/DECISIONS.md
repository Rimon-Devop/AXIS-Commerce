# Decisions

1. **One process, one origin.** The API serves the built app, so cookies stay first-party and no CORS is needed.
2. **TypeScript 6.0.** The current typescript-eslint supports versions below 6.1.
3. **Workspace in the path.** `/workspaces/{slug}/…` makes the tenant visible in every request and impossible to forget.
4. **Money in minor units, one currency per store.** Stores in different currencies are never added together.
5. **Fixed demo clock.** "Today" is 30 November 2026, 22:00 UTC, so figures and tests are stable.
6. **Own SVG chart.** Issue pins share the date axis with sales, and the chart needs no inline styles from a library. To be reviewed in Phase 4 when more charts arrive.
7. **Native controls.** `<dialog>`, `<select>` and date inputs cover Phase 1 without a component library.
8. **Libraries arrive with their need.** Form and table libraries wait for Phase 2, the worker for Phase 6.
9. **Design system inside the web app.** It becomes a package when a second app uses it.
10. **Chart teal differs from action teal.** `#00897B` separates better from the other chart colours. `#257D77` keeps white button text readable.
11. **One location per order line** in the first version, so a line is reserved completely or not at all.
12. **Imports must reconcile.** WooCommerce does not resend a failed webhook and disables one after five failures in a row, so Phase 6 also compares orders on a schedule.
