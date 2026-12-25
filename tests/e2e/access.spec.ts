import { expect, openDemo, signIn, test } from './helpers';

test('sign in, refusal and sign out', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('owner@example.test');
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('Password')).toBeFocused();
  await expect(page.getByLabel('Email')).toHaveValue('owner@example.test');
  await signIn(page, 'owner@example.test');
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/app/tarnwood/overview');
  await expect(page).toHaveURL(/\/login\?next=/);
});

test('returns to the requested page after signing in, but never to another site', async ({
  page,
}) => {
  await page.goto('/app/tarnwood/overview?queue=late');
  await expect(page.getByText('Sign in to open that page.')).toBeVisible();
  await page.getByRole('button', { name: 'Open the demo' }).click();
  await expect(page).toHaveURL(/\/app\/tarnwood\/overview\?queue=late/);
  await page.context().clearCookies();
  await page.goto('/login?next=//evil.example/app');
  await page.getByRole('button', { name: 'Open the demo' }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/app\/tarnwood\/overview/);
});

test('the start page opens a demo, and keeps the session of somebody signed in', async ({
  page,
}) => {
  const calls: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/')) calls.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Orders, stock and tracking/);
  await expect(page.getByText('not a client project')).toBeVisible();
  expect(calls).toEqual([]);
  await page.getByRole('button', { name: 'Open the demo' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible();
  await page.context().clearCookies();
  await signIn(page, 'support@example.test');
  await page.goto('/');
  await page.getByRole('button', { name: 'Open the demo' }).first().click();
  await expect(page).toHaveURL(/\/app\/tarnwood\/orders/);
  await page.getByRole('button', { name: 'Account' }).click();
  await expect(page.getByText('support@example.test')).toBeVisible();
});

test('an ended session leads back to sign in', async ({ page, context }) => {
  await openDemo(page);
  await context.clearCookies();
  await page.getByLabel('Store').selectOption('tarnwood-dhaka');
  await expect(page).toHaveURL(/\/login\?next=/);
});

test('another workspace looks the same as a missing one', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  for (const slug of ['northgate', 'does-not-exist']) {
    await page.goto(`/app/${slug}/overview`);
    await expect(page.getByRole('alert')).toContainText('Could not load this workspace.');
    await expect(page.getByRole('link', { name: 'Go to your workspace' })).toBeVisible();
  }
});

test('planned modules are not links and unknown pages say so', async ({ page }) => {
  await openDemo(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link')).toHaveText([
    /^Overview/,
    /^Sales/,
    /^Orders/,
    /^Fulfillment/,
    /^Returns/,
    /^Products/,
    /^Inventory/,
    /^Customers/,
    /^Reports/,
    /^Pixels and events/,
    /^Integrations/,
    /^Activity/,
    /^Automations/,
    /^Settings/,
  ]);
  await expect(nav).toContainText('Planned, not built yet');
  await page.goto('/app/tarnwood/suppliers');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  for (const path of [
    'orders/000000000000000000000000',
    'products/not-an-id',
    'returns/000000000000000000000000',
    'activity/x',
    'integrations/x',
    'integrations/imports/x',
  ]) {
    await page.goto(`/app/tarnwood/${path}`);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  }
});
