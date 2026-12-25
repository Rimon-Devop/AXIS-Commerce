import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS, type Permission, type Role } from '@axis/contracts';
import {
  Customer,
  EventDelivery,
  ImportRun,
  Invitation,
  Integration,
  InventoryBalance,
  JobModel,
  Location,
  Membership,
  Notification,
  Order,
  Product,
  ReturnModel,
  StoreModel,
  TrackingEvent,
  TrackingSource,
  Variant,
} from '../src/db/models';
import { makeApp, openDemo, ORIGIN, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app, routes } = makeApp();
/** Without private copies, the demo is the shared read-only workspace. */
const readOnly = makeApp({ DEMO_MAX_COPIES: '0' }).app;

const PERIOD = 'from=2026-11-01&to=2026-11-30';
type Resource =
  | 'order'
  | 'product'
  | 'variant'
  | 'balance'
  | 'location'
  | 'customer'
  | 'source'
  | 'event'
  | 'delivery'
  | 'integration'
  | 'job'
  | 'notification'
  | 'import'
  | 'store'
  | 'member'
  | 'invitation'
  | 'return';
/** Every workspace route: which query it needs and what its `:id` or its source refers to. */
const ROUTES: Record<string, { store?: string; source?: string; id?: Resource }> = {
  'get ': {},
  'get /dashboard/summary': { store: PERIOD },
  'get /dashboard/series': { store: PERIOD },
  'get /dashboard/channels': { store: PERIOD },
  'get /dashboard/attention': { store: '' },
  'get /dashboard/low-stock': { store: '' },
  'get /orders': { store: '' },
  'get /orders/queues': { store: '' },
  'get /fulfillment': { store: '' },
  'get /orders/:id': { id: 'order' },
  'get /customer-options': { store: '' },
  'post /orders/quote': {},
  'post /orders': {},
  'patch /orders/:id': { id: 'order' },
  'post /orders/:id/confirm': { id: 'order' },
  'post /orders/:id/payment': { id: 'order' },
  'post /orders/:id/fulfill': { id: 'order' },
  'post /orders/:id/cancel': { id: 'order' },
  'post /orders/:id/notes': { id: 'order' },
  'post /orders/:id/returns': { id: 'order' },
  'get /returns': { store: '' },
  'get /returns/:id': { id: 'return' },
  'post /returns/:id/approve': { id: 'return' },
  'post /returns/:id/reject': { id: 'return' },
  'post /returns/:id/receive': { id: 'return' },
  'post /returns/:id/complete': { id: 'return' },
  'get /sales/summary': { store: PERIOD },
  'get /sales/trend': { store: PERIOD },
  'get /sales/channels': { store: PERIOD },
  'get /sales/products': { store: PERIOD },
  'get /reports/table': { store: `type=days&${PERIOD}` },
  'get /reports/exports': {},
  'post /reports/exports': {},
  'get /pixel-configs': { store: '' },
  'post /pixel-configs': {},
  'patch /pixel-configs/:id': { id: 'source' },
  'post /pixel-configs/:id/test': { id: 'source' },
  'get /tracking/diagnostics': { source: '' },
  'get /tracking/events': { source: '' },
  'get /tracking/events/:id': { id: 'event' },
  'post /tracking/deliveries/:id/retry': { id: 'delivery' },
  'get /tracking/funnel': { source: PERIOD },
  'get /customers': { store: '' },
  'get /customers/:id': { id: 'customer' },
  'patch /customers/:id/tags': { id: 'customer' },
  'post /customers/:id/notes': { id: 'customer' },
  'get /products': { store: '' },
  'get /products/:id': { id: 'product' },
  'get /variants': { store: '' },
  'post /products': {},
  'patch /products/:id': { id: 'product' },
  'post /products/:id/status': { id: 'product' },
  'post /products/:id/variants': { id: 'product' },
  'patch /variants/:id': { id: 'variant' },
  'get /inventory': { store: '' },
  'get /inventory/movements': { store: '' },
  'get /inventory/reconciliation': { store: '' },
  'post /inventory/receive': {},
  'post /inventory/adjust': {},
  'post /inventory/transfer': {},
  'patch /inventory/:id': { id: 'balance' },
  'get /locations': {},
  'post /locations': {},
  'patch /locations/:id': { id: 'location' },
  'get /integrations': {},
  'get /integrations/:id': { id: 'integration' },
  'patch /integrations/:id': { id: 'integration' },
  'post /integrations/:id/test': { id: 'integration' },
  'post /integrations/:id/sync': { id: 'integration' },
  'post /integrations/:id/scenarios': { id: 'integration' },
  'get /activity': {},
  'get /activity/:id': { id: 'job' },
  'post /activity/:id/retry': { id: 'job' },
  'post /activity/:id/close': { id: 'job' },
  'get /notifications': {},
  'post /notifications/:id/read': { id: 'notification' },
  'get /automations': {},
  'patch /automations': {},
  'get /imports': { store: '' },
  'post /imports': { store: 'name=orders.csv' },
  'get /imports/:id': { id: 'import' },
  'post /imports/:id/check': { id: 'import' },
  'post /imports/:id/commit': { id: 'import' },
  'get /settings': {},
  'patch /settings': {},
  'patch /stores/:id': { id: 'store' },
  'patch /preferences': {},
  'get /members': {},
  'patch /members/:id': { id: 'member' },
  'post /invitations': {},
  'post /invitations/:id/withdraw': { id: 'invitation' },
  'get /audit-log': {},
};
const PREFIX = '/workspaces/:workspaceSlug';
const workspaceRoutes = routes
  .filter((route) => route.path.startsWith(PREFIX))
  .map((route) => {
    const suffix = route.path.slice(PREFIX.length);
    return { ...route, suffix, needs: ROUTES[`${route.method} ${suffix}`] ?? {} };
  });

