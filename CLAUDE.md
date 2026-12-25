# Working in this repository

- Read `docs/ROADMAP.md` for the current phase. Finish one phase, record evidence, then stop for the owner's approval.
- Money is always whole minor units with a currency. Never add different currencies.
- Every commerce query goes through `WorkspaceScope`. Routes are declared in `apps/api/src/routes` with a permission and may not import models.
- Contracts in `packages/contracts` change first, then the API, then the web app. Run `pnpm openapi` after changing routes.
- Displayed figures come from the API. Never hard-code results, and never show a control that does nothing. Unbuilt modules are plain labelled text.
- After changing the seed, run `pnpm fixtures`. `scripts/expected_totals.py` must stay independent of the TypeScript code.
- No live providers, real customer data or secrets.
- Before committing: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, `pnpm build`, `pnpm test:e2e`.
- Keep commits small and in the owner's name, without other credits. Never rewrite published history.
