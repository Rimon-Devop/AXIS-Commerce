import { readFileSync } from 'node:fs';
import { expect, region, rows, settled, signIn, test } from './helpers';

const { stores } = JSON.parse(
  readFileSync(new URL('../fixtures/expected-totals.json', import.meta.url), 'utf8'),
);
const home = stores['tarnwood-home'];

test('order queues match the independent totals', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto('/app/tarnwood/orders');
  const queues = page.getByRole('group', { name: 'Queues' });
  for (const [label, total] of [
    ['Open fulfillment', home.openFulfillment],
    ['Waiting over 48 hours', home.lateFulfillment],
    ['Awaiting payment', home.unpaid],
  ] as const) {
    await queues.getByRole('button', { name: `${total} ${label}`, exact: true }).click();
    await expect(rows(page, 'Order list')).toHaveCount(total);
    await expect(region(page, 'Order list')).toContainText(`${total} of ${total} orders`);
  }
});

test('order filters live in the address and work with Back', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto('/app/tarnwood/orders');
  const list = region(page, 'Order list');
  await list.getByLabel('Payment').selectOption('Voided');
  await expect(page).toHaveURL(/payment=voided/);
  await expect(rows(page, 'Order list').first()).toContainText('Cancelled');
  await list.getByRole('searchbox').fill('Customer 025');
  await expect(page).toHaveURL(/q=Customer/);
  await expect(rows(page, 'Order list').first()).toContainText('Customer 025');
  await page.reload();
  await settled(page);
  await expect(list.getByRole('searchbox')).toHaveValue('Customer 025');
  await expect(list.getByLabel('Payment')).toHaveValue('voided');
  await rows(page, 'Order list').first().getByRole('link').click();
  await expect(page.getByRole('heading', { level: 1, name: /^AX-/ })).toBeVisible();
  await page.goBack();
  await expect(list.getByRole('searchbox')).toHaveValue('Customer 025');
  await list.getByRole('searchbox').fill('no such order');
  await expect(list).toContainText('No orders match');
  await list.getByRole('button', { name: 'Clear search and filters' }).click();
  await expect(page).not.toHaveURL(/payment|q=/);
  await expect(list).toContainText('of 250 orders');
});

test('older orders are added below without repeats', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto('/app/tarnwood/orders');
  const list = rows(page, 'Order list');
  await expect(list).not.toHaveCount(0);
  const before = await list.count();
  await page.getByRole('button', { name: 'Show older orders' }).click();
  await expect(list).toHaveCount(before * 2);
  const numbers = await list.locator('th').allTextContents();
  expect(new Set(numbers).size).toBe(before * 2);
});

test('stock lists page through everything and follow filters', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto('/app/tarnwood/inventory');
  const list = region(page, 'Stock list');
  await expect(list).toContainText('1–25 of 39 stock lines');
  await list.getByRole('button', { name: 'Next' }).click();
  await expect(list).toContainText('26–39 of 39 stock lines');
  await expect(rows(page, 'Stock list')).toHaveCount(14);
  await list.getByLabel('Stock level').selectOption('Out of stock');
  await expect(page).not.toHaveURL(/page=/);
  await expect(rows(page, 'Stock list')).toHaveCount(home.stockOut);
});

test('the ledger agrees with every balance', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto('/app/tarnwood/inventory/movements');
  await expect(page.getByText(/All 39 stock balances match/)).toBeVisible();
  await region(page, 'Movements').getByLabel('Movement').selectOption('Received');
  await expect(rows(page, 'Movements').first()).toContainText('Received');
});

test('imported records are explained and cannot be changed', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto('/app/tarnwood/orders?store=tarnwood-dhaka');
  await expect(page.getByText(/Orders are read-only here/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'New order' })).toHaveCount(0);
  await rows(page, 'Order list').first().getByRole('link').click();
  await expect(page.getByText(/Change it in the store it comes from/)).toBeVisible();
  await expect(
    page.getByRole('button', { name: /Cancel|Record payment|Send items|Place order/ }),
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add note' })).toBeVisible();
  await page.goto('/app/tarnwood/inventory?store=tarnwood-dhaka');
  await expect(rows(page, 'Stock list')).not.toHaveCount(0);
  await expect(page.getByRole('button', { name: /Receive stock|Actions for/ })).toHaveCount(0);
  await page.goto('/app/tarnwood/products?store=tarnwood-dhaka');
  await rows(page, 'Product list').first().getByRole('link').click();
  await expect(region(page, 'Variants')).toBeVisible();
  await expect(page.getByRole('button', { name: /Edit|Archive|Add variant/ })).toHaveCount(0);
});

test('each role gets only its own screens and commands', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  await signIn(page, 'support@example.test');
  await page.goto('/app/tarnwood/orders');
  await expect(rows(page, 'Order list')).not.toHaveCount(0);
  await expect(page.getByRole('link', { name: 'New order' })).toHaveCount(0);
  await expect(nav.filter({ hasText: 'Overview' })).toHaveCount(0);
  await page.goto('/app/tarnwood/orders/new');
  await expect(page.getByText('Your role does not include creating orders')).toBeVisible();

  await page.context().clearCookies();
  await signIn(page, 'marketing@example.test');
  await expect(nav.filter({ hasText: 'Orders' })).toHaveCount(0);
  await page.goto('/app/tarnwood/orders');
  await expect(page.getByText('Your role does not include orders')).toBeVisible();
});
