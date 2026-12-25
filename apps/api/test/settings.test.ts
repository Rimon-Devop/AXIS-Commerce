import mongoose from 'mongoose';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import type { InvitationCreated, Settings, Team } from '@axis/contracts';
import {
  AuditLog,
  Invitation,
  Membership,
  Order,
  SessionModel,
  User,
  WorkspaceModel,
} from '../src/db/models';
import { removeExpiredCopies } from '../src/services/demo';
import { makeApp, openDemo, ORIGIN, PASSWORD, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app } = makeApp();
const base = '/workspaces/tarnwood';
type User = Awaited<ReturnType<typeof signIn>>;
let owner: User;
beforeEach(async () => {
  owner = await signIn(app, 'owner@example.test');
});

const guest = (path: string, body: object, headers = {}) =>
  request(app)
    .post(`/api/v1/invites/${path}`)
    .set({ Origin: ORIGIN, ...headers })
    .send(body);
const settings = async () => (await owner.get(`${base}/settings`).expect(200)).body as Settings;
const team = async () => (await owner.get(`${base}/members`).expect(200)).body as Team;
const member = async (email: string) => {
  const found = (await team()).members.find((row) => row.email === email);
  if (!found) throw new Error(`${email} is missing`);
  return found;
};
const invite = async (email: string, role = 'support', by = owner, workspace = base) =>
  (await by.post(`${workspace}/invitations`).send({ email, role }).expect(200))
    .body as InvitationCreated;
const account = { name: 'Sam New', password: 'a long new password' };

describe('workspace and stores', () => {
  it('renames the workspace once and refuses an old version', async () => {
    const { version } = await settings();
    const change = { version, name: 'Tarnwood and Co' };
    const done = await owner.patch(`${base}/settings`).send(change).expect(200);
    expect(done.body).toMatchObject({ name: 'Tarnwood and Co', version: version + 1 });
    await owner.patch(`${base}/settings`).send(change).expect(409);
  });

  it('uses new rates for new orders only', async () => {
    const native = (await settings()).stores.find((store) => store.type === 'native');
    if (!native) throw new Error('No native store');
    const before = await Order.findOne({ storeId: native.id }).orFail().lean();
    const saved = await owner
      .patch(`${base}/stores/${native.id}`)
      .send({
        version: native.version,
        name: native.name,
        rates: { shippingMinor: 1234, taxBasisPoints: 1000, shopOpen: true },
      })
      .expect(200);
    expect(saved.body.stores.find((row: { id: string }) => row.id === native.id)).toMatchObject({
      shippingMinor: 1234,
      taxBasisPoints: 1000,
    });
    const after = await Order.findById(before._id).orFail().lean();
    expect(after).toEqual(before);
    const stock = await owner.get(`${base}/variants?store=${native.slug}`).expect(200);
    const line = stock.body.items.find((row: { available: number }) => row.available > 0);
    const quote = await owner
      .post(`${base}/orders/quote`)
      .send({ store: native.slug, items: [{ variantId: line.id, quantity: 1 }] })
      .expect(200);
    expect(JSON.stringify(quote.body)).toContain('1234');
  });

  it('closes the shop to visitors', async () => {
    const native = (await settings()).stores.find((store) => store.type === 'native');
    if (!native) throw new Error('No native store');
    const rates = { shippingMinor: 0, taxBasisPoints: 0 };
    const set = async (shopOpen: boolean) => {
      const { version } = (await settings()).stores.find((s) => s.id === native.id) ?? native;
      await owner
        .patch(`${base}/stores/${native.id}`)
        .send({ version, name: native.name, rates: { ...rates, shopOpen } })
        .expect(200);
    };
    await set(false);
    await request(app).get(`/api/v1/public/stores/${native.slug}/catalog`).expect(404);
    await set(true);
    await request(app).get(`/api/v1/public/stores/${native.slug}/catalog`).expect(200);
  });

  it('keeps the rates of an imported store locked', async () => {
    const imported = (await settings()).stores.find((store) => store.type === 'imported');
    if (!imported) throw new Error('No imported store');
    const { version, name, id } = imported;
    const rates = { shippingMinor: 1, taxBasisPoints: 1, shopOpen: true };
    const refused = await owner.patch(`${base}/stores/${id}`).send({ version, name, rates });
    expect(refused.status).toBe(409);
    expect(refused.body.error.code).toBe('SOURCE_OWNED');
    await owner.patch(`${base}/stores/${id}`).send({ version, name: 'Renamed' }).expect(200);
  });

  it.each([
    { shippingMinor: -1, taxBasisPoints: 0 },
    { shippingMinor: 0.5, taxBasisPoints: 0 },
    { shippingMinor: 0, taxBasisPoints: 5001 },
  ])('refuses the rates %o', async (rates) => {
    const [store] = (await settings()).stores;
    await owner
      .patch(`${base}/stores/${store?.id}`)
      .send({ version: store?.version, name: 'X', rates: { ...rates, shopOpen: true } })
      .expect(400);
  });

  it('remembers the first store of each person separately', async () => {
    const { stores } = await settings();
    const slug = stores.at(-1)?.slug;
    await owner.patch(`${base}/preferences`).send({ defaultStore: slug }).expect(204);
    expect((await owner.get(base)).body.defaultStore).toBe(slug);
    const support = await signIn(app, 'support@example.test');
    expect((await support.get(base)).body.defaultStore).toBeNull();
  });
});

