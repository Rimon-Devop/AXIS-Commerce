import type { Page } from '@playwright/test';
import expected from '../fixtures/expected-totals.json' with { type: 'json' };
import { expect, openDemo, region, signIn, test } from './helpers';

test.use({ viewport: { width: 1440, height: 900 } });
const APP = '/app/tarnwood';
const after = expected.stores['tarnwood-dhaka'].afterSync;

/** Each visitor has a private copy, so these tests can change things. */
async function openShop(page: Page) {
  await openDemo(page);
  await page.goto(`${APP}/integrations`);
  await page.getByRole('link', { name: 'Tarnwood Dhaka shop' }).click();
  await expect(region(page, 'Syncs').getByRole('listitem')).toHaveCount(4);
}
const happens = (page: Page, name: RegExp) =>
  region(page, 'Let something happen in the shop').getByRole('button', { name }).click();
const received = (page: Page) => region(page, 'Webhooks received').getByRole('listitem');

test('says what is simulated, what is stale and what was never verified', async ({ page }) => {
  await openShop(page);
  await expect(page.getByText(/no real shop is contacted/)).toContainText(
    'external sandbox not verified',
  );
  await expect(page.getByRole('alert')).toContainText('No answer in time.');
  await expect(region(page, 'State')).toContainText('over 24 hours ago');
  await page.goto(`${APP}/integrations`);
  const real = region(page, 'Real WooCommerce shops');
  await expect(real).toContainText('Not connected');
  await expect(real.getByRole('button')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
});

test('a sync brings what was missed, down to the sales figures', async ({ page }) => {
  await openDemo(page);
  await page.goto(`${APP}/overview?store=tarnwood-dhaka&from=2026-11-01&to=2026-11-30`);
  const attention = region(page, 'Needs attention');
  await attention.getByRole('link', { name: /Tarnwood Dhaka is out of date/ }).click();
  await page.getByRole('link', { name: 'Tarnwood Dhaka shop' }).click();
  await page.getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByText('The simulated shop answered.')).toBeVisible();
  await page.getByRole('button', { name: 'Sync now' }).click();
  const newest = region(page, 'Syncs').getByRole('listitem').first();
  await expect(newest).toContainText(`${after.created} new, ${after.updated} updated`);
  await expect(newest).toContainText('Done');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(region(page, 'State')).toContainText('None stopped');

  await page.goto(`${APP}/overview?store=tarnwood-dhaka&from=2026-11-01&to=2026-11-30`);
  const sales = (after.netSalesMinor / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
  await expect(page.getByRole('main')).toContainText(sales);
  await expect(region(page, 'Needs attention')).not.toContainText('out of date');
});

test('a valid, a repeated and a late webhook end up as one correct order', async ({ page }) => {
  await openShop(page);
  await happens(page, /^New order/);
  await expect(received(page).first()).toContainText('New order');
  await happens(page, /^Same message twice/);
  await expect(page.getByText(/Message 2 was recognised as a repeat/)).toBeVisible();
  await expect(received(page).first()).toContainText('Sent once more, counted once');
  await happens(page, /^Messages in the wrong order/);
  await expect(received(page).filter({ hasText: 'Older, ignored' })).toHaveCount(1);
  await received(page).filter({ hasText: 'Older, ignored' }).getByRole('link').click();
  await expect(region(page, 'What happened')).toContainText('nothing was changed');
  const content = region(page, 'What was received');
  await expect(content).toContainText('"billing": "removed"');
  await expect(content).not.toContainText('example.test');
});

test('a forged webhook is refused, and a lost one is found by the next sync', async ({ page }) => {
  await openShop(page);
  await happens(page, /^Forged message/);
  await expect(page.getByText(/refused \(401\)/)).toBeVisible();
  await expect(received(page)).toHaveCount(2);
  await happens(page, /^Lost message/);
  await expect(page.getByText('No message reached AXIS.')).toBeVisible();
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(region(page, 'Syncs').getByRole('listitem').first()).toContainText(
    `${after.created + 1} new`,
  );
});

test('a webhook that cannot be used alerts people, and can be retried and closed', async ({
  page,
}) => {
  await openShop(page);
  await happens(page, /^Order in dollars/);
  await expect(received(page).first()).toContainText('Failed');
  const bell = page.getByRole('button', { name: /^Alerts, \d+ unread/ });
  await bell.click();
  const alerts = page.getByRole('group', { name: 'Alerts' });
  await alerts.getByRole('button', { name: /from Tarnwood Dhaka shop stopped/ }).click();
  const story = region(page, 'What happened');
  await expect(story).toContainText('The order is in USD, but this store keeps its books in BDT.');
  await expect(story.getByText(/^Try \d/)).toHaveCount(1);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(story.getByText(/^Try \d/)).toHaveCount(2);
  await expect(page.getByRole('main')).toContainText('Failed');
  await page.getByRole('button', { name: 'Close without retry' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close job' }).click();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await page.goto(`${APP}/activity?show=attention`);
  await expect(region(page, 'Jobs')).not.toContainText('Order 10');
});

test('a sync that times out waits, tries again by itself and shows both tries', async ({
  page,
}) => {
  test.slow();
  await openShop(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Simulated shop').selectOption('timeoutOnce');
  await dialog.getByRole('button', { name: 'Save settings' }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(region(page, 'Syncs').getByRole('listitem')).toHaveCount(5);
  await region(page, 'Syncs').getByRole('listitem').first().getByRole('link').click();
  const story = region(page, 'What happened');
  await expect(story).toContainText('Try 1: no answer in time');
  await expect(story).toContainText(/Next try in about \d+ seconds/);
  // The real pause, about 16 seconds.
  await expect(story).toContainText('Try 2: done', { timeout: 40_000 });
  await expect(story).toContainText(/Waited 1\d/);
});

test('a paused integration takes nothing in', async ({ page }) => {
  await openShop(page);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect(page.getByText(/^Paused\. Webhooks are turned away/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeDisabled();
  await expect(region(page, 'Let something happen in the shop')).toHaveCount(0);
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeEnabled();
});

const HEADER = 'Ref,Email,SKU,Quantity,Paid';
async function upload(page: Page, ...lines: string[]) {
  await page.goto(`${APP}/integrations/imports`);
  await page.getByLabel('Order file').setInputFiles({
    name: 'market.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from([HEADER, ...lines].join('\n')),
  });
  await expect(page.getByRole('heading', { level: 1, name: 'market.csv' })).toBeVisible();
}

test('a file is mapped, checked, imported once and never twice', async ({ page }) => {
  await openDemo(page);
  const lines = [
    'E-1,ada@example.test,MUG-SAND,2,yes',
    'E-2,ben@example.test,MUG-SAND,1,no',
    'E-3,cy@example.test,NOPE,1,no',
  ];
  await upload(page, ...lines);
  const check = page.getByRole('button', { name: 'Check the file' });
  await expect(check).toBeDisabled();
  await expect(page.getByText('Still to choose: order number.')).toBeVisible();
  await page.getByLabel('Meaning of Ref').selectOption('Order number');
  await check.click();
  await expect(region(page, 'What will happen')).toContainText('2 new orders worth');
  await expect(region(page, 'Problems')).toContainText(
    'This store sells no product with this SKU.',
  );
  await page.getByRole('button', { name: 'Import 2 orders' }).click();
  await expect(region(page, 'Imported')).toContainText('2 new orders.');
  await region(page, 'Imported').getByRole('link', { name: 'Open orders' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Orders' })).toBeVisible();

  // The same file again: the columns are remembered and nothing is left to do.
  await upload(page, ...lines);
  await check.click();
  await expect(region(page, 'What will happen')).toContainText('2 orders already imported');
  await expect(page.getByRole('button', { name: /^Import \d/ })).toHaveCount(0);
});

test('a file that is no CSV is refused with a reason', async ({ page }) => {
  await openDemo(page);
  await page.goto(`${APP}/integrations/imports`);
  const buffer = Buffer.from([0x50, 0x4b, 3, 4, 0xff, 0xfe]);
  await page.getByLabel('Order file').setInputFiles({
    name: 'orders.xlsx',
    mimeType: 'application/vnd.ms-excel',
    buffer,
  });
  await expect(page.getByRole('alert')).toContainText('not UTF-8 text');
});

test('automations can be switched, and say what they did', async ({ page }) => {
  await openDemo(page);
  await page.goto(`${APP}/automations`);
  const summary = region(page, 'Daily summaries').getByRole('article', { name: '29 Nov 2026' });
  await expect(summary).toContainText('Tarnwood Home', { timeout: 20_000 });
  await expect(summary).toContainText('Tarnwood Dhaka');
  const alerts = page.getByRole('switch', { name: 'Low-stock alerts' });
  await expect(alerts).toBeChecked();
  await alerts.click();
  await expect(alerts).not.toBeChecked();
  await page.reload();
  await expect(alerts).not.toBeChecked();
});

test('roles see only their part', async ({ page }) => {
  await signIn(page, 'support@example.test');
  await page.goto(`${APP}/integrations`);
  await expect(page.getByText('Your role does not include integrations')).toBeVisible();
  await page.goto(`${APP}/activity`);
  await expect(page.getByText('Your role does not include activity')).toBeVisible();
  await page.context().clearCookies();
  await signIn(page, 'inventory@example.test');
  await page.goto(`${APP}/activity?show=attention`);
  await region(page, 'Jobs').getByRole('link').filter({ hasText: 'Sync with' }).click();
  await expect(region(page, 'What happened')).toContainText('Stopped after 4 tries.');
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});
