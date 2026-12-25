import { beforeAll, describe, expect, it } from 'vitest';
import type { FulfillmentQueue } from '@axis/contracts';
import expected from '../../../tests/fixtures/expected-totals.json';
import { makeApp, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app } = makeApp();
const W = '/workspaces/tarnwood';

let owner: Awaited<ReturnType<typeof signIn>>;
beforeAll(async () => {
  owner = await signIn(app, 'owner@example.test');
});

describe('the fulfillment queue', () => {
  const queue = async (query = '') =>
    (await owner.get(`${W}/fulfillment?store=tarnwood-home${query}`).expect(200))
      .body as FulfillmentQueue;

  it('holds paid open orders, oldest first, with what is reserved for them', async () => {
    const { openFulfillment, unpaid } = expected.stores['tarnwood-home'];
    const all = await queue();
    expect([all.total, all.unpaid]).toEqual([openFulfillment - unpaid, unpaid]);
    const times = all.orders.map((order) => Date.parse(order.placedAt));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    for (const order of all.orders) {
      const detail = (await owner.get(`${W}/orders/${order.id}`)).body;
      const open = detail.items.filter((item: { remaining: number }) => item.remaining > 0);
      expect(order.lines.map((line) => [line.sku, line.quantity]).sort()).toEqual(
        open.map((item: { sku: string; remaining: number }) => [item.sku, item.remaining]).sort(),
      );
    }
    const units = all.orders.flatMap((order) => order.lines).reduce((n, l) => n + l.quantity, 0);
    expect(all.locations.reduce((n, place) => n + place.units, 0)).toBe(units);
  });

  it('narrows to one location and says what waits elsewhere', async () => {
    const all = await queue();
    const place = all.locations[0] as { id: string; name: string; units: number };
    const here = await queue(`&location=${place.id}`);
    const lines = here.orders.flatMap((order) => order.lines);
    expect(new Set(lines.map((line) => line.location))).toEqual(new Set([place.name]));
    expect(lines.reduce((n, line) => n + line.quantity, 0)).toBe(place.units);
    const order = here.orders[0];
    const whole = all.orders.find((row) => row.id === order?.id);
    const count = (rows: { quantity: number }[] = []) => rows.reduce((n, l) => n + l.quantity, 0);
    expect(count(order?.lines) + (order?.elsewhere ?? 0)).toBe(count(whole?.lines));
  });
});