describe('members', () => {
  it('applies a smaller role to the next request of an open session', async () => {
    const marketing = await signIn(app, 'marketing@example.test');
    await marketing.get(`${base}/tracking/diagnostics?source=x`).expect(400);
    const { id, version } = await member('marketing@example.test');
    const change = { version, role: 'support', state: 'active' };
    await owner.patch(`${base}/members/${id}`).send(change).expect(200);
    await marketing.get(`${base}/tracking/diagnostics?source=x`).expect(403);
    await marketing.patch(`${base}/settings`).send({ version: 0, name: 'Mine' }).expect(403);
    const suspended = { version: version + 1, role: 'support', state: 'suspended' };
    await owner.patch(`${base}/members/${id}`).send(suspended).expect(200);
    await marketing.get(base).expect(404);
    const back = { version: version + 2, role: 'marketing', state: 'active' };
    await owner.patch(`${base}/members/${id}`).send(back).expect(200);
    await marketing.get(base).expect(200);
  });

  it('never lets somebody change their own access', async () => {
    const { id, version } = await member('owner@example.test');
    const refused = await owner
      .patch(`${base}/members/${id}`)
      .send({ version, role: 'support', state: 'active' });
    expect(refused.body.error.code).toBe('OWN_ACCESS');
  });

  it('withdraws the open links of an owner who loses access', async () => {
    const other = await member('operations@example.test');
    const path = `${base}/members/${other.id}`;
    const promote = { version: other.version, role: 'owner', state: 'active' };
    await owner.patch(path).send(promote).expect(200);
    const second = await signIn(app, 'operations@example.test');
    const theirs = await invite('back-door@example.test', 'owner', second);
    const mine = await invite('kept@example.test');
    const demote = { version: other.version + 1, role: 'operations', state: 'active' };
    await owner.patch(path).send(demote).expect(200);
    await guest('lookup', { token: theirs.token }).expect(404);
    await guest('accept', { token: theirs.token, account }).expect(404);
    await guest('lookup', { token: mine.token }).expect(200);
    const entry = await AuditLog.findOne({ resourceId: other.id }).sort({ _id: -1 }).lean();
    expect(entry?.summary).toContain('open invitations withdrawn: 1');
  });

  it('always keeps an owner, even when two remove each other at once', async () => {
    const other = await member('operations@example.test');
    const promote = { version: other.version, role: 'owner', state: 'active' };
    await owner.patch(`${base}/members/${other.id}`).send(promote).expect(200);
    const second = await signIn(app, 'operations@example.test');
    const mine = await member('owner@example.test');
    const demote = { role: 'support', state: 'suspended' };
    const answers = await Promise.all([
      owner.patch(`${base}/members/${other.id}`).send({ ...demote, version: other.version + 1 }),
      second.patch(`${base}/members/${mine.id}`).send({ ...demote, version: mine.version }),
    ]);
    expect(answers.filter((answer) => answer.status === 200)).toHaveLength(1);
    const workspace = await WorkspaceModel.findOne({ slug: 'tarnwood' }).orFail().lean();
    const active = { workspaceId: workspace._id, role: 'owner', state: 'active' } as const;
    expect(await Membership.countDocuments(active)).toBe(1);
    await Membership.updateOne({ _id: mine.id }, { role: 'owner', state: 'active' });
    await Membership.updateOne({ _id: other.id }, { role: 'operations', state: 'active' });
  });
});

