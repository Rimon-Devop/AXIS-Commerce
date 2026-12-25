import { readFileSync } from 'node:fs';
import { expect, openDemo, region, settled, signIn, test } from './helpers';

const totals = JSON.parse(
  readFileSync(new URL('../fixtures/expected-totals.json', import.meta.url), 'utf8'),
);
const home = totals.stores['tarnwood-home'];
const dhaka = totals.stores['tarnwood-dhaka'];
const usd = (minor: number) =>
  (minor / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });

test('shows the independently calculated figures', async ({ page }) => {
  await openDemo(page);
  await expect(page.getByText('Demo data', { exact: true })).toBeVisible();
  const kpis = page.locator('dl');
  await expect(kpis).toContainText(usd(home.current.netSalesMinor));
  await expect(kpis).toContainText(usd(home.current.averageOrderMinor));
  await expect(kpis).toContainText(String(home.current.orderCount));
  await expect(kpis).toContainText(`${home.lateFulfillment} over 48 hours`);
  const channels = region(page, 'Sales by channel');
  for (const [name, [net]] of Object.entries<[number, number]>(home.current.channels)) {
    await expect(channels.getByRole('listitem').filter({ hasText: name })).toContainText(usd(net));
  }
});

test('changing store changes currency, figures and the address', async ({ page }) => {
  await openDemo(page);
  await page.getByLabel('Store').selectOption('tarnwood-dhaka');
  await expect(page).toHaveURL(/store=tarnwood-dhaka/);
  // It is already 1 December in Dhaka at the demo clock.
  await expect(page.getByRole('button', { name: 'Dates: 2 Nov – 1 Dec 2026' })).toBeVisible();
  await page.goto('/app/tarnwood/overview?store=tarnwood-dhaka&from=2026-11-01&to=2026-11-30');
  const net = (dhaka.current.netSalesMinor / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
  });
  await expect(page.locator('dl')).toContainText(net);
  await expect(page.getByText('BDT, Asia/Dhaka time.')).toBeVisible();
  await page.getByLabel('Store').selectOption('tarnwood-home');
  await expect(page.locator('dl')).toContainText(usd(home.current.netSalesMinor));
  await page.goBack();
  await expect(page.locator('dl')).toContainText(net);
  await page.goForward();
  await expect(page.locator('dl')).toContainText(usd(home.current.netSalesMinor));
});

test('dates can be chosen, are checked, and survive a reload', async ({ page }) => {
  await openDemo(page);
  await page.getByRole('button', { name: /^Dates:/ }).click();
  await page.getByLabel('From').fill('2026-11-20');
  await page.getByLabel('To', { exact: true }).fill('2026-11-10');
  await page.getByRole('button', { name: 'Show these dates' }).click();
  await expect(page.getByRole('alert')).toHaveText('The end date must not be before the start.');
  await page.getByLabel('To', { exact: true }).fill('2026-11-26');
  await page.getByRole('button', { name: 'Show these dates' }).click();
  await expect(page).toHaveURL(/from=2026-11-20&to=2026-11-26/);
  await page.reload();
  await settled(page);
  await expect(page.getByRole('button', { name: 'Dates: 20–26 Nov 2026' })).toBeVisible();
  let week = 0;
  for (let day = 20; day <= 26; day++) week += home.current.days[`2026-11-${day}`]?.[0] ?? 0;
  await expect(page.locator('dl')).toContainText(usd(week));
});

test('an empty period explains itself', async ({ page }) => {
  await openDemo(page);
  await page.goto('/app/tarnwood/overview?from=2024-01-01&to=2024-01-31');
  await expect(region(page, 'Sales over time')).toContainText('No sales in these dates');
  await expect(region(page, 'Sales by channel')).toContainText('No sales in these dates');
  await expect(page.locator('dl')).toContainText('No comparison');
});

test('attention items open the matching orders and stock', async ({ page }) => {
  await openDemo(page);
  const attention = region(page, 'Needs attention');
  const orders = region(page, 'Orders');
  await attention.getByRole('button', { name: /waiting over 48 hours/ }).click();
  await expect(page).toHaveURL(/queue=late/);
  await expect(orders).toBeFocused();
  await expect(orders.locator('tbody tr')).toHaveCount(home.lateFulfillment);
  await attention.getByRole('button', { name: /awaiting payment/ }).click();
  await expect(orders.locator('tbody tr')).toHaveCount(home.unpaid);
  await attention.getByRole('button', { name: /running low/ }).click();
  await expect(region(page, 'Low stock')).toBeFocused();
});

test('older orders are added below', async ({ page }) => {
  await openDemo(page);
  const rows = region(page, 'Orders').locator('tbody tr');
  const before = await rows.count();
  await page.getByRole('button', { name: 'Show older orders' }).click();
  await expect(rows).toHaveCount(before * 2);
  const numbers = await rows.locator('th').allTextContents();
  expect(new Set(numbers).size).toBe(before * 2);
});

test('the chart works from the keyboard and as a table', async ({ page }) => {
  await openDemo(page);
  const chart = page.getByRole('slider');
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute('aria-valuetext', /^1 Nov: \$/);
  await page.keyboard.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-valuetext', /^2 Nov: \$/);
  await page.keyboard.press('End');
  await expect(chart).toHaveAttribute('aria-valuetext', /^30 Nov: \$/);
  await page.getByRole('button', { name: 'Show table' }).click();
  const rows = page.getByRole('group', { name: 'Daily sales table' }).locator('tbody tr');
  await expect(rows).toHaveCount(30);
  const values = await rows.locator('td:nth-child(3)').allTextContents();
  const sum = values.reduce(
    (total, text) => total + Math.round(Number(text.replace(/[$,]/g, '')) * 100),
    0,
  );
  expect(sum).toBe(home.current.netSalesMinor);
});

test('a failed panel can be retried without losing the rest', async ({ page }) => {
  await openDemo(page);
  let broken = true;
  await page.route('**/dashboard/channels?*', (route) =>
    broken
      ? route.fulfill({
          status: 503,
          json: {
            error: { code: 'DOWN', message: 'Try again shortly.', requestId: 'r', fieldErrors: [] },
          },
        })
      : route.continue(),
  );
  await page.reload();
  const channels = region(page, 'Sales by channel');
  await expect(channels.getByRole('alert')).toContainText('Could not load channels.');
  await expect(page.locator('dl')).toContainText(usd(home.current.netSalesMinor));
  broken = false;
  await channels.getByRole('button', { name: 'Try again' }).click();
  await expect(channels).toContainText('Storefront');
});

test('skeletons show while loading', async ({ page }) => {
  await openDemo(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/dashboard/summary?*', async (route) => {
    await held;
    await route.continue();
  });
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'Loading figures' })).toBeVisible();
  release();
  await expect(page.locator('dl')).toBeVisible();
});

test('being offline is announced', async ({ page, context }) => {
  await openDemo(page);
  await context.setOffline(true);
  await expect(page.getByText('You are offline.')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('You are offline.')).toHaveCount(0);
});

test('roles see only what they may', async ({ page }) => {
  await signIn(page, 'support@example.test');
  await expect(page.getByText('Your role does not include the overview')).toBeVisible();
  await expect(page.locator('dl')).toHaveCount(0);
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, 'marketing@example.test');
  await settled(page);
  await expect(region(page, 'Sales by channel')).toBeVisible();
  await expect(region(page, 'Orders')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /waiting over 48 hours/ })).toHaveCount(0);
});
