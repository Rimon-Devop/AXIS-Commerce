import type { Page } from '@playwright/test';
import { expect, openDemo, region, settled, signIn, test } from './helpers';

const SHOP = '/shop/tarnwood-home';

/** Each visitor orders in a private copy, so these tests never touch the showcase. */
async function add(page: Page, product: string, quantity = 1) {
  await page.goto(`${SHOP}/products/${product}`);
  for (let i = 1; i < quantity; i++) await page.getByRole('button', { name: 'One more' }).click();
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByText(/in your cart/)).toBeVisible();
}
const summary = (page: Page) => region(page, 'Summary');
const place = (page: Page) => page.getByRole('button', { name: 'Place order' }).click();

test('an order travels from the shop to the packing table and the customer', async ({ page }) => {
  test.slow();
  await page.goto(SHOP);
  await region(page, 'Privacy choice').getByRole('button', { name: 'No' }).click();
  await page.getByRole('button', { name: 'Tableware' }).click();
  await expect(page).toHaveURL(/category=Tableware/);
  await page.getByRole('link', { name: 'Stoneware mug' }).click();
  await page.getByText('Slate', { exact: true }).click();
  await expect(page.getByRole('img', { name: 'Stoneware mug, Slate' })).toBeVisible();
  await page.getByRole('button', { name: 'One more' }).click();
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await page.getByRole('link', { name: 'Go to cart' }).click();

  // By hand: 2 × 24.00 = 48.00, shipping 6.00, 8% tax on 48.00 = 3.84.
  await expect(summary(page)).toContainText('$57.84');
  await page.getByRole('link', { name: 'Go to checkout' }).click();

  // A declined payment leaves the cart and creates nothing.
  await page.getByText('Decline the payment').click();
  await place(page);
  await expect(page.getByRole('alert')).toContainText('Nothing was ordered or reserved.');
  await page.goto('/app/tarnwood/customers?q=Shopper');
  await expect(page.getByText('No customers match')).toBeVisible();

  await page.goto(`${SHOP}/checkout`);
  await place(page);
  await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
  await expect(summary(page)).toContainText('$57.84');
  await expect(page.getByRole('link', { name: 'Cart', exact: true })).toBeVisible();
  const receipt = page.url();
  const orderNo = (await page.title()).split(' ')[0] as string;
  expect(orderNo).toMatch(/^AX-\d+$/);

  await page.getByRole('link', { name: 'Open this order in AXIS' }).click();
  await expect(page.getByRole('heading', { level: 1, name: orderNo })).toBeVisible();
  await expect(page.getByText(/Tarnwood Home, Storefront/)).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: 'Fulfillment' })
    .click();
  const row = page.getByRole('listitem', { name: orderNo });
  await expect(row).toContainText('Stoneware mug, Slate');
  await row.getByRole('button', { name: `Send items for ${orderNo}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send items' }).click();
  await expect(row).toHaveCount(0);

  await page.goto(receipt);
  await expect(page.getByRole('heading', { name: 'On its way' })).toBeVisible();
  await expect(page.getByText(/SIM-/)).toBeVisible();

  await page.goto('/app/tarnwood/customers?q=Shopper');
  await page.getByRole('link', { name: /^Shopper/ }).click();
  await expect(region(page, 'Orders').getByRole('link', { name: orderNo })).toBeVisible();
  await expect(region(page, 'History')).toContainText(`Order ${orderNo} placed`);
  await expect(page.getByText('Net sales').locator('..')).toContainText('$48.00');
});

test('a price that changes during checkout has to be confirmed again', async ({ page }) => {
  await openDemo(page);
  await add(page, 'iron-trivet');
  await page.goto(`${SHOP}/checkout`);
  const total = summary(page).getByText('Total', { exact: true }).locator('..');
  const before = await total.textContent();
  // The merchant raises the price while this page stays open.
  await page.evaluate(async () => {
    const api = '/api/v1/workspaces/tarnwood';
    const read = async (path: string) => (await fetch(path)).json();
    const { csrfToken } = await read('/api/v1/auth/session');
    const found = await read(`${api}/products?store=tarnwood-home&q=TRV-STD`);
    const product = await read(`${api}/products/${found.items[0].id}`);
    const { id, version, label } = product.variants[0];
    await fetch(`${api}/variants/${id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrfToken,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: JSON.stringify({ version, label, priceMinor: 9900, status: 'active' }),
    });
  });
  await place(page);
  await expect(page.getByRole('alert')).toContainText('The total has changed.');
  await expect(total).not.toHaveText(before ?? '');
  // By hand: 99.00 + 6.00 shipping + 7.92 tax.
  await expect(total).toContainText('$112.92');
  await place(page);
  await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
});

test('a receipt opens for others without a way into the workspace', async ({ page, browser }) => {
  await add(page, 'iron-trivet');
  await page.goto(`${SHOP}/checkout`);
  await place(page);
  await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
  const other = await (await browser.newContext()).newPage();
  await other.goto(page.url());
  await expect(other.getByRole('heading', { name: 'Thank you' })).toBeVisible();
  await expect(other.getByRole('link', { name: /in AXIS/ })).toHaveCount(0);
  await other.goto(`${page.url().slice(0, -3)}xxx`);
  await expect(other.getByRole('heading', { name: /not available/ })).toBeVisible();
  await other.context().close();
});

