# Security

## In place

| Risk                       | Control                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading another tenant     | `WorkspaceScope` on every query, 404 for foreign workspaces and stores, tested on every route and on records named inside a request                     |
| Excess access              | Permission named per route, tested for five roles on every route                                                                                        |
| Stolen database            | Argon2id passwords, only SHA-256 hashes of session tokens                                                                                               |
| Session theft              | `HttpOnly`, `SameSite=Lax`, and in production `Secure` with the `__Host-` prefix                                                                        |
| Lingering sessions         | 12 hours, or 60 minutes for the demo. Sign-out, disabled accounts and suspended members end at once                                                     |
| Cross-site requests        | Origin check, JSON only, HMAC token tied to the session                                                                                                 |
| Overselling, double orders | Conditional stock updates in transactions, one key per request, version checks                                                                          |
| Changed prices             | The shop sends products and quantities. The server sets every price and refuses a total that differs from its own                                       |
| Shop as a way in           | Shop routes hold no merchant permission and return no internal IDs, exact stock or customer names                                                       |
| Reading other receipts     | A 256-bit token is the only key. The database keeps its hash. Order numbers and IDs open nothing                                                        |
| Personal data              | The shop has no field for a name, address or card, and refuses unknown fields. Lists show no email, and viewers never see one                           |
| Data taken in files        | Separate export permission, the same checks as on screen, 60 files per address in 15 minutes, 10,000 rows at most, an entry per file, no customer names |
| Formulas in files          | Text starting with `=`, `+`, `-` or `@`, also after spaces or control characters, gets an apostrophe                                                    |
| Demo misuse                | A private copy per visitor, 40 at once, 300 changes each, 10 opened and 30 orders per address in 15 minutes, deleted after 60 minutes                   |
| Changing imported data     | Refused by the API for every order, product and stock command                                                                                           |
| Untraceable changes        | Every command writes who, what and when in the same transaction                                                                                         |
| Guessing                   | 20 sign-ins per address in 15 minutes, equal answers and equal work for unknown emails                                                                  |
| Injected operators         | Strict schemas, simple query parser, Mongoose `sanitizeFilter`                                                                                          |
| Script injection           | Content security policy without inline script or style                                                                                                  |
| Leaks in errors, logs      | One error shape with a request ID. Cookies, tokens and passwords are not logged                                                                         |
| Accidental data loss       | Seeding refuses production and any database that is not local                                                                                           |
| Live side effects          | The configuration accepts only simulated integrations                                                                                                   |

## Known limits

- Rate limits are counted inside one process. Several processes need a shared store.
- There is no password reset, email verification, second factor or session list.
- When all demo copies are in use, visitors share a read-only workspace and cannot order until one is free.
- A demo copy that has ended is unreachable at once. Its data is deleted within five minutes, or when the next copy opens.
- Anyone with the link to a receipt can open it until its workspace ends. It names no person.
- An exported file is outside the control of AXIS once it is downloaded.
- Expired sessions stop working immediately, but MongoDB deletes them within about a minute.
- The controls have automated tests. Nobody outside the project has reviewed them.

Report a problem privately to the repository owner through GitHub.
