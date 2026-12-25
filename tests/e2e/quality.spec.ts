import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, openDemo, region, settled, signIn, test } from './helpers';

const SIZES = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1180, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

async function check(page: Page) {
  // Colours are only final once opening animations end.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
  const layout = await page.evaluate(() => {
    const cut = [...document.querySelectorAll<HTMLElement>('main *')]
      .filter((el) => el.checkVisibility() && el.childElementCount === 0 && el.textContent)
      .filter((el) => !el.closest('.sr-only, svg, select, .truncate, .overflow-x-auto'))
      .filter((el) => {
        const box = el.getBoundingClientRect();
        return box.right > innerWidth + 0.5 || box.left < -0.5;
      })
      .map((el) => el.textContent);
    const wide = [...document.querySelectorAll<HTMLElement>('main table')]
      .filter((table) => table.checkVisibility() && !table.closest('.overflow-x-auto'))
      .filter((table) => {
        const panel = table.closest('section');
        return !!panel && table.offsetWidth > panel.clientWidth;
      })
      .map((table) => table.closest('section')?.getAttribute('aria-label') ?? 'A table');
    return { overflow: document.documentElement.scrollWidth - innerWidth, cut, wide };
  });
  expect(layout).toEqual({ overflow: 0, cut: [], wide: [] });
}

for (const size of SIZES) {
  test(`fits and is accessible at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await check(page);
    const missing = await page.evaluate(async () => {
      const pictures = [...document.images];
      for (const picture of pictures) picture.loading = 'eager';
      await Promise.allSettled(pictures.map((picture) => picture.decode()));
      return pictures.filter((picture) => !picture.naturalWidth).map((picture) => picture.src);
    });
    expect(missing).toEqual([]);
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Open the demo' })).toBeVisible();
    await check(page);
    await openDemo(page);
    await expect(page.getByRole('slider')).toBeVisible();
    await check(page);
  });
}

const SCREENS = [
  ['orders', 'Order list'],
  ['orders/new', 'Items'],
  ['products', 'Product list'],
  ['products/new', 'Variants'],
  ['inventory', 'Stock list'],
  ['inventory/movements', 'Movements'],
  ['inventory/locations', 'Location list'],
  ['fulfillment', 'Orders to pack'],
  ['returns', 'Return list'],
  ['customers', 'Customer list'],
  ['sales', 'Channels'],
  ['sales?from=2026-11-01&to=2026-11-30&store=tarnwood-dhaka&measure=average&group=week', 'Trend'],
  ['reports', 'Sales by day'],
  ['reports?type=products', 'Sales by product'],
  ['reports?type=orders', 'Orders'],
  ['reports?type=stores', 'Stores'],
  ['marketing/events', 'Event stream'],
  ['marketing/events?hours=168&state=failed', 'Event stream'],
  ['marketing/funnel', 'Visits by step'],
  ['marketing/pixels', 'Where events come from'],
  ['integrations', 'Other shops'],
  ['integrations/imports', 'What a file needs'],
  ['activity', 'Jobs'],
  ['automations', 'Rules'],
  ['settings', 'Stores'],
  ['settings/team', 'Members'],
  ['settings/audit-log', 'Changes'],
  ['settings/preferences', 'Password'],
] as const;

/** Visits every AXIS screen, with one order, one customer and one product opened. */
async function eachScreen(page: Page, visit: () => Promise<void>) {
  await signIn(page, 'owner@example.test');
  for (const [path, name] of SCREENS) {
    await page.goto(`/app/tarnwood/${path}`);
    await expect(region(page, name)).toBeVisible();
    await settled(page);
    await visit();
  }
  for (const [path, link, name] of [
    ['orders?q=AX-1248', 'AX-1248', 'Shipments'],
    ['orders?q=AX-1201', 'AX-1201', 'Returns'],
    ['returns?status=completed', 'AX-1201-R1', 'Refund (simulated)'],
    ['returns?status=requested', 'AX-1236-R1', 'Expected refund'],
    ['customers?q=Customer%20039', 'Customer 039', 'History'],
    ['products?q=apron', 'Canvas apron', 'Stock movements'],
    ['integrations', 'Tarnwood Dhaka shop', 'Syncs'],
  ] as const) {
    await page.goto(`/app/tarnwood/${path}`);
    await page.getByRole('link', { name: link, exact: true }).click();
    await expect(region(page, name)).toBeVisible();
    await settled(page);
    await visit();
  }
  await page.goto('/app/tarnwood/activity?type=webhook');
  await region(page, 'Jobs')
    .getByRole('link', { name: /Order 1056/ })
    .click();
  await expect(region(page, 'What was received')).toBeVisible();
  await visit();
}

for (const size of SIZES) {
  test(`the working screens fit at ${size.width}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(size);
    await eachScreen(page, () => check(page));
  });
}

