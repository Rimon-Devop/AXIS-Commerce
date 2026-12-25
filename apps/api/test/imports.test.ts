import type { Types } from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_IMPORT_ROWS } from '@axis/commerce-domain';
import type { Import, Imports, Job } from '@axis/contracts';
import {
  Customer,
  ImportRun,
  InventoryBalance,
  JobModel,
  Movement,
  Order,
  StoreModel,
  Variant,
  WorkspaceModel,
} from '../src/db/models';
import { claim, recoverLost } from '../src/worker/engine';
import { HANDLERS } from '../src/worker/worker';
import { makeApp, openDemo, signIn, useSeededDatabase, work } from './harness';

useSeededDatabase();
const { app } = makeApp({ DEMO_MAX_COPIES: '200' });
const W = '/workspaces/tarnwood';
type User = Awaited<ReturnType<typeof signIn>>;

let owner: User;
let storeId: Types.ObjectId;
beforeEach(async () => {
  owner = await openDemo(app);
  const workspace = await WorkspaceModel.findOne({ demo: true })
    .sort({ createdAt: -1 })
    .orFail()
    .lean();
  const at = { workspaceId: workspace._id, slug: 'tarnwood-home' };
  storeId = (await StoreModel.findOne(at).orFail().lean())._id;
});

const HEADER = 'Order,Email,SKU,Quantity,Date,Unit price,Paid,Name';
const file = (...lines: string[]) => [HEADER, ...lines].join('\n');
const GOOD = file(
  'A-1,ada@example.test,MUG-SAND,2,2026-11-28,,yes,Ada Invented',
  'A-1,ada@example.test,MUG-SLATE,1,,,,',
  'A-2,ben@example.test,MUG-SAND,1,2026-11-29,,no,Ben Invented',
);
const send = (body: string | Buffer, user = owner, name = 'orders.csv', store = 'tarnwood-home') =>
  user
    .post(`${W}/imports?store=${store}&name=${encodeURIComponent(name)}`)
    .set('Content-Type', 'text/csv')
    .send(body as string);
const upload = async (body: string | Buffer) => (await send(body).expect(200)).body as Import;
const read = async (id: string) =>
  (await owner.get(`${W}/imports/${id}`).expect(200)).body as Import;
const check = async (found: Import, mapping: object = found.mapping) =>
  (
    await owner
      .post(`${W}/imports/${found.id}/check`)
      .send({ version: found.version, mapping })
      .expect(200)
  ).body as Import;
const commit = (found: Import) =>
  owner.post(`${W}/imports/${found.id}/commit`).send({ version: found.version });
const count = () => Order.countDocuments({ storeId });
const checked = async (...lines: string[]) => check(await upload(file(...lines)));
const problems = async (...lines: string[]) =>
  (await checked(...lines)).problems.map((problem) => problem.message);