describe('invitations', () => {
  it('creates an account once, with the invited role only', async () => {
    const { token } = await invite('sam@example.test');
    const seen = await guest('lookup', { token }).expect(200);
    expect(seen.body).toMatchObject({ role: 'support', next: 'create', email: 'sam@example.test' });
    const joined = await guest('accept', { token, account }).expect(200);
    expect(joined.body.workspaces).toEqual([
      { slug: 'tarnwood', name: expect.any(String), role: 'support' },
    ]);
    const reused = await guest('accept', { token, account });
    expect(reused.status).toBe(404);
    await guest('lookup', { token }).expect(404);
    const row = await member('sam@example.test');
    expect(row).toMatchObject({ role: 'support', state: 'active', name: 'Sam New' });
    const history = await AuditLog.findOne({ resourceId: row.id, action: 'member.joined' }).lean();
    expect(history?.summary).toBe('Sam New joined as Support agent');
  });

  it('lets only one of two people use the same link', async () => {
    const { token } = await invite('race@example.test');
    const answers = await Promise.all([
      guest('accept', { token, account }),
      guest('accept', { token, account: { ...account, name: 'Second' } }),
    ]);
    expect(answers.filter((answer) => answer.status === 200)).toHaveLength(1);
    expect(await User.countDocuments({ emailNormalized: 'race@example.test' })).toBe(1);
  });

  it('refuses expired, withdrawn, changed and invented links with the same answer', async () => {
    const expired = await invite('late@example.test');
    await Invitation.updateOne({ _id: expired.id }, { expiresAt: new Date(Date.now() - 1) });
    const gone = await invite('gone@example.test');
    const withdraw = `${base}/invitations/${gone.id}/withdraw`;
    await owner.post(withdraw).send({ withdraw: true }).expect(200);
    await owner.post(withdraw).send({ withdraw: true }).expect(409);
    const good = await invite('good@example.test');
    const [id] = good.token.split('.');
    const messages = new Set<string>();
    for (const token of [
      expired.token,
      gone.token,
      `${id}.${expired.token.split('.')[1]}`,
      `${'0'.repeat(24)}.${good.token.split('.')[1]}`,
    ]) {
      const refused = await guest('accept', { token, account });
      expect(refused.status).toBe(404);
      messages.add(refused.body.error.message);
    }
    expect(messages.size).toBe(1);
  });

  it('needs a sign-in by the invited person when the account exists', async () => {
    const { token } = await invite('owner@northgate.example.test', 'inventory');
    expect((await guest('lookup', { token })).body.next).toBe('signIn');
    const stranger = await guest('accept', { token, account });
    expect(stranger.body.error.code).toBe('SIGN_IN_FIRST');
    const wrong = await signIn(app, 'support@example.test');
    expect((await wrong.post('/invites/accept').send({ token })).status).toBe(409);
    const right = await signIn(app, 'owner@northgate.example.test');
    expect((await right.post('/invites/lookup').send({ token })).body.next).toBe('join');
    const joined = await right.post('/invites/accept').send({ token }).expect(200);
    expect(joined.body.workspaces).toHaveLength(2);
    // Undo, so other tests see two separate workspaces.
    const row = await member('owner@northgate.example.test');
    await Membership.deleteOne({ _id: row.id });
  });

  it('refuses a cross-site or token-less use by somebody signed in', async () => {
    const { token } = await invite('csrf@example.test');
    await guest('accept', { token, account }, { Origin: 'https://evil.example' }).expect(403);
    await guest('accept', { token, account }, { Cookie: owner.cookie }).expect(403);
  });

  it('refuses members, repeats and real addresses in the demo', async () => {
    const send = (email: string) =>
      owner.post(`${base}/invitations`).send({ email, role: 'support' });
    expect((await send('support@example.test')).status).toBe(409);
    await send('twice@example.test').expect(200);
    expect((await send('TWICE@example.test ')).status).toBe(409);
    const real = await send('someone@gmail.com');
    expect(real.status).toBe(400);
    expect(real.body.error.fieldErrors[0].path).toBe('email');
  });

  it('never stores or logs the link', async () => {
    const { id, token } = await invite('secret@example.test');
    const secret = token.split('.')[1] ?? '';
    const stored = JSON.stringify(await Invitation.findById(id).lean());
    const logged = JSON.stringify(await AuditLog.find({ resourceId: id }).lean());
    expect(stored).not.toContain(secret);
    expect(logged).not.toContain(secret);
    expect(logged).not.toContain('secret@example.test');
    expect(JSON.stringify(await team())).not.toContain(secret);
  });

  it('keeps accounts of a demo copy inside that copy, and deletes them with it', async () => {
    const first = await openDemo(app);
    const second = await openDemo(app);
    const at = (user: User) => `/workspaces/${user.session.workspaces[0]?.slug}`;
    const one = await invite('kim@example.test', 'support', first, at(first));
    const two = await invite('kim@example.test', 'support', second, at(second));
    for (const { token } of [one, two]) {
      const seen = await guest('lookup', { token }).expect(200);
      expect(seen.body).toMatchObject({ next: 'create', temporary: true });
      const joined = await guest('accept', { token, account }).expect(200);
      expect(joined.body.user.email).toBe('kim@example.test');
      expect(joined.body.workspaces).toHaveLength(1);
    }
    const people = { emailNormalized: mongoose.trusted({ $regex: 'kim@example.test' }) };
    expect(await User.countDocuments(people)).toBe(2);
    await first.post('/auth/logout').send({}).expect(204);
    await removeExpiredCopies();
    expect(await User.countDocuments(people)).toBe(1);
  });
});

