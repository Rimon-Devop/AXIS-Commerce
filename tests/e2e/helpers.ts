import { expect, test as base, type Page } from '@playwright/test';
import { E2E_PASSWORD } from './settings';

/** Fails a test on script errors or blocked content. */
export const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('pageerror', (error) => problems.push(error.message));
      page.on('console', (message) => {
        // Expected HTTP failures are asserted by the tests themselves.
        const expected = /Failed to load resource/.test(message.text());
        if (['error', 'warning'].includes(message.type()) && !expected) {
          problems.push(message.text());
        }
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

export async function openDemo(page: Page) {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Open the demo' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await settled(page);
}

export async function signIn(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/app\/[^/]+\/\w+/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

export async function settled(page: Page) {
  await expect(page.locator('.skeleton')).toHaveCount(0);
  await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

/** Table rows on wide screens. Phones show the same data as a list. */
export const rows = (page: Page, list: string) => region(page, list).locator('tbody tr');

export const region = (page: Page, name: string) => page.getByRole('region', { name });
