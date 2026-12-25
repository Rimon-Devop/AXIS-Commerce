import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, openDemo, settled, test } from './helpers';

const SIZES = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1180, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

async function check(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(
    violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
  ).toEqual([]);
  const layout = await page.evaluate(() => {
    const cut = [...document.querySelectorAll<HTMLElement>('main *')]
      .filter((el) => el.checkVisibility() && el.childElementCount === 0 && el.textContent)
      .filter((el) => !el.closest('.sr-only, svg, select, .truncate'))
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

test('touch targets are large enough on phones', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDemo(page);
  const small = await page.evaluate(() =>
    [...document.querySelectorAll('button, a, select')]
      .filter(
        (el) => el.checkVisibility() && !el.closest('dt, .sr-only') && !el.matches('.sr-only'),
      )
      .filter((el) => el.getBoundingClientRect().height < 44)
      .map((el) => el.textContent),
  );
  expect(small).toEqual([]);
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
