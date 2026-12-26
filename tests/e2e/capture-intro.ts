/**
 * Takes the pictures on the start page from the running app, by placing one
 * order in a private demo copy and following it. Start the server first:
 * `pnpm build && pnpm exec tsx scripts/e2e-server.ts`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Locator, type Page } from '@playwright/test';
import { E2E_ORIGIN } from './settings';

const OUT = path.resolve('apps/web/public/intro');
mkdirSync(OUT, { recursive: true });
const APP = '/app/tarnwood';
const SHOP = '/shop/tarnwood-home';
const sizes: Record<string, [number, number]> = {};
const browser = await chromium.launch();

/** WebP straight from the browser, `width` pixels wide. `most` cuts a long part, in CSS pixels. */
async function save(page: Page, name: string, part: Locator | null, width: number, most = 9999) {
  await page.locator('.skeleton').first().waitFor({ state: 'detached' });
  await page.mouse.move(0, 0);
  await page.evaluate(async () => {
    await document.fonts.ready;
    // The bar at the top would cover a part further down.
    const bar = document.querySelector<HTMLElement>('header.sticky');
    if (bar) bar.style.position = 'static';
    scrollTo(0, 0);
  });
  const box = part ? await part.boundingBox() : { x: 0, y: 0, ...page.viewportSize() };
  if (!box?.width || !box.height) throw new Error(`${name} is not visible`);
  const height = Math.min(box.height, most);
  const session = await page.context().newCDPSession(page);
  const { data } = await session.send('Page.captureScreenshot', {
    ...{ format: 'webp', quality: 82, captureBeyondViewport: true },
    clip: { x: box.x, y: box.y, width: box.width, height, scale: width / box.width },
  });
  const file = Buffer.from(data, 'base64');
  writeFileSync(path.join(OUT, `${name}.webp`), file);
  sizes[name] = [width, Math.round((width * height) / box.width)];
  console.log(name, sizes[name], `${Math.round(file.length / 1024)} kB`);
}

async function follow(wide: boolean) {
  const viewport = wide ? { width: 1440, height: 900 } : { width: 390, height: 844 };
  const context = await browser.newContext({
    ...{ baseURL: E2E_ORIGIN, locale: 'en-US', reducedMotion: 'reduce', viewport },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const region = (name: string) => page.getByRole('region', { name });
  const width = wide ? 1200 : 780;
  const name = (step: string) => (wide ? step : `${step}-m`);

  await page.goto('/login');
  await page.getByRole('button', { name: 'Open the demo' }).click();
  await page.getByRole('slider').waitFor();
  if (wide) {
    await save(page, 'overview', null, 2160);
    await save(page, 'overview-half', null, 1200);
    await page.setViewportSize({ width: 820, height: 1000 });
  } else {
    await save(page, 'overview-m', null, width, 600);
  }

  await page.goto(`${SHOP}/products/stoneware-mug`);
  await region('Privacy choice').getByRole('button', { name: 'Yes', exact: true }).click();
  await page.getByRole('button', { name: 'One more' }).click();
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await page.getByRole('link', { name: 'Go to cart' }).click();
  await page.getByRole('link', { name: 'Go to checkout' }).click();
  await page.getByRole('button', { name: 'Place order' }).waitFor();
  await save(page, name('checkout'), region('Summary'), width);
  await page.getByRole('button', { name: 'Place order' }).click();
  await page.getByRole('link', { name: 'Open this order in AXIS' }).click();
  await region('Items').waitFor();
  const order = page.url();
  await save(page, name('order'), page.getByRole('main'), width, wide ? 560 : 500);
  await page.goto(`${APP}/inventory/movements`);
  await region('Movements').waitFor();
  await save(page, name('ledger'), region('Movements'), width, wide ? 440 : 420);

  if (wide) await page.setViewportSize(viewport);
  await page.goto(`${APP}/marketing/events?hours=1`);
  await page
    .getByRole('button', { name: /Purchase/ })
    .first()
    .click();
  const inspector = wide ? region('Purchase') : page.getByRole('dialog');
  await save(page, name('event'), inspector, width, wide ? 446 : 470);
  if (wide) await page.setViewportSize({ width: 820, height: 1000 });
  await page.goto(order);
  await page.getByRole('button', { name: 'Send items' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send items' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  // The message at the bottom would cover the text.
  await page.getByText('Items sent').waitFor({ state: 'hidden' });
  await save(page, name('history'), region('History'), width);
  if (!wide) {
    await page.goto(`${APP}/orders`);
    await save(page, 'phone-orders', null, width);
  }
  await context.close();
}
await Promise.all([follow(true), follow(false)]);
/** The picture that chat programs show beside a link, and the icon for a phone's home screen. */
async function share() {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    baseURL: E2E_ORIGIN,
  });
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const folder = path.resolve('apps/web/public');
  await page.screenshot({ path: path.join(folder, 'share.jpg'), type: 'jpeg', quality: 86 });
  await page.setViewportSize({ width: 180, height: 180 });
  await page.goto('/favicon.svg');
  await page.screenshot({ path: path.join(folder, 'apple-touch-icon.png') });
}

await share();
await browser.close();
const file = path.resolve('apps/web/src/pages/intro-sizes.json');
writeFileSync(file, `${JSON.stringify(sizes, Object.keys(sizes).sort(), 2)}\n`);
