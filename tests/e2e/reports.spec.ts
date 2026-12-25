import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, openDemo, region, rows, settled, signIn, test } from './helpers';

const { stores } = JSON.parse(
  readFileSync(new URL('../fixtures/expected-totals.json', import.meta.url), 'utf8'),
);
const home = stores['tarnwood-home'];
const dhaka = stores['tarnwood-dhaka'];
const NOVEMBER = 'from=2026-11-01&to=2026-11-30';
const usd = (minor: number) =>
  (minor / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const open = async (page: Page, path: string) => {
  await page.goto(`/app/tarnwood/${path}`);
  await settled(page);
};

test('sales leads from gross to net and to the orders behind it', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await open(page, `sales?${NOVEMBER}`);
  const statement = page.locator('dl').first();
  for (const amount of [
    home.sales.grossMinor,
    home.sales.discountMinor,
    home.sales.returnedMinor,
    home.sales.netMinor,
  ]) {
    await expect(statement).toContainText(usd(amount));
  }
  await expect(region(page, 'What customers pay')).toContainText(usd(home.sales.totalMinor));
  await statement.getByRole('link', { name: String(home.current.orderCount) }).click();
  await expect(page).toHaveURL(/orders\?.*status=sales/);
  await expect(page.getByText(`of ${home.current.orderCount} orders`)).toBeVisible();

  await page.goBack();
  await region(page, 'What customers pay')
    .getByRole('link', { name: `${home.sales.cancelled} cancelled orders` })
    .click();
  await expect(rows(page, 'Order list')).toHaveCount(home.sales.cancelled);

  await open(page, `sales?${NOVEMBER}`);
  const row = rows(page, 'Products sold').first();
  const sku = (await row.locator('th span.text-muted').textContent()) as string;
  await row.getByRole('link', { name: /^\d+ orders with/ }).click();
  await expect(rows(page, 'Order list')).toHaveCount(home.sales.products[sku][0]);
});

test('a channel narrows every figure, and its link can be shared', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await open(page, `overview?${NOVEMBER}`);
  await region(page, 'Sales by channel').getByRole('link', { name: 'Manual orders' }).click();
  const [net, orders] = home.current.channels['Manual orders'];
  const statement = page.locator('dl').first();
  await expect(statement).toContainText(usd(net));
  await expect(statement.getByRole('link', { name: String(orders) })).toBeVisible();
  await page.reload();
  await settled(page);
  await expect(statement).toContainText(usd(net));
  const channel = region(page, 'Channels').getByRole('button', { name: /^Manual orders/ });
  await expect(channel).toHaveAttribute('aria-pressed', 'true');
  await channel.click();
  await expect(statement).toContainText(usd(home.sales.netMinor));
});

test('the trend changes figure and step, also as a table', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await open(page, `sales?${NOVEMBER}`);
  const trend = region(page, 'Trend');
  await trend.getByRole('button', { name: 'Orders' }).click();
  await trend.getByRole('button', { name: 'Weeks' }).click();
  await expect(page).toHaveURL(/measure=orders&group=week/);
  await expect(trend).toContainText('The last point, 29–30 Nov, covers only 2 days.');
  const chart = page.getByRole('slider', { name: /^Orders per week/ });
  await chart.focus();
  await page.keyboard.press('Home');
  await expect(chart).toHaveAttribute('aria-valuetext', /^1–7 Nov: \d+ orders\. 2–8 Oct: \d+/);
  await trend.getByRole('button', { name: 'Days' }).click();
  await trend.getByRole('button', { name: 'Show table' }).click();
  const table = trend.getByRole('group', { name: 'Sales table' }).locator('tbody tr');
  await expect(table).toHaveCount(30);
  await table.nth(1).getByRole('link', { name: '2 Nov' }).click();
  await expect(rows(page, 'Order list')).toHaveCount(home.current.days['2026-11-02'][1]);
});

test('a store without complete earlier records says so', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await open(page, `sales?store=tarnwood-dhaka&${NOVEMBER}`);
  await expect(page.getByText('No comparison with 2–31 Oct, records start 4 Oct.')).toBeVisible();
  await expect(page.locator('dl').first()).not.toContainText('%');
  await open(page, `sales?${NOVEMBER.replaceAll('2026', '2024')}`);
  await expect(region(page, 'Trend')).toContainText('No sales in these dates');
  await expect(region(page, 'Products sold')).toContainText('No sales in these dates');
});

