import type { Page, Request } from '@playwright/test';
import { expect, openDemo, region, settled, signIn, test } from './helpers';
import { E2E_ORIGIN } from './settings';

const SHOP = '/shop/tarnwood-home';
const EVENTS = '/app/tarnwood/marketing/events';

// Wide enough for the table beside the inspector.
test.use({ viewport: { width: 1440, height: 900 } });

/** Everything the shop reports, as it leaves the browser. */
function record(page: Page) {
  const sent: { events: Record<string, unknown>[]; visit: string }[] = [];
  const outside: string[] = [];
  page.on('request', (request: Request) => {
    if (new URL(request.url()).origin !== E2E_ORIGIN) outside.push(request.url());
    if (/\/public\/stores\/[^/]+\/events$/.test(request.url())) {
      sent.push(request.postDataJSON() as (typeof sent)[number]);
    }
  });
  // A message cut off by leaving the page is sent again with the same IDs.
  const names = () => {
    const events = sent.flatMap((body) => body.events);
    return [...new Map(events.map((event) => [event.id, event.name])).values()];
  };
  return { sent, outside, names };
}
const choose = (page: Page, answer: 'Yes' | 'No') =>
  region(page, 'Privacy choice').getByRole('button', { name: answer, exact: true }).click();

async function buyMug(page: Page) {
  await page.getByRole('link', { name: 'Stoneware mug' }).click();
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await page.getByRole('link', { name: 'Go to cart' }).click();
  await page.getByRole('link', { name: 'Go to checkout' }).click();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
}
const list = (page: Page) => region(page, 'Events').locator('tbody tr');
const inspector = (page: Page, name: string) => region(page, name);

test('a visit in the shop arrives as one joined purchase with the value of the order', async ({
  page,
}) => {
  test.slow();
  const traffic = record(page);
  await page.goto(SHOP);
  await choose(page, 'Yes');
  await buyMug(page);
  await expect.poll(() => traffic.names()).toContain('Purchase');
  const receipt = page.url();
  // Opening the receipt again is not another purchase.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
  await expect.poll(() => traffic.names().filter((name) => name === 'PageView').length).toBe(6);
  expect(traffic.names().filter((name) => name === 'Purchase')).toHaveLength(1);
  // What left the browser holds no price, address or link.
  const text = JSON.stringify(traffic.sent);
  expect(text).not.toMatch(/value|price|total|http|order\//i);
  expect(text).not.toContain(receipt.split('/').at(-1));
  expect(traffic.outside).toEqual([]);

  await page.goto(`${EVENTS}?hours=1`);
  await expect(page.getByText('Simulated. Events stay inside AXIS')).toBeVisible();
  const purchase = list(page).filter({ hasText: 'Purchase' });
  await expect(purchase).toHaveCount(1);
  await expect(purchase).toContainText('Browser + server');
  // By hand: one mug at 24.00, without shipping and tax.
  await expect(purchase).toContainText('$24.00');
  await expect(purchase).toContainText('Simulated delivery');
  await purchase.getByRole('button').click();
  const detail = inspector(page, 'Purchase');
  await expect(detail).toContainText('"value_minor": 2400');
  await expect(detail).toContainText('"value_source": "server order"');
  await expect(detail).toContainText('"mode": "simulated"');
  await detail.getByRole('link', { name: /^AX-/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: /^AX-/ })).toBeVisible();

  await page.goto('/app/tarnwood/marketing/funnel');
  await expect(region(page, 'Purchases')).toContainText('25');
  await expect(region(page, 'Purchases')).toContainText('$2,367.40');
});

test('a visitor who says no is not measured, and the order is only marked as blocked', async ({
  page,
}) => {
  test.slow();
  const traffic = record(page);
  await page.goto(SHOP);
  await choose(page, 'No');
  await buyMug(page);
  await settled(page);
  expect(traffic.sent).toEqual([]);
  expect(await page.evaluate(() => sessionStorage.length)).toBe(0);
  await page.goto(`${EVENTS}?hours=1&state=blocked`);
  await expect(list(page)).toHaveCount(1);
  await expect(list(page)).toContainText('Purchase');
  await expect(list(page)).toContainText('Blocked, no consent');
  await expect(list(page)).not.toContainText('$');
  await expect(inspector(page, 'Purchase')).toContainText('only the decision is recorded');
  await expect(inspector(page, 'Purchase').getByRole('link')).toHaveCount(0);
});

test('nothing is reported before the visitor answers, or after taking a yes back', async ({
  page,
}) => {
  await openDemo(page);
  const traffic = record(page);
  await page.goto(`${SHOP}/products/iron-trivet`);
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByText(/in your cart/)).toBeVisible();
  expect(traffic.sent).toEqual([]);
  await choose(page, 'Yes');
  await expect.poll(() => traffic.names()).toEqual(['PageView', 'ViewContent']);
  await page.getByRole('button', { name: 'Privacy choices' }).click();
  const dialog = page.getByRole('dialog', { name: 'Privacy choices' });
  await dialog.getByRole('checkbox', { name: /^Visits/ }).uncheck();
  await dialog.getByRole('checkbox', { name: /^Advertising/ }).uncheck();
  await dialog.getByRole('button', { name: 'Save choices' }).click();
  // One last message says no, with no event in it.
  await expect.poll(() => traffic.sent.at(-1)).toMatchObject({ analytics: false, events: [] });
  const before = traffic.sent.length;
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await page.goto(`${SHOP}/cart`);
  await expect(page.getByRole('link', { name: 'Go to checkout' })).toBeVisible();
  expect(traffic.sent).toHaveLength(before);
});

