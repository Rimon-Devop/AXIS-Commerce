# API

The full reference is [openapi.json](openapi.json), generated from the registered routes with `pnpm openapi`. `pnpm lint` fails when it is out of date.

All paths start with `/api/v1`. Workspace paths start with `/workspaces/{workspaceSlug}`.

| Method and path             | Access           |
| --------------------------- | ---------------- |
| `GET /health`, `GET /ready` | public           |
| `POST /auth/login`          | public           |
| `POST /demo/sessions`       | public           |
| `GET /auth/session`         | session          |
| `POST /auth/logout`         | session          |
| `GET …`                     | `workspace:read` |
| `GET …/dashboard/summary`   | `overview:read`  |
| `GET …/dashboard/series`    | `overview:read`  |
| `GET …/dashboard/channels`  | `overview:read`  |
| `GET …/dashboard/attention` | `overview:read`  |
| `GET …/dashboard/low-stock` | `overview:read`  |
| `GET …/orders`              | `orders:read`    |

`health` and `ready` are infrastructure checks and are not in the OpenAPI file.

## Conventions

- Writes need JSON, our own `Origin`, and `X-CSRF-Token` once signed in. The token comes with the session.
- Dates are store-local days, `YYYY-MM-DD`, both ends included, 366 at most.
- Order lists return `nextCursor`. Send it back as `cursor`. `null` means the end.
- Unknown query parameters are refused.

Every error has the same shape:

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "Some values are not valid.",
    "requestId": "07c1a5e7-a570-41ef-914e-a48e9ed51709",
    "fieldErrors": [{ "path": "from", "message": "Use a real date in YYYY-MM-DD format." }]
  }
}
```
