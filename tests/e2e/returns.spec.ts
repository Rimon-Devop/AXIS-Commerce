import fixture from '../fixtures/expected-totals.json' with { type: 'json' };
import { expect, openDemo, region, signIn, test } from './helpers';

const { returns } = fixture.stores['tarnwood-home'];
const open = returns.requested + returns.approved + returns.received;

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`a return goes from the order to the refund at ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await openDemo(page);
    // AX-1235 holds three products, one of each.
    await page.goto('/app/tarnwood/orders?q=AX-1235');
    await page.getByRole('link', { name: 'AX-1235', exact: true }).click();
    await page.getByRole('button', { name: 'Start a return' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Request return' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Enter how many units come back.');
    await dialog.getByLabel('Oak serving tray, Small').fill('2');
    await dialog.getByLabel('Reason').selectOption('damaged');
    await dialog.getByRole('button', { name: 'Request return' }).click();
    await expect(dialog.getByText('Only 1 unit of Oak serving tray, Small can')).toBeVisible();
    await dialog.getByLabel('Oak serving tray, Small').fill('1');
    await dialog.getByRole('button', { name: 'Request return' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'AX-1235-R1' })).toBeVisible();
    // By hand: 54.00 and 8% tax. Shipping stays.
    const refund = region(page, 'Expected refund');
    for (const amount of ['$54.00', '$4.32', '$58.32']) await expect(refund).toContainText(amount);
    await page.getByRole('button', { name: 'Approve' }).click();
    await dialog.getByRole('button', { name: 'Approve return' }).click();
    await page.getByRole('button', { name: 'Receive goods' }).click();
    await expect(dialog.getByLabel('Location')).toHaveValue(/^[0-9a-f]{24}$/);
    await dialog.getByRole('button', { name: 'Receive goods' }).click();
    await expect(region(page, 'Goods')).toContainText('1 back in stock');
    await page.getByRole('button', { name: 'Record refund' }).click();
    await expect(dialog).toContainText('no money moves');
    await dialog.getByRole('button', { name: 'Record refund' }).click();
    await expect(region(page, 'Refund (simulated)')).toContainText('$58.32');
    await expect(page.getByRole('button', { name: /Approve|Reject|Receive|Record/ })).toHaveCount(
      0,
    );

    await page.getByRole('link', { name: 'AX-1235', exact: true }).click();
    await expect(region(page, 'Payment')).toContainText(/Refunded \(simulated\).*58\.32/);
    await expect(page.getByText('Part refunded')).toBeVisible();
    await page.goto('/app/tarnwood/inventory/movements?type=returned');
    await expect(
      region(page, 'Movements').getByRole('link', { name: 'AX-1235' }).filter({ visible: true }),
    ).toBeVisible();
    await page.goto('/app/tarnwood/sales');
    const returned = fixture.stores['tarnwood-home'].sales.returnedMinor + 5400;
    await expect(page.locator('dl').first()).toContainText(`$${(returned / 100).toFixed(2)}`);
  });
}

test('the list has a tab for each state and the number that is not finished', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto('/app/tarnwood/returns');
  await expect(
    page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Returns/ }),
  ).toContainText(String(open));
  for (const [state, count] of Object.entries(returns)) {
    await page.getByRole('button', { name: new RegExp(`^${state}`, 'i') }).click();
    await expect(page).toHaveURL(new RegExp(`status=${state}`));
    await expect(region(page, 'Return list').locator('tbody tr')).toHaveCount(count);
  }
  await page.goto('/app/tarnwood/returns?store=tarnwood-dhaka');
  await expect(page.getByText(/are returned in the store they come from/)).toBeVisible();
});

test('each role sees only the steps it may take', async ({ page }) => {
  await signIn(page, 'support@example.test');
  await page.goto('/app/tarnwood/returns?status=requested');
  await region(page, 'Return list').getByRole('link').first().click();
  await expect(region(page, 'Expected refund')).toBeVisible();
  await expect(page.getByRole('button', { name: /Approve|Reject/ })).toHaveCount(0);
  await page.context().clearCookies();
  await signIn(page, 'inventory@example.test');
  await page.goto('/app/tarnwood/returns?status=approved');
  await region(page, 'Return list').getByRole('link').first().click();
  await expect(page.getByRole('button', { name: 'Receive goods' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reject' })).toHaveCount(0);
  await page.context().clearCookies();
  await signIn(page, 'marketing@example.test');
  await page.goto('/app/tarnwood/returns');
  await expect(page.getByText('Your role does not include returns')).toBeVisible();
});
