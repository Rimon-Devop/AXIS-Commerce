import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ProductDetail } from '@axis/contracts';
import { AuditLog, InventoryBalance, Movement, Product, Variant } from '../src/db/models';
import { makeApp, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app } = makeApp();
const W = '/workspaces/tarnwood';
const store = 'tarnwood-home';
let user: Awaited<ReturnType<typeof signIn>>;
let main: string;
let studio: string;
let n = 0;

beforeAll(async () => {
  user = await signIn(app, 'inventory@example.test');
  const locations = (await user.get(`${W}/locations`).expect(200)).body.items;
  main = locations[0].id;
  studio = locations[1].id;
});

async function product(fields: object = {}): Promise<ProductDetail> {
  n += 1;
  const body = {
    store,
    title: `Shelf item ${n}`,
    category: 'Test',
    variants: [{ sku: `S-${n}`, priceMinor: 1000 }],
    ...fields,
  };
  return (await user.post(`${W}/products`).send(body).expect(200)).body;
}
const receive = (variantId: string, quantity: number, locationId = main, key?: string) =>
  user
    .post(`${W}/inventory/receive`, key ? { 'Idempotency-Key': key } : {})
    .send({ store, variantId, locationId, quantity, reason: 'Delivery' });
async function shelf(quantity: number) {
  const variantId = (await product()).variants[0]?.id as string;
  const { body } = await receive(variantId, quantity).expect(200);
  return { variantId, balanceId: body.id as string };
}
const levels = async (variantId: string) => {
  const rows = await InventoryBalance.find({ variantId }).sort({ _id: 1 }).lean();
  return rows.map((row) => [row.onHand, row.reserved]);
};
const reconciliation = async (slug = store) =>
  (await user.get(`${W}/inventory/reconciliation?store=${slug}`).expect(200)).body;

describe('the seeded ledger', () => {
  it.each([
    ['tarnwood-home', 39],
    ['tarnwood-dhaka', 9],
  ])('%s matches its balances', async (slug, checked) => {
    expect(await reconciliation(slug)).toEqual({ checked, mismatches: [] });
  });

  it('reports a balance that was changed behind its back', async () => {
    const { variantId, balanceId } = await shelf(5);
    await InventoryBalance.updateOne({ _id: balanceId }, { onHand: 6 });
    const { mismatches } = await reconciliation();
    expect(mismatches).toMatchObject([{ onHand: 6, ledgerOnHand: 5, reserved: 0 }]);
    await InventoryBalance.updateOne({ _id: balanceId }, { onHand: 5 });
    expect(await levels(variantId)).toEqual([[5, 0]]);
  });
});

describe('receiving', () => {
  it('opens a balance the first time and adds to it later', async () => {
    const { variantId } = await shelf(5);
    await receive(variantId, 3).expect(200);
    expect(await levels(variantId)).toEqual([[8, 0]]);
    const moves = await Movement.find({ variantId }).sort({ _id: 1 }).lean();
    expect(moves.map((m) => [m.type, m.onHandChange, m.onHandAfter, m.reason])).toEqual([
      ['received', 5, 5, 'Delivery'],
      ['received', 3, 8, 'Delivery'],
    ]);
  });

  it('counts every one of many deliveries at the same moment', async () => {
    const variantId = (await product()).variants[0]?.id as string;
    await Promise.all(Array.from({ length: 6 }, () => receive(variantId, 2).expect(200)));
    expect(await levels(variantId)).toEqual([[12, 0]]);
    expect((await reconciliation()).mismatches).toEqual([]);
  });

  it('counts a repeated delivery note once', async () => {
    const variantId = (await product()).variants[0]?.id as string;
    const key = randomUUID();
    await receive(variantId, 4, main, key).expect(200);
    await receive(variantId, 4, main, key).expect(200);
    expect(await levels(variantId)).toEqual([[4, 0]]);
  });

  it('refuses imported and archived products', async () => {
    const imported = await user.get(`${W}/variants?store=tarnwood-dhaka`).expect(200);
    const body = { variantId: imported.body.items[0].id, locationId: main, quantity: 1 };
    const refused = await user
      .post(`${W}/inventory/receive`)
      .send({ ...body, store: 'tarnwood-dhaka', reason: 'Test' })
      .expect(409);
    expect(refused.body.error.code).toBe('SOURCE_OWNED');
    const old = await product();
    await user
      .post(`${W}/products/${old.id}/status`)
      .send({ version: 0, status: 'archived' })
      .expect(200);
    await receive(old.variants[0]?.id as string, 1).expect(409);
  });
});