describe('a file of orders', () => {
  it('is shown, checked, confirmed and only then imported', async () => {
    const before = await count();
    const found = await upload(GOOD);
    expect(found).toMatchObject({
      state: 'uploaded',
      rows: 3,
      file: 'orders.csv',
      check: null,
      mapping: { order: 0, email: 1, sku: 2, quantity: 3, date: 4, price: 5, paid: 6, name: 7 },
    });
    expect(found.sample[0]).toContain('MUG-SAND');
    await commit(found).expect(409);

    const dry = await check(found);
    expect(dry).toMatchObject({
      state: 'checked',
      problems: [],
      check: { ready: 2, known: 0, refused: 0, currency: 'USD' },
    });
    expect(await count()).toBe(before);
    expect(await JobModel.countDocuments({ type: 'import', subjectId: found.id })).toBe(0);

    expect((await commit(dry).expect(200)).body.state).toBe('running');
    await work();
    const done = await read(found.id);
    expect(done).toMatchObject({ state: 'done', created: 2, skipped: 0, failed: 0, sample: [] });
    const orders = await Order.find({ storeId, externalId: /^A-/ }).sort({ externalId: 1 }).lean();
    expect(orders).toHaveLength(2);
    expect(orders[0]).toMatchObject({ status: 'confirmed', paymentStatus: 'simulatedPaid' });
    expect(orders[1]).toMatchObject({ status: 'confirmed', paymentStatus: 'unpaid' });
    expect(orders[0]?.items.map((item) => item.quantity)).toEqual([2, 1]);
    expect(orders[0]?.orderedAt.toISOString().slice(0, 10)).toBe('2026-11-28');
    expect((orders[0]?.totalMinor ?? 0) + (orders[1]?.totalMinor ?? 0)).toBe(dry.check?.totalMinor);
    // The new customers belong to this store and hold no more than the file said.
    expect(
      await Customer.findOne({ storeId, emailNormalized: 'ada@example.test' }).lean(),
    ).toMatchObject({ displayName: 'Ada Invented' });
    // The uploaded rows are gone.
    const kept = JSON.stringify(await ImportRun.findById(found.id).lean());
    expect(kept).not.toContain('example.test');
    const job = (await owner.get(`${W}/activity/${done.jobId}`).expect(200)).body as Job;
    expect(job).toMatchObject({
      state: 'succeeded',
      result: '2 new, 0 already there',
      link: { kind: 'import', id: found.id },
    });
  });

  it('can be sent again without a second order', async () => {
    await commit(await check(await upload(GOOD))).expect(200);
    await work();
    const before = await count();
    const again = await check(await upload(GOOD));
    expect(again.check).toMatchObject({ ready: 0, known: 2 });
    await commit(again).expect(409);
    const more = await checked(
      'A-1,ada@example.test,MUG-SAND,2,,,,',
      'A-3,cy@example.test,MUG-SAND,1,,,,',
    );
    expect(more.check).toMatchObject({ ready: 1, known: 1 });
    await commit(more).expect(200);
    await work();
    expect(await count()).toBe(before + 1);
    expect(await read(more.id)).toMatchObject({ created: 1, skipped: 1 });
  });

  it('creates each order once when two files with it are confirmed together', async () => {
    const files = [await check(await upload(GOOD)), await check(await upload(GOOD))];
    for (const found of files) await commit(found).expect(200);
    await work();
    const done = await Promise.all(files.map((found) => read(found.id)));
    expect(done.map((found) => found.created).sort()).toEqual([0, 2]);
    expect(done.map((found) => found.skipped).sort()).toEqual([0, 2]);
  });

  it('goes on after a crash where it stopped', async () => {
    const lines = Array.from({ length: 6 }, (_, i) => `C-${i},c${i}@example.test,MUG-SAND,1,,,,`);
    const before = await count();
    const dry = await checked(...lines);
    expect(dry.check?.ready).toBe(6);
    await commit(dry).expect(200);
    const context = await claim('crashing');
    if (!context) throw new Error('Nothing to do');
    let saved = 0;
    const keep: typeof context.keep = async (tx) => {
      saved += 1;
      if (saved === 4) throw new Error('process killed');
      return context.keep(tx);
    };
    await expect(HANDLERS.import.run({ ...context, keep })).rejects.toThrow('process killed');
    expect(await count()).toBe(before + 3);
    await JobModel.updateOne({ _id: context.job._id }, { leaseUntil: new Date(0) });
    await recoverLost(HANDLERS);
    await work({ retries: true });
    expect(await count()).toBe(before + 6);
    expect(await read(dry.id)).toMatchObject({ state: 'done', created: 6, skipped: 0 });
  });

  it('never sells more than there is', async () => {
    const variant = await Variant.findOne({ storeId, sku: 'MUG-SAND' }).orFail().lean();
    const free = (await InventoryBalance.find({ variantId: variant._id })).map(
      (balance) => balance.onHand - balance.reserved,
    );
    const most = Math.max(...free);
    const dry = await checked(
      `S-1,s1@example.test,MUG-SAND,${most},,,,`,
      `S-2,s2@example.test,MUG-SAND,${most},,,,`,
    );
    expect(dry.check).toMatchObject({ ready: 1, refused: 1 });
    expect(dry.problems).toEqual([
      { line: 3, order: 'S-2', message: 'There is not enough stock in one location.' },
    ]);
    // Somebody else buys the stock between the confirmation and the worker.
    await commit(dry).expect(200);
    for (const balance of await InventoryBalance.find({ variantId: variant._id })) {
      await InventoryBalance.updateOne({ _id: balance._id }, { onHand: balance.reserved });
    }
    const moves = await Movement.countDocuments();
    await work();
    const done = await read(dry.id);
    expect(done).toMatchObject({ state: 'done', created: 0, failed: 1, problemCount: 2 });
    expect(await Movement.countDocuments()).toBe(moves);
  });

  it('is checked again when prices change before the confirmation', async () => {
    const dry = await check(await upload(GOOD));
    await Variant.updateOne({ storeId, sku: 'MUG-SAND' }, { priceMinor: 1 });
    const refused = await commit(dry).expect(409);
    expect(refused.body.error.message).toMatch(/Check the file again/);
    expect((await read(dry.id)).state).toBe('checked');
  });
});

