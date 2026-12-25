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
    return { overflow: document.documentElement.scrollWidth - innerWidth, cut };
  });
  expect(layout).toEqual({ overflow: 0, cut: [] });
}

for (const size of SIZES) {
  test(`fits and is accessible at ${size.width}`, async ({ page }) => {
    await page.setViewportSize(size);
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
] as const;

/** Visits every Phase 2 screen, with one order and one product opened. */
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
    ['products?q=apron', 'Canvas apron', 'Stock movements'],
  ] as const) {
    await page.goto(`/app/tarnwood/${path}`);
    await page.getByRole('link', { name: link, exact: true }).click();
    await expect(region(page, name)).toBeVisible();
    await settled(page);
    await visit();
  }
}

for (const size of SIZES) {
  test(`orders, products and inventory fit at ${size.width}`, async ({ page }) => {
    test.slow();
    await page.setViewportSize(size);
    await eachScreen(page, () => check(page));
  });
}

test('touch targets are large enough on phones', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  const measure = async () => {
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('button, a, select, input')]
        .filter(
          (el) => el.checkVisibility() && !el.closest('dt, .sr-only') && !el.matches('.sr-only'),
        )
        // Links within text are held to the 24 pixels of WCAG 2.2, which axe checks.
        .filter((el) => !(el.matches('a') && getComputedStyle(el).display === 'inline'))
        .filter((el) => !el.matches('li a.link'))
        .map((el) => {
          // Some links cover their whole row.
          const covers = getComputedStyle(el, '::after').position === 'absolute';
          return (covers && el.closest('.relative')) || el;
        })
        .filter((el) => el.getBoundingClientRect().height < 44)
        .map((el) => el.outerHTML.slice(0, 120)),
    );
    expect(small).toEqual([]);
  };
  await eachScreen(page, measure);
  await page.goto('/app/tarnwood/overview');
  await settled(page);
  await measure();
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