test('a cart survives a reload, and shows what cannot be bought', async ({ page }) => {
  await add(page, 'water-carafe', 2);
  await page.reload();
  await expect(page.getByRole('link', { name: 'Cart 2 products' })).toBeVisible();
  // As if a product had been removed from the shop, and the cart had been edited by hand.
  await page.evaluate(() =>
    localStorage.setItem(
      'shop-cart:tarnwood-home',
      JSON.stringify([
        { sku: 'CRF-STD', quantity: 1, price: 1 },
        { sku: 'OLD-1', quantity: 1 },
        { sku: 5, quantity: 'x' },
      ]),
    ),
  );
  await page.goto(`${SHOP}/cart`);
  await expect(page.getByText('No longer sold. Remove it to continue.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Go to checkout' })).toHaveCount(0);
  await page.goto(`${SHOP}/checkout`);
  await expect(page.getByRole('button', { name: 'Place order' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Change your cart' }).click();
  await page.getByRole('button', { name: 'Remove OLD-1' }).click();
  await expect(page.getByRole('link', { name: 'Go to checkout' })).toBeVisible();
  await page.getByRole('button', { name: /^Remove Water carafe/ }).click();
  await expect(page.getByRole('heading', { name: 'Your cart is empty' })).toBeVisible();
});

test('sold-out products and unknown shops say so', async ({ page }) => {
  await page.goto(`${SHOP}/products/glazed-serving-bowl`);
  await expect(page.getByRole('button', { name: 'Add to cart' })).toBeEnabled();
  await page.getByText('Oat, sold out').click();
  await expect(page.getByRole('button', { name: 'Sold out' })).toBeDisabled();
  await page.goto(`${SHOP}/products/nothing`);
  await expect(page.getByRole('heading', { name: 'This page does not exist' })).toBeVisible();
  await page.goto('/shop/tarnwood-dhaka');
  await expect(page.getByRole('heading', { name: 'This shop does not exist' })).toBeVisible();
});

test('privacy choices are off until chosen and can be changed', async ({ page }) => {
  await page.goto(SHOP);
  const bar = region(page, 'Privacy choice');
  await bar.getByRole('button', { name: 'Choose what' }).click();
  const dialog = page.getByRole('dialog', { name: 'Privacy choices' });
  await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(0);
  await dialog.getByRole('checkbox', { name: /^Visits/ }).check();
  await dialog.getByRole('button', { name: 'Save choices' }).click();
  await expect(bar).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'All products' })).toBeVisible();
  await expect(bar).toHaveCount(0);
  await page.getByRole('button', { name: 'Privacy choices' }).click();
  await expect(dialog.getByRole('checkbox', { name: /^Visits/ })).toBeChecked();
  await expect(dialog.getByRole('checkbox', { name: /^Advertising/ })).not.toBeChecked();
  expect(await page.context().cookies()).toEqual([]);
});

test('the demo is a private copy that ends when the visitor leaves', async ({ page }) => {
  await openDemo(page);
  await page.goto('/app/tarnwood/customers?q=Customer%20005');
  await page.getByRole('link', { name: 'Customer 005' }).click();
  await page.getByLabel('Add a tag').fill('Regular');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Remove tag regular' })).toBeVisible();
  await page.getByLabel('Add a tag').fill('<b>');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Use letters, numbers, spaces and hyphens.')).toBeVisible();
  await page.getByLabel('Add a note').fill('Asked about gift wrap.');
  await page.getByRole('button', { name: 'Add note' }).click();
  await expect(region(page, 'Internal notes')).toContainText('Asked about gift wrap.');
  await expect(region(page, 'History')).toContainText('Tags: added regular');

  await page.getByRole('button', { name: 'Account' }).click();
  await expect(page.getByText(/^Your own copy\. It is deleted at \d\d:\d\d/)).toBeVisible();
  await page.getByRole('button', { name: 'Leave demo' }).click();
  await openDemo(page);
  await page.goto('/app/tarnwood/customers?tag=regular');
  await expect(page.getByText('No customers match')).toBeVisible();
});

test('roles without customers see neither the page nor a link to it', async ({ page }) => {
  await signIn(page, 'inventory@example.test');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Fulfillment' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Customers' })).toHaveCount(0);
  await page.goto('/app/tarnwood/fulfillment');
  await expect(page.getByText(/^\d+ orders to pack/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Send items/ })).toHaveCount(0);
  await page.goto('/app/tarnwood/customers');
  await expect(page.getByText('Your role does not include customers')).toBeVisible();
  await page.goto('/app/tarnwood/orders?q=AX-1248');
  await page.getByRole('link', { name: 'AX-1248' }).click();
  await settled(page);
  await expect(region(page, 'Customer')).toContainText('Customer 039');
  await expect(region(page, 'Customer').getByRole('link')).toHaveCount(0);
});

test('the queue narrows to one location', async ({ page }) => {
  await signIn(page, 'operations@example.test');
  await page.goto('/app/tarnwood/fulfillment');
  const list = region(page, 'Orders to pack');
  await expect(list).toContainText('Main warehouse');
  await page.getByLabel('Location').selectOption({ index: 2 });
  await expect(page).toHaveURL(/location=/);
  await expect(list).toContainText('at another location');
  await expect(list).not.toContainText('Main warehouse');
});