describe('adjusting', () => {
  const adjust = (balanceId: string, version: number, change: number, reason = 'Count') =>
    user.post(`${W}/inventory/adjust`).send({ balanceId, version, change, reason });

  it('needs a reason and a change', async () => {
    const { balanceId } = await shelf(5);
    await adjust(balanceId, 1, -1, '').expect(400);
    await adjust(balanceId, 1, 0).expect(400);
    await adjust(balanceId, 1, 1.5).expect(400);
  });

  it('never goes below zero and changes nothing when refused', async () => {
    const { variantId, balanceId } = await shelf(5);
    const refused = await adjust(balanceId, 1, -6).expect(409);
    expect(refused.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await levels(variantId)).toEqual([[5, 0]]);
    await adjust(balanceId, 1, -5).expect(200);
    expect(await levels(variantId)).toEqual([[0, 0]]);
  });

  it('accepts one of two corrections made from the same screen', async () => {
    const { variantId, balanceId } = await shelf(5);
    const results = await Promise.all([adjust(balanceId, 1, -1), adjust(balanceId, 1, -2)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = results.find((r) => r.status === 409);
    expect(loser?.body.error.code).toBe('CHANGED_ELSEWHERE');
    expect(await Movement.countDocuments({ variantId, type: 'adjusted' })).toBe(1);
  });
});

describe('transferring', () => {
  const transfer = (balanceId: string, version: number, quantity: number, toLocationId = studio) =>
    user
      .post(`${W}/inventory/transfer`)
      .send({ balanceId, version, toLocationId, quantity, reason: 'Rebalance' });

  it('moves units without creating or losing any', async () => {
    const { variantId, balanceId } = await shelf(10);
    await transfer(balanceId, 1, 4).expect(200);
    expect(await levels(variantId)).toEqual([
      [6, 0],
      [4, 0],
    ]);
    const [out, into] = await Movement.find({ variantId, type: /transferred/ }).sort({ _id: 1 });
    expect([out?.onHandChange, into?.onHandChange]).toEqual([-4, 4]);
    expect(String(out?.transferId)).toBe(String(into?.transferId));
  });

  it('refuses the same location and more than is there', async () => {
    const { variantId, balanceId } = await shelf(3);
    await transfer(balanceId, 1, 1, main).expect(400);
    await transfer(balanceId, 1, 4).expect(409);
    expect(await levels(variantId)).toEqual([[3, 0]]);
  });

  it('undoes the first half when the second fails', async () => {
    const { variantId, balanceId } = await shelf(10);
    const save = Movement.prototype.save;
    const spy = vi.spyOn(Movement.prototype, 'save').mockImplementation(function (
      this: InstanceType<typeof Movement>,
      ...options
    ) {
      if (this.type === 'transferredIn') throw new Error('Simulated failure');
      return save.apply(this, options);
    });
    await transfer(balanceId, 1, 4).expect(500);
    spy.mockRestore();
    expect(await levels(variantId)).toEqual([[10, 0]]);
    expect(await Movement.countDocuments({ variantId })).toBe(1);
    await transfer(balanceId, 1, 4).expect(200);
  });
});

describe('locations', () => {
  it('can be closed only when empty, and then take no stock', async () => {
    const created = await user
      .post(`${W}/locations`)
      .send({ code: 'pop1', name: 'Pop-up shop' })
      .expect(200);
    await user.post(`${W}/locations`).send({ code: 'POP1', name: 'Other' }).expect(409);
    const { id } = created.body;
    const variantId = (await product()).variants[0]?.id as string;
    const change = (version: number, active: boolean) =>
      user.patch(`${W}/locations/${id}`).send({ version, name: 'Pop-up shop', active });

    const balance = (await receive(variantId, 2, id).expect(200)).body.id;
    const refused = await change(0, false).expect(409);
    expect(refused.body.error.code).toBe('LOCATION_IN_USE');
    await user
      .post(`${W}/inventory/adjust`)
      .send({ balanceId: balance, version: 1, change: -2, reason: 'Sold at the fair' })
      .expect(200);
    await change(0, false).expect(200);
    const closed = await receive(variantId, 1, id).expect(409);
    expect(closed.body.error.code).toBe('LOCATION_CLOSED');
    await change(0, true).expect(409);
    await change(1, true).expect(200);
  });
});

describe('inventory list', () => {
  it('matches the low stock figures on the overview', async () => {
    const low = await user.get(`${W}/inventory?store=${store}&state=low`).expect(200);
    const attention = await user.get(`${W}/dashboard/attention?store=${store}`).expect(200);
    const item = attention.body.items.find((i: { kind: string }) => i.kind === 'stock_low');
    expect(low.body.total).toBe(item.count);
  });

  it('pages, searches and filters by location', async () => {
    const get = async (query: string) =>
      (await user.get(`${W}/inventory?store=${store}&${query}`).expect(200)).body;
    const first = await get('limit=10');
    const second = await get('limit=10&page=2');
    expect(first.items).toHaveLength(10);
    expect(first.scale).toBe(second.scale);
    expect(first.items.map((i: { id: string }) => i.id)).not.toContain(second.items[0].id);
    const mugs = await get('q=stoneware');
    expect(mugs.items.map((i: { sku: string }) => i.sku)).toEqual(['MUG-SAND', 'MUG-SLATE']);
    const there = await get(`location=${studio}&limit=100`);
    expect(new Set(there.items.map((i: { location: { id: string } }) => i.location.id))).toEqual(
      new Set([studio]),
    );
  });

  it('changes a reorder point without touching stock', async () => {
    const { variantId, balanceId } = await shelf(5);
    await user
      .patch(`${W}/inventory/${balanceId}`)
      .send({ version: 1, reorderPoint: 5 })
      .expect(200);
    const row = await InventoryBalance.findById(balanceId).lean();
    expect(row).toMatchObject({ onHand: 5, reorderPoint: 5, version: 2 });
    expect(row?.lowSince).toBeInstanceOf(Date);
    expect(await Movement.countDocuments({ variantId })).toBe(1);
    expect(await AuditLog.countDocuments({ resourceId: balanceId })).toBe(2);
  });

  it('pages through the ledger once, newest first', async () => {
    const ids: string[] = [];
    let cursor = '';
    do {
      const page = await user
        .get(
          `${W}/inventory/movements?store=tarnwood-home&type=fulfilled&limit=90&cursor=${cursor}`,
        )
        .expect(200);
      ids.push(...page.body.items.map((i: { id: string }) => i.id));
      cursor = page.body.nextCursor ?? '';
    } while (cursor);
    const mug = await Variant.findOne({ sku: 'MUG-SAND' }).orFail();
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(
      await Movement.countDocuments({ storeId: mug.storeId, type: 'fulfilled' }),
    );
  });
});

describe('products', () => {
  it('keeps titles and SKUs unique, and says which field is wrong', async () => {
    const first = await product();
    const sku = first.variants[0]?.sku as string;
    const base = { store, category: 'Test' };
    const title = await user
      .post(`${W}/products`)
      .send({ ...base, title: first.title, variants: [{ sku: 'NEW-1', priceMinor: 1 }] })
      .expect(409);
    expect(title.body.error.fieldErrors[0].path).toBe('title');
    const taken = await user
      .post(`${W}/products`)
      .send({
        ...base,
        title: 'Fresh title',
        variants: [{ sku: sku.toLowerCase(), priceMinor: 1 }],
      })
      .expect(409);
    expect(taken.body.error.fieldErrors[0].path).toBe('variants.0.sku');
    // The refused product left nothing behind.
    expect(await Product.countDocuments({ title: 'Fresh title' })).toBe(0);
    await user.post(`${W}/products/${first.id}/variants`).send({ sku, priceMinor: 1 }).expect(409);
  });

  it('records what changed and refuses outdated edits', async () => {
    const item = await product();
    const variant = item.variants[0];
    const body = { version: 0, label: 'Large', priceMinor: 1250, status: 'active' };
    const saved = await user.patch(`${W}/variants/${variant?.id}`).send(body).expect(200);
    expect(saved.body.variants[0]).toMatchObject({ priceMinor: 1250, label: 'Large', version: 1 });
    expect(saved.body.history[0].summary).toBe(
      `${variant?.sku}: price $10.00 to $12.50, name changed`,
    );
    await user.patch(`${W}/variants/${variant?.id}`).send(body).expect(409);
  });

  it('archives and restores instead of deleting', async () => {
    const item = await product();
    const status = (version: number, value: string) =>
      user.post(`${W}/products/${item.id}/status`).send({ version, status: value });
    await status(0, 'archived').expect(200);
    const find = async (query: string) =>
      (await user.get(`${W}/products?store=${store}&q=${item.title}&${query}`)).body.items.map(
        (p: { id: string }) => p.id,
      );
    expect(await find('')).not.toContain(item.id);
    expect(await find('status=archived')).toContain(item.id);
    await status(1, 'active').expect(200);
    expect(await find('')).toContain(item.id);
  });

  it('cannot change imported products', async () => {
    const list = await user.get(`${W}/products?store=tarnwood-dhaka`).expect(200);
    const item = (await user.get(`${W}/products/${list.body.items[0].id}`)).body as ProductDetail;
    expect(item.editable).toBe(false);
    const details = { version: 0, title: 'Mine', category: 'Mine' };
    await user.patch(`${W}/products/${item.id}`).send(details).expect(409);
    const price = { version: 0, label: null, priceMinor: 1, status: 'active' };
    await user.patch(`${W}/variants/${item.variants[0]?.id}`).send(price).expect(409);
  });
});
