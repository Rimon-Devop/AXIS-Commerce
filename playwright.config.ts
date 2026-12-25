import { defineConfig } from '@playwright/test';
import { E2E_ORIGIN } from './tests/e2e/settings';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: { baseURL: E2E_ORIGIN, locale: 'en-US', trace: 'retain-on-failure' },
  // Reading tests compare figures with the untouched seed, so changes run after them.
  projects: [
    { name: 'read', testIgnore: '**/changes.spec.ts' },
    { name: 'changes', testMatch: '**/changes.spec.ts', dependencies: ['read'] },
  ],
  webServer: {
    command: 'tsx scripts/e2e-server.ts',
    url: `${E2E_ORIGIN}/api/v1/ready`,
    reuseExistingServer: false,
    timeout: 120_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  },
});