test('a failing service leaves retries to look at and a button for one more', async ({ page }) => {
  test.slow();
  await openDemo(page);
  await page.goto('/app/tarnwood/marketing/pixels');
  await page.getByRole('button', { name: 'Edit Meta simulator' }).click();
  await page
    .getByRole('combobox', { name: 'Simulator' })
    .selectOption('Fails the first try, then accepts');
  await page.getByRole('button', { name: 'Save source' }).click();
  await expect(page.getByText('Fails the first try, then accepts')).toBeVisible();

  await page.getByRole('button', { name: 'Send a test to Meta simulator' }).click();
  await page.getByRole('combobox', { name: 'Event' }).selectOption('AddToCart');
  await page
    .getByRole('combobox', { name: 'Arrives from' })
    .selectOption('Browser twice, as after a reload');
  await page.getByRole('button', { name: 'Send test' }).click();
  await expect(page).toHaveURL(/open=/);
  const detail = inspector(page, 'AddToCart');
  await expect(detail).toContainText('Failed, will retry');
  await expect(detail).toContainText('repeat not counted');
  await expect(detail).toContainText(/Next try in about \d+ seconds/);
  // The retry runs by itself after 15 to 18 seconds, and the page picks it up.
  await expect(detail).toContainText('Simulated delivery', { timeout: 45_000 });
  await expect(detail).toContainText('Accepted by the simulator');

  // One that already failed for good in the demo data.
  await page.goto(`${EVENTS}?hours=168&state=failed&event=Purchase`);
  await expect(list(page).first()).toContainText('Failed after 4 tries');
  await inspector(page, 'Purchase').getByRole('button', { name: 'Try again now' }).click();
  await expect(page.getByText('Tried again')).toBeVisible();
});

test('a source can be added, limited and paused', async ({ page }) => {
  await openDemo(page);
  await page.goto('/app/tarnwood/marketing/pixels');
  await page.getByRole('button', { name: 'Add source' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add source' });
  await dialog.getByRole('button', { name: 'Add source' }).click();
  await expect(dialog.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
  await dialog.getByLabel('Name').fill('Orders only');
  for (const name of ['PageView', 'ViewContent', 'AddToCart', 'InitiateCheckout']) {
    await dialog.getByRole('checkbox', { name }).uncheck();
  }
  await dialog.getByLabel('Needs a yes to').selectOption('Visits and advertising');
  await dialog.getByRole('button', { name: 'Add source' }).click();
  await expect(dialog).toBeHidden();
  const card = page.getByRole('listitem').filter({
    has: page.getByRole('heading', { name: 'Orders only' }),
  });
  await expect(card).toContainText('Visits and advertising');
  await expect(card.getByText('Off', { exact: true })).toHaveCount(4);
  await card.getByRole('button', { name: 'Send a test to Orders only' }).click();
  await page.getByRole('button', { name: 'Send test' }).click();
  await expect(inspector(page, 'PageView')).toContainText('Blocked, event is off');
  await page.goBack();
  await card.getByRole('button', { name: 'Pause Orders only' }).click();
  await expect(card.getByText('Paused', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: 'Send a test to Orders only' }).click();
  await page.getByRole('combobox', { name: 'Event' }).selectOption('Purchase');
  await page.getByRole('button', { name: 'Send test' }).click();
  await expect(inspector(page, 'Purchase')).toContainText('Blocked, source paused');
});

test('the stream, the list and the funnel show the seeded events', async ({ page }) => {
  await signIn(page, 'marketing@example.test');
  await page.goto(`${EVENTS}?hours=168`);
  await expect(region(page, 'Events')).toContainText('269 events from 285 arrivals');
  await expect(region(page, 'Event stream')).toContainText('Failed 18');
  const marks = region(page, 'Event stream').locator('svg.touch-pan-y');
  await expect(marks.locator('rect[fill="var(--color-negative)"]')).toHaveCount(19);
  await page.getByLabel('Event', { exact: true }).selectOption('Purchase');
  await page.getByLabel('Result').selectOption('failed');
  await expect(page).toHaveURL(/event=Purchase&state=failed/);
  await expect(list(page)).toHaveCount(1);
  // Marketing may not open orders, so the inspector does not name one.
  await expect(inspector(page, 'Purchase')).toContainText('What each source got');
  await expect(inspector(page, 'Purchase').getByRole('link')).toHaveCount(0);
  await page.getByRole('link', { name: 'Open funnel' }).click();
  await expect(region(page, 'Visits by step')).toContainText('74 of 74 visits');
  await page.getByLabel('Store').selectOption('tarnwood-dhaka');
  await expect(page.getByText('is imported, so AXIS never sees its visitors')).toBeVisible();
});

test('roles without pixels see neither the pages nor a link to them', async ({ page }) => {
  await signIn(page, 'support@example.test');
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Pixels and events' })).toHaveCount(0);
  for (const path of ['events', 'funnel', 'pixels']) {
    await page.goto(`/app/tarnwood/marketing/${path}`);
    await expect(page.getByText('Your role does not include pixels and events')).toBeVisible();
  }
});
