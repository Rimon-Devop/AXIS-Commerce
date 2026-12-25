/**
 * The main journey in stock Firefox, through its own WebDriver, because
 * Playwright needs a patched build. Start the server first, then:
 * `FIREFOX=… GECKODRIVER=… pnpm exec tsx tests/e2e/firefox.ts [folder for pictures]`.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import expected from '../fixtures/expected-totals.json' with { type: 'json' };
import { E2E_ORIGIN } from './settings';

const { FIREFOX = 'firefox', GECKODRIVER = 'geckodriver' } = process.env;
const pictures = process.argv[2];
const driver = spawn(GECKODRIVER, ['--port', '4999'], { stdio: 'ignore' });
const base = 'http://127.0.0.1:4999';
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function send<T>(method: string, path: string, body?: object): Promise<T> {
  const answer = await fetch(base + path, {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
    headers: { 'Content-Type': 'application/json' },
  });
  const { value } = (await answer.json()) as { value: T & { error?: string; message?: string } };
  if (!answer.ok) throw new Error(`${path}: ${value.message}`);
  return value;
}

let session = '';
const ELEMENT = 'element-6066-11e4-a52e-4f735466cecf';
const run = <T>(script: string, ...args: unknown[]) =>
  send<T>('POST', `${session}/execute/sync`, { script, args });
const open = (path: string) => send('POST', `${session}/url`, { url: E2E_ORIGIN + path });
/** Waits for a visible element with this text, inside whatever is on top. */
async function find(css: string, text: string): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const found = await run<Record<string, string> | null>(
      `const root = document.querySelector('dialog[open]') ?? document;
       return [...root.querySelectorAll(arguments[0])].find((el) => el.checkVisibility() &&
         [el.getAttribute('aria-label') ?? '', el.textContent.replace(/[^\\S ]+/g, ' ').trim()].some((text) => new RegExp(arguments[1]).test(text))) ?? null`,
      css,
      text,
    );
    if (found?.[ELEMENT]) return found[ELEMENT];
    await pause(100);
  }
  throw new Error(`Not found: ${css} with ${text}`);
}
async function click(css: string, text: string) {
  const element = await find(css, text);
  await run('arguments[0].scrollIntoView({ block: "center" })', { [ELEMENT]: element });
  await send('POST', `${session}/element/${element}/click`, {});
}
const key = (value: string) =>
  send('POST', `${session}/actions`, {
    actions: [
      {
        ...{ type: 'key', id: 'keys' },
        actions: [
          { type: 'keyDown', value },
          { type: 'keyUp', value },
        ],
      },
    ],
  });
async function picture(name: string) {
  await pause(400);
  const wide = await run<number>('return document.documentElement.scrollWidth - innerWidth');
  assert.equal(wide, 0, `${name} is wider than the screen`);
  if (!pictures) return;
  const data = await send<string>('GET', `${session}/screenshot`);
  writeFileSync(`${pictures}/${name}.png`, Buffer.from(data, 'base64'));
}
async function step(name: string, work: () => Promise<void>) {
  await work();
  console.log(`passed  ${name}`);
}

try {
  for (let i = 0; i < 50 && !session; i++) {
    await pause(100);
    if (!(await fetch(`${base}/status`).catch(() => null))) continue;
    const started = await send<{ sessionId: string; capabilities: { browserVersion: string } }>(
      'POST',
      '/session',
      {
        capabilities: {
          alwaysMatch: { 'moz:firefoxOptions': { binary: FIREFOX, args: ['-headless'] } },
        },
      },
    );
    session = `/session/${started.sessionId}`;
    console.log(`Firefox ${started.capabilities.browserVersion}`);
  }
  await send('POST', `${session}/window/rect`, { width: 1440, height: 1000 });

  await step('start page, then a private demo', async () => {
    await open('/');
    await find('h1', 'Orders, stock and tracking');
    await picture('firefox-start');
    await click('button', '^Open the demo$');
    await find('h1', '^Overview$');
  });
  await step('Overview shows the figure that the separate Python check worked out', async () => {
    await open('/app/tarnwood/overview?store=tarnwood-home&from=2026-11-01&to=2026-11-30');
    const { netSalesMinor } = expected.stores['tarnwood-home'].current;
    const sales = (netSalesMinor / 100).toLocaleString('en-US', { minimumFractionDigits: 2 });
    await find('main', sales.replace('.', '\\.'));
    await find('svg text', '30 Nov');
    await picture('firefox-overview');
  });
  await step('a shop order reaches AXIS, holds stock and is sent', async () => {
    await open('/shop/tarnwood-home/products/stoneware-mug');
    await click('button', '^Yes$');
    await click('button', 'Add to cart');
    await click('a', 'Go to cart');
    await click('a', 'Go to checkout');
    await click('button', '^Place order$');
    await click('a', 'Open this order in AXIS');
    await click('button', 'Send items');
    await key('\uE00C');
    await pause(200);
    assert.equal(await run('return document.querySelector("dialog.modal[open]") === null'), true);
    await click('button', 'Send items');
    await click('button', 'Send items');
    await find('main', 'order completed');
    await open('/app/tarnwood/inventory/movements');
    await find('tbody tr', 'Sent.*Stoneware mug');
  });
  await step('the purchase is joined from browser and server', async () => {
    await open('/app/tarnwood/marketing/events?hours=1');
    await find('tbody tr', 'Purchase.*Browser.+server');
  });
  await step('settings are saved', async () => {
    await open('/app/tarnwood/settings/team');
    await click('button', 'Invite someone');
    const field = await find('label', '^Email$');
    await send('POST', `${session}/element/${field}/click`, {});
    for (const letter of 'fox@example.test') await key(letter);
    await click('button', 'Create link');
    await find('h2', 'Invitation link');
    await click('button', '^Done$');
    await find('li', 'fox@example.test');
  });
  await step('phone width', async () => {
    // The narrowest window that Firefox allows.
    await send('POST', `${session}/window/rect`, { width: 500, height: 900 });
    for (const path of ['', 'app/tarnwood/overview', 'app/tarnwood/orders', 'shop/tarnwood-home']) {
      await open(`/${path}`);
      await find('h1', '.');
      await picture(`firefox-narrow-${path.split('/').at(-1) || 'start'}`);
    }
  });
} finally {
  if (session) await send('DELETE', session).catch(() => null);
  driver.kill();
}
