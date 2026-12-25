import type { Page } from '@playwright/test';
import { expect, openDemo, region, test } from './helpers';

test.use({ viewport: { width: 1440, height: 900 } });
const SETTINGS = '/app/tarnwood/settings';

async function invite(page: Page, email: string, role: string) {
  await page.goto(`${SETTINGS}/team`);
  await page.getByRole('button', { name: 'Invite someone' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByRole('dialog').getByLabel('Role').selectOption(role);
  await page.getByRole('button', { name: 'Create link' }).click();
  const link = await page.getByRole('textbox', { name: 'Link' }).inputValue();
  await page.getByRole('button', { name: 'Done' }).click();
  return link;
}

test('an invited viewer can look but not change, and loses access when suspended', async ({
  page,
  browser,
}) => {
  await openDemo(page);
  await page.goto(`${SETTINGS}/team`);
  await page.getByRole('button', { name: 'Invite someone' }).click();
  await page.getByLabel('Email').fill('real@gmail.com');
  await page.getByRole('button', { name: 'Create link' }).click();
  await expect(page.getByText(/takes only invented addresses/)).toBeVisible();
  const link = await invite(page, 'vera@example.test', 'viewer');

  const context = await browser.newContext();
  const viewer = await context.newPage();
  await viewer.goto(link);
  await viewer.getByLabel('Your name').fill('Vera Viewer');
  await viewer.getByLabel('Choose a password').fill('short');
  await viewer.getByRole('button', { name: 'Create account and join' }).click();
  await expect(viewer.getByText('Use at least 12 characters.')).toBeVisible();
  await viewer.getByLabel('Choose a password').fill('long enough password');
  await viewer.getByRole('button', { name: 'Create account and join' }).click();
  await expect(viewer.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await viewer.goto('/app/tarnwood/orders');
  await expect(region(viewer, 'Order list')).toBeVisible();
  await expect(viewer.getByRole('link', { name: 'New order' })).toHaveCount(0);
  await viewer.goto(SETTINGS);
  await expect(region(viewer, 'Stores')).toBeVisible();
  await expect(viewer.getByRole('button', { name: /Edit|Rename/ })).toHaveCount(0);
  await expect(viewer.getByRole('link', { name: 'Team' })).toHaveCount(0);
  // The same change, sent directly.
  const status = await viewer.evaluate(async () => {
    const session = await (await fetch('/api/v1/auth/session')).json();
    const answer = await fetch('/api/v1/workspaces/tarnwood/settings', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': session.csrfToken,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ version: 0, name: 'Taken' }),
    });
    return answer.status;
  });
  expect(status).toBe(403);

  const second = await context.newPage();
  await second.goto(link);
  await expect(
    second.getByRole('heading', { name: 'This link does not work any more' }),
  ).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Change access of Vera Viewer' }).click();
  await page.getByLabel('Access', { exact: true }).selectOption('suspended');
  await page.getByRole('button', { name: 'Save access' }).click();
  await expect(region(page, 'Members')).toContainText('Suspended');
  await viewer.reload();
  await expect(viewer.getByRole('alert')).toContainText('Could not load this workspace.');
  await context.close();

  await page.goto(`${SETTINGS}/audit-log?group=settings`);
  const entries = region(page, 'Changes').getByRole('listitem');
  await expect(entries.first()).toContainText('Vera Viewer: access suspended');
  await expect(entries.nth(1)).toContainText('Vera Viewer joined as Viewer');
});

test('a withdrawn invitation stops working', async ({ page, browser }) => {
  await openDemo(page);
  const link = await invite(page, 'wim@example.test', 'support');
  await page.getByRole('button', { name: 'Withdraw the invitation for wim@example.test' }).click();
  await page.getByRole('button', { name: 'Withdraw invitation' }).click();
  await expect(region(page, 'Open invitations')).toHaveCount(0);
  const other = await browser.newPage();
  await other.goto(link);
  await expect(other.getByText('This link does not work any more')).toBeVisible();
  await other.close();
});

test('store settings reach the shop and the next order', async ({ page }) => {
  await openDemo(page);
  await page.goto(SETTINGS);
  await page.getByRole('button', { name: 'Edit Tarnwood Home' }).click();
  await page.getByLabel('Tax (%)').fill('7.255');
  await page.getByRole('button', { name: 'Save store' }).click();
  await expect(page.getByText('Enter a percentage such as 20 or 7.25.')).toBeVisible();
  await page.getByLabel('Tax (%)').fill('7.25');
  await page.getByLabel('Shipping (USD)').fill('9.50');
  await page.getByLabel('Online shop').selectOption('closed');
  await page.getByRole('button', { name: 'Save store' }).click();
  const stores = region(page, 'Stores');
  await expect(stores).toContainText('$9.50');
  await expect(stores).toContainText('7.25%');
  await page.getByRole('button', { name: 'Edit Tarnwood Dhaka' }).click();
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveCount(1);
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('button', { name: 'Rename' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Tarnwood and Daughters');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('banner')).toContainText('Tarnwood and Daughters');
});

test('the first store is remembered', async ({ page }) => {
  await openDemo(page);
  await page.goto(`${SETTINGS}/preferences`);
  await expect(page.getByLabel('Current password')).toHaveCount(0);
  await page.getByLabel('Open pages with').selectOption('tarnwood-dhaka');
  await page.getByRole('button', { name: 'Save first store' }).click();
  await expect(page.getByText('First store saved')).toBeVisible();
  await page.goto('/app/tarnwood/orders');
  await expect(page.getByLabel('Store')).toHaveValue('tarnwood-dhaka');
});