const ids: Record<'tarnwood' | 'northgate', Partial<Record<Resource, string>>> = {
  tarnwood: {},
  northgate: {},
};
beforeAll(async () => {
  for (const [workspace, slug] of [
    ['tarnwood', 'tarnwood-home'],
    ['northgate', 'northgate-supply'],
  ] as const) {
    const store = await StoreModel.findOne({ slug });
    if (!store) throw new Error('Seed is missing');
    const storeId = store._id;
    const own = { workspaceId: store.workspaceId };
    const [order, product, variant, balance, location, customer, source, event, delivery] =
      await Promise.all([
        Order.findOne({ storeId }),
        Product.findOne({ storeId }),
        Variant.findOne({ storeId }),
        InventoryBalance.findOne({ storeId }),
        Location.findOne(own),
        Customer.findOne({ storeId }),
        TrackingSource.findOne({ storeId }),
        TrackingEvent.findOne({ storeId }),
        EventDelivery.findOne({ storeId }),
      ]);
    ids[workspace] = Object.fromEntries(
      Object.entries({
        order,
        product,
        variant,
        balance,
        location,
        customer,
        source,
        event,
        delivery,
      }).map(([name, row]) => [name, String((row as { _id: unknown } | null)?._id)]),
    );
    // The seed connects one workspace only, so each gets its own rows here.
    const at = new Date();
    const about = { ...own, at, title: 'Test' };
    const target = { kind: 'job', id: '1' } as const;
    const file = { ...own, storeId, file: 'orders.csv', startedBy: 'Test', at };
    const added = {
      integration: await Integration.create({
        ...{ ...own, storeId, provider: 'woocommerce', mode: 'simulated', name: 'Test' },
        ...{ ref: slug.padEnd(24, '0'), orderPrefix: 'T' },
      }),
      job: await JobModel.create({
        ...{ ...about, type: 'summary', key: 'summary:2026-01-01', correlationId: 'test' },
        ...{ state: 'failed', limit: 4 },
      }),
      notification: await Notification.create({
        ...{ ...about, key: 'test', severity: 'info', body: 'Test' },
        ...{ audience: 'workspace:read', target },
      }),
      import: await ImportRun.create({ ...file, headers: ['a', 'b'], rowCount: 1 }),
      store,
      return: await ReturnModel.findOne({ storeId }),
      member: await Membership.findOne({ ...own, role: 'owner' }),
      invitation: await Invitation.create({
        ...{ ...own, email: 'new@example.test', role: 'support', invitedBy: 'Test' },
        expiresAt: new Date(Date.now() + 60_000),
      }),
    };
    for (const [name, row] of Object.entries(added)) {
      ids[workspace][name as Resource] = String(row?._id);
    }
  }
});

type User = Awaited<ReturnType<typeof signIn>>;
type RouteCase = (typeof workspaceRoutes)[number];
function call(
  user: User,
  route: RouteCase,
  workspace: string,
  { store = 'tarnwood-home', from = 'tarnwood' as keyof typeof ids, body = {} as object } = {},
) {
  const id = route.needs.id ? ids[from][route.needs.id] : '';
  const path = route.suffix.replace(':id', String(id));
  const { source } = route.needs;
  const query =
    source !== undefined
      ? `?source=${ids[from].source}&${source}`.replace(/&$/, '')
      : route.needs.store === undefined
        ? ''
        : `?store=${store}&${route.needs.store}`.replace(/&$/, '');
  const url = `/workspaces/${workspace}${path}${query}`;
  return route.method === 'get' ? user.get(url) : user[route.method](url).send(body);
}
const email = (role: Role) => `${role}@example.test`;
const ROLES_WITH_LOGIN = ['owner', 'operations', 'inventory', 'marketing', 'support'] as const;

