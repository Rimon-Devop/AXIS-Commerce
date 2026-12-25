# Security

## In place

| Risk                         | Control                                                                                                                                                   |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading another tenant       | `WorkspaceScope` on every query, 404 for foreign workspaces and stores, tested on every route and on records named inside a request                       |
| Excess access                | Permission named per route, tested for five roles on every route                                                                                          |
| Stolen database              | Argon2id passwords, only SHA-256 hashes of session tokens, no invitation links                                                                            |
| Stolen or guessed invitation | Signed with `SESSION_SECRET`, 7 days, works once, one answer for every bad link. The token stands behind `#`, so it reaches no log                        |
| Raising one's own access     | Nobody changes their own role. Changes to a team run one after another, so one owner always remains. Links made by an owner who loses access stop working |
| Stolen password              | Changing it ends every session of the account. Others can be ended without changing it                                                                    |
| Session theft                | `HttpOnly`, `SameSite=Lax`, and in production `Secure` with the `__Host-` prefix                                                                          |
| Lingering sessions           | 12 hours, or 60 minutes for the demo. Sign-out, disabled accounts and suspended members end at once                                                       |
| Cross-site requests          | Origin check, JSON only, HMAC token tied to the session                                                                                                   |
| Overselling, double orders   | Conditional stock updates in transactions, one key per request, version checks                                                                            |
| Refunding twice or too much  | One transaction per step, the state and version are checked, each unit comes back once, and the server works out the amount                               |
| Changed prices               | The shop sends products and quantities. The server sets every price and refuses a total that differs from its own                                         |
| Shop as a way in             | Shop routes hold no merchant permission and return no internal IDs, exact stock or customer names                                                         |
| Reading other receipts       | A 256-bit token is the only key. The database keeps its hash. Order numbers and IDs open nothing                                                          |
| Personal data                | The shop has no field for a name, address or card, and refuses unknown fields. Lists show no email, and viewers never see one                             |
| Data taken in files          | Separate export permission, the same checks as on screen, 60 files per address in 15 minutes, 10,000 rows at most, an entry per file, no customer names   |
| Formulas in files            | Text starting with `=`, `+`, `-` or `@`, also after spaces or control characters, gets an apostrophe                                                      |
| Tracking without consent     | Nothing leaves the browser before a yes. The server checks again on arrival and before each try. A no keeps only the decision                             |
| False conversions            | A purchase counts only from the checkout transaction, with the value of the order. Values from the browser are refused                                    |
| Counting twice               | Unique event and delivery per occurrence, and a delivery is claimed before it is tried                                                                    |
| Data in events               | Fixed fields only. No address, link, browser name, IP address, receipt or order number in what a source gets                                              |
| Foreign code or receivers    | A source cannot hold a script, an address or a token, and the content security policy allows only our own origin                                          |
| Flood of events              | 20 per request, 300 requests per address in 15 minutes, 3,000 events per demo copy                                                                        |
| Forged webhooks              | HMAC over the exact bytes, compared in constant time before parsing. Unknown and paused addresses answer the same                                         |
| Repeated or late webhooks    | One message per delivery ID, and an older state never replaces a newer one                                                                                |
| Flood of webhooks            | 300 per address and minute, a size limit, no compressed bodies                                                                                            |
| Reaching inside a network    | The app contacts no shop. The tested client takes approved hosts over HTTPS only, checks the connected address and follows no redirect                    |
| Changing another shop        | The adapter sends only `GET`                                                                                                                              |
| Data from another shop       | A fixed list of fields. Addresses and phone numbers are dropped before saving, names and emails after use                                                 |
| Harmful order files          | 256 KB, 500 lines, UTF-8 text only, 30 per address in 15 minutes. Prices come from the catalogue, and a demo takes only invented addresses                |
| Work done twice or lost      | Jobs are saved with their cause, claimed by number and finished in one transaction                                                                        |
| Demo misuse                  | A private copy per visitor, 40 at once, 300 changes each, 10 opened and 30 orders per address in 15 minutes, deleted after 60 minutes                     |
| Changing imported data       | Refused by the API for every order, product and stock command                                                                                             |
| Untraceable changes          | Every command writes who, what and when in the same transaction                                                                                           |
| Guessing                     | 20 sign-ins per address in 15 minutes, equal answers and equal work for unknown emails                                                                    |
| Injected operators           | Strict schemas, simple query parser, Mongoose `sanitizeFilter`                                                                                            |
| Script injection             | Content security policy without inline script or style                                                                                                    |
| Leaks in errors, logs        | One error shape with a request ID. Cookies, tokens and passwords are not logged                                                                           |
| Accidental data loss         | Seeding refuses production and any database that is not local. `--first` refuses one that holds data                                                      |
| Live side effects            | The configuration accepts only simulated integrations                                                                                                     |

## Known limits

- Rate limits are counted inside one process. Several processes need a shared store.
- There is no password reset, email verification, second factor or session list. AXIS sends no email, so an owner passes an invitation link on by hand.
- The audit log has no end date and is not protected against somebody with access to the database.
- When all demo copies are in use, visitors share a read-only workspace and cannot order until one is free.
- A demo copy that has ended is unreachable at once. Its data is deleted within five minutes, or when the next copy opens.
- A visitor can report clicks that never happened in their own copy. Only purchases are proven by the server.
- Webhook secrets of the simulated shop are derived from `SESSION_SECRET`. A real shop would need its own stored one.
- A webhook that failed keeps the customer's name and email until it is repeated or closed.
- Events have no deletion period of their own yet. A real shop would need one.
- Anyone with the link to a receipt can open it until its workspace ends. It names no person.
- An exported file is outside the control of AXIS once it is downloaded.
- Expired sessions stop working immediately, but MongoDB deletes them within about a minute.
- The controls have automated tests. Nobody outside the project has reviewed them.

Report a problem privately to the repository owner through GitHub.
