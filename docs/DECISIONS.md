# Decisions

1. **One process, one origin.** The API serves the built app, so cookies stay first-party and no CORS is needed.
2. **TypeScript 6.0.** The current typescript-eslint supports versions below 6.1.
3. **Workspace in the path.** `/workspaces/{slug}/…` makes the tenant visible in every request and impossible to forget.
4. **Money in minor units, one currency per store.** Stores in different currencies are never added together.
5. **Fixed demo clock.** "Today" is 30 November 2026, 22:00 UTC, so figures and tests are stable.
6. **Own SVG chart.** Issue pins share the date axis with sales, and the chart needs no inline styles from a library. To be reviewed in Phase 4 when more charts arrive.
7. **Native controls.** `<dialog>`, `<select>` and date inputs cover Phase 1 without a component library.
8. **Libraries arrive with their need.** The worker waits for Phase 6.
9. **Design system inside the web app.** It becomes a package when a second app uses it.
10. **Chart teal differs from action teal.** `#00897B` separates better from the other chart colours. `#257D77` keeps white button text readable.
11. **One location per order line** in the first version, so a line is reserved completely or not at all.
12. **Imports must reconcile.** WooCommerce does not resend a failed webhook and disables one after five failures in a row, so Phase 6 also compares orders on a schedule.
13. **Stock changes in transactions.** The balance is changed only if it still allows it, together with its movement, the order and the history. If one part fails, none is saved.
14. **A key on every write.** The browser sends an `Idempotency-Key`. Repeating a request returns the first result, and using a key for something else is refused.
15. **A version on every edit.** If someone else changed the record, the edit is refused and the screen shows the current values.
16. **Payment before sending.** The approved plan leaves the order of these steps open. Cash on delivery would need this to change.
17. **Transfer and adjust sit on the stock row**, not at the top of the page, because both act on one product at one location.
18. **No "Incoming" column, export or column chooser.** Nothing in this version records incoming stock. Export belongs to reports in Phase 4.
19. **Order and movement lists grow with "Show older".** New orders arrive while someone reads, and numbered pages would repeat or skip rows. Products and stock use numbered pages.
20. **No form or table library.** Native form fields, server-side errors and server-side paging covered what Phase 2 needed.
21. **Actions happen in dialogs** that name the effect before it happens. Creating an order or a product has its own page.
22. **A private copy per demo visitor**, instead of one shared demo with undo. Visitors can change everything and never meet each other's data. A copy keeps the address of the original, so links and screens are the same.
23. **The shop needs a copy only for the first order.** Looking around costs no database space.
24. **No customer details at checkout.** A demo form with a name and address would collect real ones. Each visitor gets one made-up shopper, so a second order adds to the same history.
25. **Rendered pictures.** Free museum photographs were considered, but they show antiques that would pass for our products. The models show exactly what each product is said to be.
26. **The shop is Tarnwood Home.** The plan prefers the Harvest & Hive brand if its use is approved. It was not, so the invented brand that already owns the stock is used.
27. **The privacy choice stays on the device** with a version and a date. The server has no use for it before Phase 5.
28. **Customer orders on one page.** The page lists the latest 50. The order search finds the rest.
29. **The own chart stays.** This closes the review in decision 6. Sales needs the same line chart as the Overview, so both share one component and no library was added.
30. **No change without complete earlier records.** A store that opened mid-period would otherwise seem to grow enormously.
31. **Table and file come from one function**, so they cannot differ. The table is a preview of the file.
32. **An export is a `POST`.** It leaves an entry in the history, so it needs the same protection as other writes and cannot be started by a link.
33. **Too long is refused.** A file that ends early looks complete and gives wrong totals.
34. **Weeks are counted from the first chosen day**, not from Monday, so both periods split the same way. A shorter last week is named under the chart.
35. **One record per event, one per delivery.** An event keeps every arrival, and each source gets its own delivery. Unique indexes make a second one impossible, also when copies arrive at the same moment.
36. **AXIS joins the copies itself.** The service behind a source gets one event and does not have to recognise duplicates.
37. **The purchase event is saved with the order**, in the same transaction. There is no order without its event and no event without its order. The browser can only confirm it.
38. **Without consent only the decision is kept.** A blocked purchase has a random ID and no value, order or visit. The team sees how often it happens and nothing about whom.
39. **Consent is asked again.** The purposes changed from "nothing is measured yet" to real measurement inside the demo, so an earlier yes no longer counts.
40. **Two kinds of source.** The AXIS event store needs a yes to visits, the simulated Meta pixel a yes to advertising. A rule can be made stricter, never weaker.
41. **Failures can be chosen.** A source accepts, fails once or always fails, so retries can be shown without a real service.
42. **Events wait in the tab** until the visitor has a private copy. Looking around still costs no database space, and nobody writes to the shared showcase.
43. **Retries run in the API process** every five seconds until the worker arrives in Phase 6. Since then the worker runs them. Each try is claimed first, so several processes can share the work.
44. **Event time moves on.** The demo clock stands still, so events use the time since the copy was made. Otherwise a whole visit would happen in one instant.
45. **No campaign links (UTM).** The plan leaves them optional. Without real campaigns they would only show invented results.
46. **MongoDB is the queue.** A job is saved in the transaction that causes it, which no separate queue could offer. The load of this app does not need one.
47. **A claim number decides who owns a job.** Time alone cannot: a worker that slept would believe its lease is still good.
48. **Failures are sorted.** What waiting may repair is tried four times. What it cannot repair stops at once, so people hear of it in seconds.
49. **One unusable order does not stop a sync.** It is counted and named, and the rest goes on.
50. **Late news is compared by the shop's own time of change**, not by arrival.
51. **The next page starts from the last change**, not from a page number. Orders that change during a sync would otherwise shift the pages and be skipped.
52. **No form for a real shop.** A field for an address and keys that must not be used would be a control that does nothing. The screen says what is missing instead.
53. **Things can happen in the simulated shop.** Buttons cause a new, repeated, late, lost, forged or unusable message. The messages take the same path as real ones, with a real signature.
54. **A file never sets a price.** A different price refuses the order, so a file cannot become a way around the catalogue.
55. **Alerts stay inside AXIS.** Sending email or SMS needs a service and approval.
56. **A low-stock alert needs a recovery before the next one**, so stock moving around its limit does not flood anybody.
57. **No n8n workflow.** The plan allows one only after separate approval. The worker covers every rule of this phase.
58. **An invitation is a link, not an email.** AXIS may not send mail. The owner copies the link, and its token stands behind `#`, which browsers do not send to servers.
59. **Nobody changes their own access.** It prevents locking oneself out and raising one's own rights with one rule.
60. **Currency and time zone cannot be edited.** Every old figure would change its meaning.
61. **The start page is made of captures.** A drawing of the product would promise something. A script takes the pictures again from the running app.
62. **Firefox runs outside Playwright.** Playwright's Firefox is a build of its own. The real one is worth more as evidence.
63. **`pnpm seed --first` instead of a switch that allows deleting remotely.** A hosted demo needs data once, and never again.
64. **One server is the suggested hosting.** Three processes fit into two gigabytes, and the free plans offer no worker. Replaced by 68.
65. **Returns are the first extension.** They close a gap in what was there: net sales ignored them. They need no outside service.
66. **A return counts on the day of its order.** A period then always describes the same orders, and a change of an order already works this way.
67. **The refund comes after the goods.** Nothing is given back for goods that never arrived.
68. **Free hosting on Render and Atlas.** The demo is a portfolio piece and may not cost anything. The worker moves into the API program there, because the free plan has no place for a second one.
69. **One demo copy waits ready.** Making one takes a tenth of a processor 20 seconds. It is made in a quiet moment and handed to one visitor.