/** Visits every shop screen, up to a paid order. */
async function eachShopScreen(page: Page, visit: () => Promise<void>) {
  const shop = '/shop/tarnwood-home';
  await page.goto(shop);
  await expect(page.getByRole('link', { name: 'Stoneware mug' })).toBeVisible();
  await visit();
  await page.getByRole('button', { name: 'Choose what' }).click();
  await visit();
  await page.getByRole('button', { name: 'Save choices' }).click();
  await page.goto(`${shop}/products/glazed-serving-bowl`);
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await expect(page.getByText(/in your cart/)).toBeVisible();
  await visit();
  await page.goto(`${shop}/cart`);
  await expect(page.getByRole('link', { name: 'Go to checkout' })).toBeVisible();
  await visit();
  await page.goto(`${shop}/checkout`);
  await page.getByText('Decline the payment').click();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await visit();
  await page.getByText('Approve the payment').click();
  await page.getByRole('button', { name: 'Place order' }).click();
  await expect(page.getByRole('heading', { name: 'Thank you' })).toBeVisible();
  await settled(page);
  await visit();
}

for (const size of SIZES) {
  test(`the shop fits at ${size.width}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(size);
    await eachShopScreen(page, () => check(page));
  });
}

/** Everything that can be tapped is at least 44 pixels high. */
async function measure(page: Page) {
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('button, a, select, input')]
      .filter(
        (el) => el.checkVisibility() && !el.closest('dt, .sr-only') && !el.matches('.sr-only'),
      )
      // Links within text are held to the 24 pixels of WCAG 2.2, which axe checks.
      .filter((el) => !(el.matches('a') && getComputedStyle(el).display === 'inline'))
      .filter((el) => !el.matches('li a.link'))
      .map((el) => {
        // Some links cover their whole row, and a label belongs to its field.
        const covers = getComputedStyle(el, '::after').position === 'absolute';
        return (covers && el.closest('.relative')) || el.closest('label') || el;
      })
      .filter((el) => el.getBoundingClientRect().height < 44)
      .map((el) => el.outerHTML.slice(0, 120)),
  );
  expect(small).toEqual([]);
}

test('touch targets are large enough on phones', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  await eachScreen(page, () => measure(page));
  await page.goto('/app/tarnwood/overview');
  await settled(page);
  await measure(page);
});

test('touch targets in the shop are large enough on phones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await eachShopScreen(page, () => measure(page));
});

test('dialogs hold focus, name their fields and give focus back', async ({ page }) => {
  await signIn(page, 'owner@example.test');
  await page.goto('/app/tarnwood/inventory?q=TRV-STD');
  const menu = page.getByRole('button', { name: 'Actions for TRV-STD at Main warehouse' });
  for (const [action, title] of [
    ['Adjust stock', 'Adjust stock'],
    ['Transfer', 'Transfer stock'],
    ['Set reorder point', 'Set reorder point'],
  ] as const) {
    await menu.click();
    await page.getByRole('button', { name: action }).click();
    const dialog = page.getByRole('dialog', { name: title });
    await expect(dialog).toBeVisible();
    await check(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
  const receive = page.getByRole('button', { name: 'Receive stock' });
  await receive.click();
  const dialog = page.getByRole('dialog', { name: 'Receive stock' });
  await dialog.getByRole('combobox', { name: 'Product' }).fill('mug');
  await expect(dialog.getByRole('listbox').getByRole('option')).toHaveCount(2);
  await check(page);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('combobox', { name: 'Product' })).toHaveValue(/MUG-SLATE/);
  await dialog.getByRole('button', { name: 'Receive stock' }).click();
  await expect(dialog.getByLabel('Quantity')).toHaveAccessibleDescription(/whole number/);
  await check(page);
  await page.keyboard.press('Escape');
  await expect(receive).toBeFocused();
});

test('the event inspector and source dialogs are accessible', async ({ page }) => {
  await signIn(page, 'marketing@example.test');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/tarnwood/marketing/events');
  const first = region(page, 'Events').getByRole('listitem').getByRole('button').first();
  await first.click();
  const inspector = page.getByRole('dialog');
  await expect(inspector.getByText('What each source got')).toBeVisible();
  await settled(page);
  await check(page);
  await page.keyboard.press('Escape');
  await expect(inspector).toBeHidden();
  await expect(first).toBeFocused();
  await page.goto('/app/tarnwood/marketing/pixels');
  for (const name of ['Add source', 'Edit Meta simulator', 'Send a test to Meta simulator']) {
    await page.getByRole('button', { name }).click();
    await expect(page.getByRole('dialog', { name })).toBeVisible();
    await check(page);
    await measure(page);
    await page.keyboard.press('Escape');
  }
});

test('integration dialogs, the alerts and a checked file are accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page);
  await page.goto('/app/tarnwood/integrations');
  await page.getByRole('button', { name: /^Alerts/ }).click();
  await expect(page.getByRole('group', { name: 'Alerts' }).getByRole('listitem')).not.toHaveCount(
    0,
  );
  await check(page);
  await measure(page);
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Tarnwood Dhaka shop' }).click();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: /^Settings of/ })).toBeVisible();
  await check(page);
  await measure(page);
  await page.keyboard.press('Escape');
  await page.goto('/app/tarnwood/integrations/imports');
  await page.getByLabel('Order file').setInputFiles({
    name: 'orders.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Order,Email,SKU,Quantity\nQ-1,q@example.test,MUG-SAND,1\nQ-2,q,X,1'),
  });
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(region(page, 'Problems')).toBeVisible();
  await check(page);
  await measure(page);
});

test('the phone menu traps focus and gives it back', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page);
  const open = page.getByRole('button', { name: 'Open menu' });
  await open.click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu.getByRole('link', { name: 'Overview' })).toBeVisible();
  await check(page);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(open).toBeFocused();
});

test('popups close with Escape and return focus', async ({ page }) => {
  await openDemo(page);
  const dates = page.getByRole('button', { name: /^Dates:/ });
  await dates.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Last 7 days' })).toBeFocused();
  await check(page);
  await page.keyboard.press('Escape');
  await expect(dates).toBeFocused();
  await page.getByRole('button', { name: 'What orders means' }).click();
  await expect(page.getByText('Confirmed and completed orders')).toBeVisible();
});

test('the first Tab offers to skip to the content', async ({ page }) => {
  await openDemo(page);
  await page.reload();
  await settled(page);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

test('nothing moves when reduced motion is on', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDemo(page);
  const moving = await page.evaluate(
    () =>
      [...document.querySelectorAll('*')].filter((el) => {
        const style = getComputedStyle(el);
        return style.animationName !== 'none' || parseFloat(style.transitionDuration) > 0;
      }).length,
  );
  expect(moving).toBe(0);
});

test('zoomed text still fits', async ({ page }) => {
  // 1440 at 400% zoom gives a 360 pixel layout, covered above. This covers 200%.
  await page.setViewportSize({ width: 720, height: 450 });
  await openDemo(page);
  await check(page);
});
