import type { Page } from '@playwright/test';
import { expect, region, rows, signIn, test } from './helpers';

/** Each test uses its own products, so they can run side by side. */
async function pick(page: Page, label: string, text: string, option: RegExp) {
  await page.getByRole('combobox', { name: label }).fill(text);
  await page.getByRole('option', { name: option }).first().click();
}
const stockRow = (page: Page, sku: string) =>
  rows(page, 'Stock list').filter({ hasText: sku }).first();
async function openStock(page: Page, sku: string) {
  await page.goto(`/app/tarnwood/inventory?q=${sku}`);
  await expect(stockRow(page, sku)).toBeVisible();
}
/** On hand, reserved and available, as shown. */
const levels = async (page: Page, sku: string) =>
  (await stockRow(page, sku).locator('td.num').allTextContents()).slice(0, 3).map(Number);
const states = (page: Page) => page.locator('main dl').first();

test('an order goes from draft to partly sent, and the rest is cancelled', async ({ page }) => {
  test.slow();
  await signIn(page, 'operations@example.test');
  await openStock(page, 'RUN-STD');
  const [onHand = 0, reserved, available = 0] = await levels(page, 'RUN-STD');

  await page.goto('/app/tarnwood/orders/new');
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByText('Choose a customer.')).toBeVisible();
  await pick(page, 'Who is it for?', 'Customer 005', /005/);
  await pick(page, 'Add a product', 'RUN-STD', /Cotton table runner/);
  await page.getByLabel('Quantity of Cotton table runner').fill('3');
  await expect(region(page, 'Total')).toContainText('$123.00');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(states(page)).toContainText('Draft');
  await expect(page).toHaveURL(/orders\/[0-9a-f]{24}$/);

  await page.getByRole('link', { name: 'Edit draft' }).click();
  await page.getByLabel('Quantity of Cotton table runner').fill('4');
  await expect(region(page, 'Total')).toContainText('$164.00');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(region(page, 'Items')).toContainText('4 units');

  await page.getByRole('button', { name: 'Place order' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Place order' }).click();
  await expect(states(page)).toContainText('Unfulfilled');
  await expect(page.getByRole('button', { name: 'Send items' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Record payment' }).click();
  await expect(states(page)).toContainText('Paid');

  await page.getByRole('button', { name: 'Send items' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Cotton table runner').fill('9');
  await dialog.getByRole('button', { name: 'Send items' }).click();
  await expect(dialog.getByLabel('Cotton table runner')).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByLabel('Cotton table runner').fill('1');
  await dialog.getByRole('button', { name: 'Send items' }).click();
  await expect(states(page)).toContainText('Part fulfilled');
  await expect(region(page, 'Shipments')).toContainText('1 × Cotton table runner');

  await page.getByRole('button', { name: 'Cancel remaining' }).click();
  await dialog.getByLabel('Reason').fill('Customer changed their mind');
  await dialog.getByRole('button', { name: 'Cancel remaining' }).click();
  await expect(states(page)).toContainText('Completed');
  await expect(region(page, 'Items')).toContainText('1 sent, 3 cancelled');
  await expect(region(page, 'History')).toContainText('Customer changed their mind');

  await openStock(page, 'RUN-STD');
  expect(await levels(page, 'RUN-STD')).toEqual([onHand - 1, reserved, available - 1]);
});

test('an order for more than there is can only be a draft', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto('/app/tarnwood/orders/new');
  await pick(page, 'Who is it for?', 'Customer 007', /007/);
  await pick(page, 'Add a product', 'BWL-OAT', /Glazed serving bowl/);
  await expect(region(page, 'Items')).toContainText('Out of stock. You can still save a draft.');
  await expect(page.getByRole('button', { name: 'Place order' })).toBeDisabled();
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(states(page)).toContainText('Draft');
  await page.getByRole('button', { name: 'Place order' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/stock/i);
});

test('a lost answer does not place the order twice', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto('/app/tarnwood/orders/new');
  await pick(page, 'Who is it for?', 'Customer 009', /009/);
  await pick(page, 'Add a product', 'ESP-STD', /Espresso cup pair/);
  await expect(region(page, 'Total')).toContainText('$29.00');
  const keys: (string | undefined)[] = [];
  const placed: string[] = [];
  await page.route('**/tarnwood/orders', async (route) => {
    keys.push(route.request().headers()['idempotency-key']);
    const answer = await route.fetch();
    placed.push((await answer.json()).orderNo);
    // The server did the work, but the first answer never arrives.
    if (keys.length === 1) return route.abort();
    return route.fulfill({ response: answer });
  });
  const place = page.getByRole('button', { name: 'Place order' });
  await place.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await place.click();
  await expect(page.getByRole('heading', { level: 1, name: /^AX-/ })).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  expect(placed[0]).toBe(placed[1]);
});

test('stock is received, adjusted and moved, with a reason each time', async ({ page }) => {
  test.slow();
  await signIn(page, 'inventory@example.test');
  await openStock(page, 'TRV-STD');
  const [onHand = 0, reserved] = await levels(page, 'TRV-STD');
  const dialog = page.getByRole('dialog');
  const actions = page.getByRole('button', { name: 'Actions for TRV-STD at Main warehouse' });

  await page.getByRole('button', { name: 'Receive stock' }).click();
  await pick(page, 'Product', 'TRV-STD', /Iron trivet/);
  await dialog.getByLabel('Location').selectOption('Main warehouse');
  await dialog.getByLabel('Quantity').fill('12');
  await dialog.getByLabel('Reason').fill('Supplier delivery');
  await dialog.getByRole('button', { name: 'Receive stock' }).click();
  await expect(dialog).toBeHidden();
  await expect(stockRow(page, 'TRV-STD').locator('td.num').first()).toHaveText(`${onHand + 12}`);

  await actions.click();
  await page.getByRole('button', { name: 'Adjust stock' }).click();
  await dialog.getByLabel('Change').fill('-9999');
  await dialog.getByLabel('Reason').fill('Damaged');
  await dialog.getByRole('button', { name: 'Adjust stock' }).click();
  await expect(dialog.getByLabel('Change')).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByLabel('Change').fill('-2');
  await expect(dialog).toContainText(`On hand becomes ${onHand + 10}.`);
  await dialog.getByRole('button', { name: 'Adjust stock' }).click();
  await expect(dialog).toBeHidden();

  await actions.click();
  await page.getByRole('button', { name: 'Transfer' }).click();
  await dialog.getByLabel('To location').selectOption('Studio shelf');
  await dialog.getByLabel('Quantity').fill('5');
  await dialog.getByLabel('Reason').fill('Restock the studio');
  await dialog.getByRole('button', { name: 'Transfer stock' }).click();
  await expect(dialog).toBeHidden();
  await expect(rows(page, 'Stock list')).toHaveCount(2);
  const main = rows(page, 'Stock list').filter({ hasText: 'Main warehouse' });
  await expect(main.locator('td.num').nth(0)).toHaveText(`${onHand + 5}`);
  await expect(main.locator('td.num').nth(1)).toHaveText(`${reserved}`);

  await page.goto('/app/tarnwood/inventory/movements');
  await expect(rows(page, 'Movements').filter({ hasText: 'Restock the studio' })).toHaveCount(2);
  await expect(page.getByText(/stock balances match/)).toBeVisible();
});

test('a change made elsewhere is noticed before anything is overwritten', async ({
  page,
  browser,
}) => {
  await signIn(page, 'inventory@example.test');
  await openStock(page, 'BSK-STD');
  const other = await (await browser.newContext()).newPage();
  await signIn(other, 'owner@example.test');
  await openStock(other, 'BSK-STD');
  const adjust = async (target: Page, change: string) => {
    await target.getByRole('button', { name: /^Actions for BSK-STD/ }).click();
    await target.getByRole('button', { name: 'Adjust stock' }).click();
    await target.getByLabel('Change').fill(change);
    await target.getByLabel('Reason').fill('Count');
  };
  await adjust(page, '-1');
  await adjust(other, '-3');
  const save = (target: Page) =>
    target.getByRole('dialog').getByRole('button', { name: 'Adjust stock' });
  await save(other).click();
  await expect(other.getByRole('dialog')).toBeHidden();
  await save(page).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
  // The dialog now shows the current figure, and a second try applies to it.
  await expect(page.getByRole('dialog')).toContainText('56 on hand');
  await save(page).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(stockRow(page, 'BSK-STD').locator('td.num').first()).toHaveText('55');
  await other.context().close();
});

test('a product is added, priced, archived and restored', async ({ page }) => {
  test.slow();
  await signIn(page, 'inventory@example.test');
  await page.goto('/app/tarnwood/products/new');
  await page.getByLabel('Title').fill('Walnut coaster');
  await page.getByLabel('Category').fill('Wood');
  await page.getByLabel('SKU').fill('MUG-SAND');
  await page.getByLabel(/^Price/).fill('9.999');
  await page.getByRole('button', { name: 'Add product' }).click();
  await expect(page.getByText('Enter a price such as 24 or 24.50.')).toBeVisible();
  await page.getByLabel(/^Price/).fill('9.5');
  await page.getByRole('button', { name: 'Add product' }).click();
  await expect(page.getByLabel('SKU')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('SKU').fill('CST-WAL');
  await page.getByRole('button', { name: 'Add product' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Walnut coaster' })).toBeVisible();
  await expect(region(page, 'Variants')).toContainText('$9.50');

  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Edit CST-WAL' }).click();
  await dialog.getByLabel(/^Price/).fill('11');
  await dialog.getByRole('button', { name: 'Save variant' }).click();
  await expect(region(page, 'Variants')).toContainText('$11.00');
  await page.getByRole('button', { name: 'Archive' }).click();
  await dialog.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByRole('button', { name: 'Restore' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add variant' })).toHaveCount(0);
  await page.goto('/app/tarnwood/products?status=archived');
  await expect(rows(page, 'Product list').filter({ hasText: 'Walnut coaster' })).toHaveCount(1);
  await page.getByRole('link', { name: 'Walnut coaster' }).click();
  await page.getByRole('button', { name: 'Restore' }).click();
  await dialog.getByRole('button', { name: 'Restore' }).click();
  await expect(page.getByRole('button', { name: 'Archive' })).toBeVisible();
  await expect(region(page, 'History')).toContainText(/restored/i);
});

test('a location is added and closed, but not while it holds stock', async ({ page }) => {
  await signIn(page, 'inventory@example.test');
  await page.goto('/app/tarnwood/inventory/locations');
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Add location' }).click();
  await dialog.getByLabel('Name').fill('Market stall');
  await dialog.getByLabel('Code').fill('MAIN');
  await dialog.getByRole('button', { name: 'Add location' }).click();
  await expect(dialog.getByLabel('Code')).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByLabel('Code').fill('STALL');
  await dialog.getByRole('button', { name: 'Add location' }).click();
  const row = rows(page, 'Location list').filter({ hasText: 'Market stall' });
  await expect(row).toContainText('Open');
  await page.getByRole('button', { name: 'Edit Market stall' }).click();
  await dialog.getByLabel('Status').selectOption('Closed');
  await dialog.getByRole('button', { name: 'Save location' }).click();
  await expect(row).toContainText('Closed');
  await page.getByRole('button', { name: 'Edit Dhaka stockroom' }).click();
  await dialog.getByLabel('Status').selectOption('Closed');
  await dialog.getByRole('button', { name: 'Save location' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
});

test('support can leave a note', async ({ page }) => {
  await signIn(page, 'support@example.test');
  await page.goto('/app/tarnwood/orders?q=AX-1249');
  await page.getByRole('link', { name: 'AX-1249' }).click();
  const notes = region(page, 'Internal notes');
  await notes.getByRole('button', { name: 'Add note' }).click();
  await expect(notes.getByLabel('Add a note')).toHaveAttribute('aria-invalid', 'true');
  await notes.getByLabel('Add a note').fill('Asked for gift wrapping.');
  await notes.getByRole('button', { name: 'Add note' }).click();
  await expect(notes.getByRole('listitem')).toContainText('Asked for gift wrapping.');
  await expect(notes.getByRole('listitem')).toContainText('Suri Vale');
  await expect(notes.getByLabel('Add a note')).toHaveValue('');
});