describe('audit log', () => {
  it('pages through every entry once and filters by group', async () => {
    const seen: string[] = [];
    let cursor = '';
    do {
      const page = await owner.get(`${base}/audit-log?limit=100${cursor}`).expect(200);
      seen.push(...page.body.items.map((item: { id: string }) => item.id));
      cursor = page.body.nextCursor ? `&cursor=${page.body.nextCursor}` : '';
    } while (cursor);
    const workspace = await WorkspaceModel.findOne({ slug: 'tarnwood' }).orFail().lean();
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen).toHaveLength(await AuditLog.countDocuments({ workspaceId: workspace._id }));
    const filtered = await owner.get(`${base}/audit-log?group=settings&limit=100`).expect(200);
    const kinds = new Set(filtered.body.items.map((item: { resource: string }) => item.resource));
    expect(kinds.size).toBeGreaterThan(0);
    expect(kinds).not.toContain('order');
  });
});

describe('account', () => {
  it('changes the password, ends every session and gives a new one', async () => {
    const elsewhere = await signIn(app, 'inventory@example.test');
    const here = await signIn(app, 'inventory@example.test');
    const next = 'another long password';
    const wrong = await here.post('/account/password').send({ current: 'nope', next });
    expect(wrong.body.error.code).toBe('WRONG_PASSWORD');
    await here.post('/account/password').send({ current: PASSWORD, next: 'short' }).expect(400);
    const done = await here.post('/account/password').send({ current: PASSWORD, next });
    expect(done.status).toBe(200);
    await elsewhere.get('/account').expect(401);
    await here.get('/account').expect(401);
    const cookie = (done.headers['set-cookie']?.[0] ?? '').split(';')[0] as string;
    await request(app).get('/api/v1/account').set('Cookie', cookie).expect(200);
    const login = (password: string) =>
      request(app)
        .post('/api/v1/auth/login')
        .set('Origin', ORIGIN)
        .send({ email: 'inventory@example.test', password });
    await login(PASSWORD).expect(401);
    await login(next).expect(200);
  });

  it('ends other sessions and keeps this one', async () => {
    const elsewhere = await signIn(app, 'support@example.test');
    const here = await signIn(app, 'support@example.test');
    const seen = await here.post('/account/sign-out-others').send({}).expect(200);
    expect(seen.body.sessions).toHaveLength(1);
    await elsewhere.get('/account').expect(401);
    await here.patch('/account').send({ name: 'New Name' }).expect(200);
    expect((await here.get('/auth/session')).body.user.displayName).toBe('New Name');
  });

  it('refuses an expired session', async () => {
    const user = await signIn(app, 'support@example.test');
    const sessions = await user.get('/account').expect(200);
    const { id } = sessions.body.sessions.find((row: { current: boolean }) => row.current);
    await SessionModel.updateOne({ _id: id }, { expiresAt: new Date(Date.now() - 1) });
    await user.get(base).expect(401);
  });

  it('keeps the shared demo account unchanged and its sessions private', async () => {
    const shared = makeApp({ DEMO_MAX_COPIES: '0' }).app;
    const demo = await openDemo(shared);
    await openDemo(shared);
    await demo.patch('/account').send({ name: 'Mine' }).expect(403);
    await demo.post('/account/sign-out-others').send({}).expect(403);
    const seen = await demo.get('/account').expect(200);
    expect(seen.body.sessions).toHaveLength(1);
    expect(seen.body.hasPassword).toBe(false);
  });
});