it('covers every workspace route, so a new one must be added here', () => {
  expect(workspaceRoutes.map((r) => `${r.method} ${r.suffix}`).sort()).toEqual(
    Object.keys(ROUTES).sort(),
  );
});

describe.each(workspaceRoutes)('$method $path', (route) => {
  it('needs a session', async () => {
    const path = `/api/v1/workspaces/tarnwood${route.suffix}`;
    await request(app)[route.method](path).set('Origin', ORIGIN).type('json').send().expect(401);
  });

  it('hides other workspaces in both directions', async () => {
    const tarnwood = await signIn(app, 'owner@example.test');
    const northgate = await signIn(app, 'owner@northgate.example.test');
    const across = await call(tarnwood, route, 'northgate', {
      store: 'northgate-supply',
      from: 'northgate',
    }).expect(404);
    await call(northgate, route, 'tarnwood').expect(404);
    const unknown = await call(tarnwood, route, 'does-not-exist').expect(404);
    expect(across.body.error.message).toBe(unknown.body.error.message);
  });

  it.runIf(route.needs.store !== undefined)(
    'refuses a store that belongs to another workspace',
    async () => {
      const tarnwood = await signIn(app, 'owner@example.test');
      await call(tarnwood, route, 'tarnwood', { store: 'northgate-supply' }).expect(404);
    },
  );

  it.runIf((route.needs.id || route.needs.source !== undefined) && route.method === 'get')(
    'refuses a record that belongs to another workspace',
    async () => {
      const tarnwood = await signIn(app, 'owner@example.test');
      await call(tarnwood, route, 'tarnwood', { from: 'northgate' }).expect(404);
    },
  );

  it.each(ROLES_WITH_LOGIN)('applies the permission table to %s', async (role) => {
    const user = await signIn(app, email(role));
    const allowed = ROLE_PERMISSIONS[role].includes(route.access as Permission);
    // Writes are sent empty: 400 shows that the role passed and nothing changed.
    const passed = route.method === 'get' ? 200 : 400;
    await call(user, route, 'tarnwood').expect(allowed ? passed : 403);
  });

  it.runIf(route.method !== 'get')('refuses the read-only demo', async () => {
    const demo = await openDemo(readOnly);
    expect(demo.session.demo).toBe('shared');
    await call(demo, route, 'tarnwood').expect(403);
  });
});

