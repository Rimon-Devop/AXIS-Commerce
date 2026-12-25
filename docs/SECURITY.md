# Security

## In place

| Risk                       | Control                                                                                                                             |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Reading another tenant     | `WorkspaceScope` on every query, 404 for foreign workspaces and stores, tested on every route and on records named inside a request |
| Excess access              | Permission named per route, tested for five roles on every route                                                                    |
| Stolen database            | Argon2id passwords, only SHA-256 hashes of session tokens                                                                           |
| Session theft              | `HttpOnly`, `SameSite=Lax`, and in production `Secure` with the `__Host-` prefix                                                    |
| Lingering sessions         | 12 hours, or 60 minutes for the demo. Sign-out, disabled accounts and suspended members end at once                                 |
| Cross-site requests        | Origin check, JSON only, HMAC token tied to the session                                                                             |
| Overselling, double orders | Conditional stock updates in transactions, one key per request, version checks                                                      |
| Changing imported data     | Refused by the API for every order, product and stock command                                                                       |
| Untraceable changes        | Every command writes who, what and when in the same transaction                                                                     |
| Guessing                   | 20 sign-ins per address in 15 minutes, equal answers and equal work for unknown emails                                              |
| Injected operators         | Strict schemas, simple query parser, Mongoose `sanitizeFilter`                                                                      |
| Script injection           | Content security policy without inline script or style                                                                              |
| Leaks in errors, logs      | One error shape with a request ID. Cookies, tokens and passwords are not logged                                                     |
| Accidental data loss       | Seeding refuses production and any database that is not local                                                                       |
| Live side effects          | The configuration accepts only simulated integrations                                                                               |

## Known limits

- Rate limits are counted inside one process. Several processes need a shared store.
- There is no password reset, email verification, second factor or session list.
- Demo visitors share one read-only account. Private writable copies come in Phase 3.
- Expired sessions stop working immediately, but MongoDB deletes them within about a minute.
- The controls have automated tests. Nobody outside the project has reviewed them.

Report a problem privately to the repository owner through GitHub.