describe('rows with a problem', () => {
  it.each<[string, string, RegExp]>([
    ['no number', ',a@example.test,MUG-SAND,1,,,,', /number is missing/],
    ['a formula', '=1+1,a@example.test,MUG-SAND,1,,,,', /like a formula/],
    ['a broken address', 'P,nobody,MUG-SAND,1,,,,', /not valid/],
    ['an address that could be real', 'P,someone@gmail.com,MUG-SAND,1,,,,', /invented addresses/],
    ['an unknown SKU', 'P,a@example.test,NOPE,1,,,,', /no product with this SKU/],
    ['no quantity', 'P,a@example.test,MUG-SAND,0,,,,', /whole number above 0/],
    ['half a unit', 'P,a@example.test,MUG-SAND,1.5,,,,', /whole number above 0/],
    ['another price', 'P,a@example.test,MUG-SAND,1,,0.01,,', /differs from the catalogue/],
    ['a price like a formula', 'P,a@example.test,MUG-SAND,1,,=0,,', /differs from the catalogue/],
    ['tomorrow', 'P,a@example.test,MUG-SAND,1,2026-12-02,,,', /in the future/],
    ['long ago', 'P,a@example.test,MUG-SAND,1,2026-01-02,,,', /days ago/],
    ['another way to write dates', 'P,a@example.test,MUG-SAND,1,11/28/2026,,,', /2026-11-30/],
    ['a day that does not exist', 'P,a@example.test,MUG-SAND,1,2026-11-31,,,', /2026-11-30/],
    ['perhaps paid', 'P,a@example.test,MUG-SAND,1,,,maybe,', /yes or no/],
    ['a name like a formula', 'P,a@example.test,MUG-SAND,1,,,,@SUM(A1)', /name is not valid/],
    ['a missing cell', 'P,a@example.test,MUG-SAND', /3 cells instead of 8/],
  ])('are refused: %s', async (_, line, message) => {
    const found = await problems(line);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatch(message);
  });

  it('refuse the whole order, but not the others', async () => {
    const dry = await checked(
      'X-1,a@example.test,MUG-SAND,1,,,,',
      'X-1,a@example.test,NOPE,1,,,,',
      'X-2,b@example.test,MUG-SAND,1,,,,',
      'X-3,c@example.test,MUG-SAND,1,,,,',
      'X-3,other@example.test,MUG-SLATE,1,,,,',
      'X-4,d@example.test,MUG-SAND,1,,,,',
      'X-4,d@example.test,MUG-SAND,1,,,,',
    );
    expect(dry.check).toMatchObject({ ready: 1, refused: 3 });
    expect(dry.problems.map((problem) => [problem.line, problem.order])).toEqual([
      [3, 'X-1'],
      [6, 'X-3'],
      [8, 'X-4'],
    ]);
  });
});

