import { beforeAll, describe, expect, it } from 'vitest';
import type { CustomerDetail, Customers } from '@axis/contracts';
import expected from '../../../tests/fixtures/expected-totals.json';
import { Note, Order } from '../src/db/models';
import { makeApp, openDemo, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app } = makeApp();
const readOnly = makeApp({ DEMO_MAX_COPIES: '0' }).app;
const W = '/workspaces/tarnwood';
type User = Awaited<ReturnType<typeof signIn>>;
const KEYS = ['tarnwood-home', 'tarnwood-dhaka'] as const;

let owner: User;
beforeAll(async () => {
  owner = await signIn(app, 'owner@example.test');
});
const list = async (query: string, user = owner) =>
  (await user.get(`${W}/customers?store=tarnwood-home&${query}`).expect(200)).body as Customers;
const open = async (id: string, user = owner) =>
  (await user.get(`${W}/customers/${id}`).expect(200)).body as CustomerDetail;

describe('customers', () => {
  it.each(KEYS)('counts sales of %s exactly as the independent calculation', async (store) => {
    const figures = expected.stores[store].customers;
    const page = async (extra: string) =>
      (await owner.get(`${W}/customers?store=${store}&${extra}`).expect(200)).body as Customers;
    const all = await page('limit=100&sort=value');
    expect(all.total).toBe(figures.total);
    expect(all.items.reduce((sum, row) => sum + row.netSalesMinor, 0)).toBe(figures.netSalesMinor);
    for (const [i, top] of figures.top.entries()) {
      expect(all.items[i]).toMatchObject(top);
    }
    for (const [segment, total] of Object.entries(figures.segments)) {
      expect((await page(`segment=${segment}`)).total).toBe(total);
    }
  });

  it('finds people by name, email and order number', async () => {
    const order = await Order.findOne({ orderNo: 'AX-1100' }).orFail();
    expect((await list('q=AX-1100')).items.map((row) => row.id)).toEqual([
      String(order.customerId),
    ]);
    expect((await list('q=customer-007%40')).items.map((row) => row.name)).toEqual([
      'Customer 007',
    ]);
    expect((await list('q=.*')).total).toBe(0);
    expect((await list('tag=trade')).items.every((row) => row.tags.includes('trade'))).toBe(true);
    expect((await list('')).tags).toEqual(['gift buyer', 'newsletter', 'trade']);
  });

  it('keeps contact details out of lists and away from viewers', async () => {
    const found = await list('q=Customer%20003');
    expect(JSON.stringify(found)).not.toContain('@');
    const id = found.items[0]?.id as string;
    expect((await open(id)).email).toBe('customer-003@tarnwood-home.example.test');
    const viewer = await openDemo(readOnly);
    expect((await open(id, viewer)).email).toBeNull();
  });

  it('shows every order and the same totals as the list', async () => {
    const top = (await list('sort=value&limit=1')).items[0];
    const detail = await open(top?.id as string);
    expect(detail.sales).toMatchObject({
      orderCount: top?.orderCount,
      netSalesMinor: top?.netSalesMinor,
      lastOrderAt: top?.lastOrderAt,
    });
    expect(detail.orderTotal).toBe(await Order.countDocuments({ customerId: detail.id }));
    expect(detail.orders).toHaveLength(detail.orderTotal);
    expect(detail.timeline.length).toBeGreaterThanOrEqual(detail.orderTotal);
  });

  it('changes tags once, with a version and a trace', async () => {
    const support = await signIn(app, 'support@example.test');
    const { id } = (await list('q=Customer%20020')).items[0] as { id: string };
    const save = (version: number, tags: string[]) =>
      support.patch(`${W}/customers/${id}/tags`).send({ version, tags });
    const saved = await save(0, [' Wholesale ', 'local', 'local']).expect(200);
    expect(saved.body.tags).toEqual(['local', 'wholesale']);
    expect(saved.body.timeline[0]).toMatchObject({
      summary: 'Tags: added local, wholesale',
      actor: 'Suri Vale',
    });
    expect((await save(0, ['late']).expect(409)).body.error.code).toBe('CHANGED_ELSEWHERE');
    await save(1, ['<b>x</b>']).expect(400);
    await save(
      1,
      Array.from({ length: 9 }, (_, i) => `t${i}`),
    ).expect(400);
  });

  it('keeps notes about a person apart from notes about an order', async () => {
    const { id } = (await list('q=Customer%20021')).items[0] as { id: string };
    const saved = await owner
      .post(`${W}/customers/${id}/notes`)
      .send({ body: '<script>Calls on Mondays</script>' })
      .expect(200);
    expect(saved.body.notes[0]).toMatchObject({
      body: '<script>Calls on Mondays</script>',
      author: 'Olive Marsh',
    });
    const orderId = saved.body.orders[0].id;
    const order = await owner.get(`${W}/orders/${orderId}`).expect(200);
    expect(JSON.stringify(order.body.notes)).not.toContain('Mondays');
    const shared = { body: 'x', authorId: id, authorName: 'x', at: new Date(), workspaceId: id };
    await expect(new Note(shared).validate()).rejects.toThrow(/one subject/);
    await expect(new Note({ ...shared, orderId, customerId: id }).validate()).rejects.toThrow();
  });
});
