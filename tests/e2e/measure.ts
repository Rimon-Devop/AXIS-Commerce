/**
 * Loading, stability and response of real pages in Chromium, on a slowed-down
 * phone and a normal desktop. Start the server first:
 * `pnpm build && pnpm exec tsx scripts/e2e-server.ts`.
 */
import { chromium, type Page } from '@playwright/test';
import { E2E_ORIGIN } from './settings';

const RUNS = 3;
const PAGES: [string, string, ((page: Page) => Promise<void>)?][] = [
  ['Start page', '/'],
  ['Demo shop', '/shop/tarnwood-home'],
  [
    'Overview',
    '/app/tarnwood/overview',
    async (page) => {
      const open = page.getByRole('group', { name: 'Orders' }).getByRole('button').nth(1);
      await open.hover();
      await rest(page);
      await open.click();
    },
  ],
  [
    'Orders',
    '/app/tarnwood/orders',
    async (page) => {
      const search = page.getByRole('searchbox').first();
      await search.click();
      await rest(page);
      await search.pressSequentially('AX-12', { delay: 60 });
    },
  ],
];
const PROFILES = [
  // The values that Lighthouse uses for a mid-range phone on a slow 4G line.
  { name: 'phone', width: 390, height: 844, cpu: 4, delay: 150, bytes: (1.6 * 1024 * 1024) / 8 },
  { name: 'desktop', width: 1440, height: 900, cpu: 1, delay: 40, bytes: (10 * 1024 * 1024) / 8 },
];
interface Vitals {
  lcp: number;
  cls: number;
  slowest: number;
}
/** Forgets what came before, so loading and scrolling do not count as a slow answer. */
async function rest(page: Page) {
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    (window as unknown as { vitals: Vitals }).vitals.slowest = 0;
  });
}
const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

const browser = await chromium.launch();
console.log(`Chromium ${browser.version()}, ${RUNS} cold loads each, middle value shown`);
for (const profile of PROFILES) {
  for (const [name, path, act] of PAGES) {
    const results: (Vitals & { bytes: number })[] = [];
    for (let run = 0; run < RUNS; run++) {
      const { width, height } = profile;
      const context = await browser.newContext({ viewport: { width, height } });
      if (path.startsWith('/app')) {
        await context.request.post(`${E2E_ORIGIN}/api/v1/demo/sessions`, {
          headers: { Origin: E2E_ORIGIN },
          data: {},
        });
      }
      const page = await context.newPage();
      const devtools = await context.newCDPSession(page);
      await devtools.send('Network.enable');
      await devtools.send('Network.emulateNetworkConditions', {
        ...{ offline: false, latency: profile.delay },
        ...{ downloadThroughput: profile.bytes, uploadThroughput: profile.bytes },
      });
      await devtools.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
      let bytes = 0;
      devtools.on('Network.loadingFinished', (event) => (bytes += event.encodedDataLength));
      // tsx wraps named functions in this helper, which a page does not have.
      await page.addInitScript('globalThis.__name = (value) => value');
      await page.addInitScript(() => {
        const vitals = { lcp: 0, cls: 0, slowest: 0 };
        Object.assign(window, { vitals });
        const watch = (type: string, take: (entry: PerformanceEntry) => void, options = {}) =>
          new PerformanceObserver((list) => list.getEntries().forEach(take)).observe({
            ...{ type, buffered: true },
            ...options,
          });
        watch('largest-contentful-paint', (entry) => (vitals.lcp = entry.startTime));
        watch('layout-shift', (entry) => {
          const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
          if (!shift.hadRecentInput) vitals.cls += shift.value;
        });
        watch('event', (entry) => (vitals.slowest = Math.max(vitals.slowest, entry.duration)), {
          durationThreshold: 16,
        });
      });
      await page.goto(`${E2E_ORIGIN}${path}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);
      const loaded = bytes;
      const { lcp, cls } = await page.evaluate(
        () => (window as unknown as { vitals: Vitals }).vitals,
      );
      await act?.(page);
      await page.waitForTimeout(400);
      const { slowest } = await page.evaluate(
        () => (window as unknown as { vitals: Vitals }).vitals,
      );
      results.push({ lcp, cls, slowest, bytes: loaded });
      await context.close();
    }
    console.log(
      [
        profile.name.padEnd(8),
        name.padEnd(11),
        `LCP ${((middle(results.map((r) => r.lcp)) ?? 0) / 1000).toFixed(2)} s`,
        `CLS ${(middle(results.map((r) => r.cls)) ?? 0).toFixed(3)}`,
        act ? `slowest input ${middle(results.map((r) => r.slowest))} ms` : 'no input measured',
        `${Math.round((middle(results.map((r) => r.bytes)) ?? 0) / 1024)} kB`,
      ].join('  '),
    );
  }
}
await browser.close();