describe('files that are refused', () => {
  it.each<[string, string | Buffer, number]>([
    ['empty', ' ', 400],
    ['only a header', HEADER, 400],
    ['one column', 'a\n1', 400],
    ['not UTF-8', Buffer.from([0x61, 0x2c, 0x62, 0x0a, 0xff, 0xfe, 0x2c, 0x31]), 400],
    ['a spreadsheet', Buffer.from('PK\u0003\u0004,a\n1,2'), 400],
    ['an open quote', 'a,b\n"1,2', 400],
    ['too many rows', `a,b\n${'1,2\n'.repeat(MAX_IMPORT_ROWS + 1)}`, 400],
    ['too many columns', `${'a,'.repeat(50)}a\n1`, 400],
    ['a very long cell', `a,b\n${'x'.repeat(600)},1`, 400],
    ['too large', `a,b\n${'x'.repeat(300_000)}`, 413],
  ])('%s', async (_, body, status) => {
    const before = await ImportRun.countDocuments();
    const answer = await send(body);
    expect(answer.status).toBe(status);
    expect(answer.body.error.message).not.toMatch(/undefined|Error/);
    expect(await ImportRun.countDocuments()).toBe(before);
  });

  it('another type, a missing token, and a file on any other address', async () => {
    const url = `${W}/imports?store=tarnwood-home&name=a.csv`;
    await owner.post(url).set('Content-Type', 'text/plain').send(GOOD).expect(415);
    await owner.post(url).set('Content-Type', 'application/zip').send(GOOD).expect(415);
    await owner
      .post(url)
      .set({ 'Content-Type': 'text/csv', 'X-CSRF-Token': 'x' })
      .send(GOOD)
      .expect(403);
    await owner
      .post(url)
      .set({ 'Content-Type': 'text/csv', Origin: 'https://evil.example' })
      .send(GOOD)
      .expect(403);
    await owner.post(`${W}/orders`).set('Content-Type', 'text/csv').send(GOOD).expect(415);
  });

  it('for a store that gets its orders from elsewhere', async () => {
    await send(GOOD, owner, 'a.csv', 'tarnwood-dhaka').expect(409);
  });
});

describe('an upload', () => {
  it('keeps its name as text only', async () => {
    const found = (await send(GOOD, owner, '../../etc/pass\u202Ewd.csv').expect(200))
      .body as Import;
    expect(found.file).toBe('.._.._etc_pass_wd.csv');
  });

  it('remembers the columns of the last file with the same titles', async () => {
    const body = ['Ref,Mail,Article,Pieces', 'R-1,r@example.test,MUG-SAND,1'].join('\n');
    const first = await upload(body);
    expect(first.mapping).toEqual({});
    const mapping = { order: 0, email: 1, sku: 2, quantity: 3 };
    const url = `${W}/imports/${first.id}/check`;
    await owner
      .post(url)
      .send({ version: 0, mapping: { ...mapping, sku: 1 } })
      .expect(400);
    await owner
      .post(url)
      .send({ version: 0, mapping: { order: 0 } })
      .expect(400);
    await owner
      .post(url)
      .send({ version: 0, mapping: { ...mapping, date: 9 } })
      .expect(400);
    expect((await check(first, mapping)).check?.ready).toBe(1);
    await owner.post(url).send({ version: 0, mapping }).expect(409);
    expect((await upload(body)).mapping).toEqual(mapping);
  });

  it('disappears after a day when nobody confirms it, and stays when confirmed', async () => {
    const found = await check(await upload(GOOD));
    const expiry = async () => (await ImportRun.findById(found.id).orFail()).expiresAt;
    const hours = ((await expiry())?.getTime() ?? 0) - Date.now();
    expect(Math.round(hours / 3_600_000)).toBe(24);
    await commit(found).expect(200);
    expect(await expiry()).toBeNull();
    const indexes = await ImportRun.collection.indexes();
    expect(indexes.some((index) => index.expireAfterSeconds === 0)).toBe(true);
  });

  it('is only for roles that may import, and only in its workspace', async () => {
    const found = await upload(GOOD);
    const other = await openDemo(app);
    await other.get(`${W}/imports/${found.id}`).expect(404);
    const list = await other.get(`${W}/imports?store=tarnwood-home`).expect(200);
    expect((list.body as Imports).items.map((item) => item.id)).not.toContain(found.id);
    for (const role of ['inventory', 'marketing', 'support']) {
      const user = await signIn(app, `${role}@example.test`);
      await send(GOOD, user).expect(403);
      await user.get(`${W}/imports?store=tarnwood-home`).expect(403);
    }
  });
});

it('allows a limited number of files per address', async () => {
  const limited = makeApp({ DEMO_MAX_COPIES: '200' }, { importLimit: 2 }).app;
  const user = await signIn(limited, 'owner@example.test');
  const statuses = [];
  for (let i = 0; i < 3; i += 1) statuses.push((await send(GOOD, user)).status);
  expect(statuses).toEqual([200, 200, 429]);
});