test('exports exactly the report on screen', async ({ page }) => {
  await signIn(page, 'operations@example.test');
  await open(page, `reports?type=products&${NOVEMBER}`);
  const headings = await page.locator('thead th').allTextContents();
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export CSV' }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('axis-tarnwood-home-products-2026-11-01-to-2026-11-30.csv');
  const text = readFileSync(await file.path(), 'utf8');
  expect(text.startsWith('\uFEFF')).toBe(true);
  const lines = text.slice(1).trimEnd().split('\r\n');
  expect(lines[0]?.replaceAll(' (%)', '').split(',')).toEqual([...headings, 'Currency']);
  expect(lines).toHaveLength(Object.keys(home.sales.products).length + 1);
  // Names with a comma stay in one cell.
  expect(lines.some((line) => line.startsWith('"Linen throw, Moss",THR-MOSS,'))).toBe(true);
  const net = lines.slice(1).map((line) => line.replace(/^"[^"]*"/, 'name').split(',')[8]);
  expect(net.reduce((sum, value) => sum + Math.round(Number(value) * 100), 0)).toBe(
    home.sales.netMinor,
  );
  await expect(page.getByText(`Exported ${file.suggestedFilename()}`)).toBeVisible();
  await expect(region(page, 'Recent exports').getByRole('listitem').first()).toContainText(
    'Sales by product, Tarnwood Home, 2026-11-01 to 2026-11-30, 39 rows',
  );
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.locator('tfoot')).toContainText(usd(home.sales.netMinor));
});

test('stores stand side by side without a sum', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await open(page, `reports?type=stores&${NOVEMBER}`);
  const table = rows(page, 'Stores');
  await expect(table).toHaveCount(2);
  await expect(table.nth(0)).toContainText(usd(home.sales.netMinor));
  await expect(table.nth(1)).toContainText(
    (dhaka.sales.netMinor / 100).toLocaleString('en-US', { minimumFractionDigits: 2 }),
  );
  await expect(page.locator('tfoot')).toHaveCount(0);
  await page.getByLabel('Currency').selectOption('BDT');
  await expect(table).toHaveCount(1);
});

test('a refused export explains itself and can be repeated', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await open(page, `reports?${NOVEMBER}`);
  await page.route('**/reports/exports', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 422,
          json: {
            error: {
              code: 'EXPORT_TOO_LARGE',
              message: 'Choose fewer days.',
              requestId: 'r',
              fieldErrors: [],
            },
          },
        })
      : route.continue(),
  );
  await page.getByRole('button', { name: 'Export CSV' }).click();
  await expect(page.getByRole('alert')).toHaveText('Choose fewer days.');
  await page.unroute('**/reports/exports');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  await download;
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('roles get the reports they may see', async ({ page }) => {
  await signIn(page, 'marketing@example.test');
  await open(page, `reports?type=orders&${NOVEMBER}`);
  const reports = page.getByRole('navigation', { name: 'Report' });
  await expect(reports.getByRole('link', { name: 'Orders' })).toHaveCount(0);
  await expect(region(page, 'Sales by day')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible();
  await open(page, `sales?${NOVEMBER}`);
  await expect(page.locator('dl').first().getByRole('link')).toHaveCount(0);

  await page.context().clearCookies();
  await signIn(page, 'inventory@example.test');
  await open(page, 'reports');
  await expect(page.getByText('Your role can read reports.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);

  await page.context().clearCookies();
  await signIn(page, 'support@example.test');
  await open(page, 'reports');
  await expect(page.getByText('Your role does not include reports')).toBeVisible();
  await open(page, 'sales');
  await expect(page.getByText('Your role does not include sales figures')).toBeVisible();
});

test('the open demo reads reports', async ({ page }) => {
  await openDemo(page);
  await open(page, `reports?type=channels&${NOVEMBER}`);
  await expect(page.locator('tfoot')).toContainText(usd(home.sales.netMinor));
});