it('refuses writes to records of another workspace, with valid input', async () => {
  const user = await signIn(app, 'owner@example.test');
  const other = ids.northgate;
  const items = [{ variantId: other.variant, quantity: 1 }];
  const order = `/workspaces/tarnwood/orders/${other.order}`;
  const product = `/workspaces/tarnwood/products/${other.product}`;
  const stock = '/workspaces/tarnwood/inventory';
  const details = { version: 0, title: 'Taken', category: 'Taken' };
  const price = { version: 0, label: null, priceMinor: 1, status: 'active' };
  const move = { balanceId: other.balance, version: 0, reason: 'Test' };
  const customers = await user.get('/workspaces/tarnwood/customer-options?store=tarnwood-home');
  const customerId = customers.body.items[0].id;

  await user.post(`${order}/confirm`).send({ version: 0 }).expect(404);
  await user.post(`${order}/payment`).send({ version: 0 }).expect(404);
  await user.post(`${order}/cancel`).send({ version: 0, reason: 'Test' }).expect(404);
  await user.post(`${order}/notes`).send({ body: 'Test' }).expect(404);
  await user.post(`${order}/fulfill`).send({ version: 0, items }).expect(404);
  await user.patch(order).send({ version: 0, items, customerId }).expect(404);
  await user.post(`${order}/returns`).send({ version: 0, items, reason: 'other' }).expect(404);
  const entry = `/workspaces/tarnwood/returns/${other.return}`;
  await user.post(`${entry}/approve`).send({ version: 0 }).expect(404);
  await user.post(`${entry}/reject`).send({ version: 0, reason: 'Test' }).expect(404);
  await user
    .post(`${entry}/receive`)
    .send({ version: 0, items: [{ variantId: other.variant, restocked: 1 }] })
    .expect(404);
  await user.post(`${entry}/complete`).send({ version: 0, refundMinor: 0 }).expect(404);
  const customer = `/workspaces/tarnwood/customers/${other.customer}`;
  await user
    .patch(`${customer}/tags`)
    .send({ version: 0, tags: ['taken'] })
    .expect(404);
  await user.post(`${customer}/notes`).send({ body: 'Test' }).expect(404);
  await user.patch(product).send(details).expect(404);
  await user.post(`${product}/status`).send({ version: 0, status: 'archived' }).expect(404);
  await user.post(`${product}/variants`).send({ sku: 'X-1', priceMinor: 100 }).expect(404);
  await user.patch(`/workspaces/tarnwood/variants/${other.variant}`).send(price).expect(404);
  await user.patch(`${stock}/${other.balance}`).send({ version: 0, reorderPoint: 1 }).expect(404);
  await user
    .post(`${stock}/adjust`)
    .send({ ...move, change: 1 })
    .expect(404);
  await user
    .post(`${stock}/transfer`)
    .send({ ...move, quantity: 1, toLocationId: ids.tarnwood.location })
    .expect(404);
  await user
    .patch(`/workspaces/tarnwood/locations/${other.location}`)
    .send({ version: 0, name: 'Taken', active: true })
    .expect(404);
  const source = `/workspaces/tarnwood/pixel-configs/${other.source}`;
  const rules = { events: ['PageView'], consent: 'both', behaviour: 'accept' };
  await user
    .patch(source)
    .send({ version: 0, name: 'Taken', state: 'paused', ...rules })
    .expect(404);
  await user
    .post(`${source}/test`)
    .send({ event: 'PageView', consent: true, arrivals: 'browser' })
    .expect(404);
  await user
    .post(`/workspaces/tarnwood/tracking/deliveries/${other.delivery}/retry`)
    .send({ attempts: 4 })
    .expect(404);
  await user
    .post('/workspaces/tarnwood/pixel-configs')
    .send({ store: 'northgate-supply', provider: 'firstParty', name: 'Taken', ...rules })
    .expect(404);
  const integration = `/workspaces/tarnwood/integrations/${other.integration}`;
  const connection = { version: 0, state: 'paused', answer: 'accept', everyMinutes: 0 };
  await user.patch(integration).send(connection).expect(404);
  await user.post(`${integration}/sync`).send({ version: 0 }).expect(404);
  await user.post(`${integration}/test`).send({ version: 0 }).expect(404);
  await user.post(`${integration}/scenarios`).send({ scenario: 'newOrder' }).expect(404);
  const job = `/workspaces/tarnwood/activity/${other.job}`;
  await user.post(`${job}/retry`).send({ tries: 0 }).expect(404);
  await user.post(`${job}/close`).send({ tries: 0 }).expect(404);
  const notification = `/workspaces/tarnwood/notifications/${other.notification}`;
  await user.post(`${notification}/read`).send({ read: true }).expect(404);
  const file = `/workspaces/tarnwood/imports/${other.import}`;
  const mapping = { order: 0, email: 1, sku: 2, quantity: 3 };
  await user.post(`${file}/check`).send({ version: 0, mapping }).expect(404);
  await user.post(`${file}/commit`).send({ version: 0 }).expect(404);
  const base = '/workspaces/tarnwood';
  await user.patch(`${base}/stores/${other.store}`).send({ version: 0, name: 'Taken' }).expect(404);
  await user
    .patch(`${base}/members/${other.member}`)
    .send({ version: 0, role: 'support', state: 'active' })
    .expect(404);
  await user
    .post(`${base}/invitations/${other.invitation}/withdraw`)
    .send({ withdraw: true })
    .expect(404);
  await user.patch(`${base}/preferences`).send({ defaultStore: 'northgate-supply' }).expect(404);
  // Foreign records nested in the input of our own records.
  const mine = {
    store: 'tarnwood-home',
    items: [{ variantId: ids.tarnwood.variant, quantity: 1 }],
  };
  await user
    .post('/workspaces/tarnwood/orders/quote')
    .send({ ...mine, items })
    .expect(404);
  await user
    .post('/workspaces/tarnwood/orders')
    .send({ ...mine, customerId: other.customer, confirm: false })
    .expect(404);
  await user
    .post(`${stock}/receive`)
    .send({
      store: 'tarnwood-home',
      variantId: ids.tarnwood.variant,
      locationId: other.location,
      quantity: 1,
      reason: 'Test',
    })
    .expect(404);
});

it('loses access as soon as a membership is suspended', async () => {
  const user = await signIn(app, 'operations@example.test');
  await user.get('/workspaces/tarnwood').expect(200);
  const membership = await Membership.findOne({ role: 'operations' });
  await Membership.updateOne({ _id: membership?._id }, { state: 'suspended' });
  await user.get('/workspaces/tarnwood').expect(404);
  await Membership.updateOne({ _id: membership?._id }, { state: 'active' });
});
