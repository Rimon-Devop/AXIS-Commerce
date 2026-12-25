import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { SessionModel, User } from '../src/db/models';
import { DEMO_EMAIL } from '../src/services/auth';
import { makeApp, ORIGIN, PASSWORD, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app } = makeApp();
const login = (body: object, target = app) =>
  request(target).post('/api/v1/auth/login').set('Origin', ORIGIN).send(body);

describe('sign in', () => {
  it('starts a session and stores only a hash of the token', async () => {
    const user = await signIn(app, 'owner@example.test');
    expect(user.session.workspaces).toEqual([
      { slug: 'tarnwood', name: 'Tarnwood', role: 'owner' },
    ]);
    const token = user.cookie.split('=')[1] as string;
    expect(await SessionModel.countDocuments({ tokenHash: token })).toBe(0);
    await user.get('/auth/session').expect(200);
  });

  it('sets a protected cookie, stricter in production', async () => {
    const plain = await login({ email: 'owner@example.test', password: PASSWORD });
    expect(plain.headers['set-cookie']?.[0]).toMatch(/^axis_session=.+HttpOnly; SameSite=Lax/);
    const origin = 'https://axis.example.test';
    const live = makeApp({ NODE_ENV: 'production', APP_ORIGIN: origin }).app;
    const secure = await request(live)
      .post('/api/v1/auth/login')
      .set('Origin', origin)
      .send({ email: 'owner@example.test', password: PASSWORD });
    expect(secure.headers['set-cookie']?.[0]).toMatch(/^__Host-axis_session=.+Secure/);
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await login({ email: 'owner@example.test', password: 'nope' }).expect(401);
    const unknown = await login({ email: 'nobody@example.test', password: 'nope' }).expect(401);
    expect(wrong.body.error.message).toBe(unknown.body.error.message);
    expect(wrong.headers['set-cookie']).toBeUndefined();
  });

  it('refuses disabled accounts, including sessions already open', async () => {
    const user = await signIn(app, 'marketing@example.test');
    await User.updateOne(
      { emailNormalized: 'marketing@example.test' },
      { accountStatus: 'disabled' },
    );
    await user.get('/auth/session').expect(401);
    await login({ email: 'marketing@example.test', password: PASSWORD }).expect(401);
    await User.updateOne(
      { emailNormalized: 'marketing@example.test' },
      { accountStatus: 'active' },
    );
  });

  it('rejects query operators and unknown fields', async () => {
    await login({ email: { $ne: null }, password: { $ne: null } }).expect(400);
    await login({ email: 'owner@example.test', password: PASSWORD, role: 'owner' }).expect(400);
  });

  it('limits repeated attempts', async () => {
    const limited = makeApp({}, { signInLimit: 2 }).app;
    const body = { email: 'owner@example.test', password: 'nope' };
    await login(body, limited).expect(401);
    await login(body, limited).expect(401);
    const response = await login(body, limited).expect(429);
    expect(response.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('sessions', () => {
  it('stops working after sign out', async () => {
    const user = await signIn(app, 'owner@example.test');
    await user.post('/auth/logout').expect(204);
    await user.get('/auth/session').expect(401);
  });

  it('stops working once expired, before the database removes it', async () => {
    const user = await signIn(app, 'support@example.test');
    const owner = await User.findOne({ emailNormalized: 'support@example.test' }).orFail();
    await SessionModel.updateMany({ userId: owner._id }, { expiresAt: new Date(Date.now() - 1) });
    await user.get('/auth/session').expect(401);
  });

  it('replaces the previous session when signing in again', async () => {
    const first = await signIn(app, 'owner@example.test');
    await login({ email: 'owner@example.test', password: PASSWORD })
      .set('Cookie', first.cookie)
      .expect(200);
    await first.get('/auth/session').expect(401);
  });
});

describe('cross-site protection', () => {
  it('needs the matching token for writes', async () => {
    const user = await signIn(app, 'owner@example.test');
    const missing = await user.post('/auth/logout', { 'X-CSRF-Token': '' }).expect(403);
    expect(missing.body.error.code).toBe('CSRF_REJECTED');
    const other = await signIn(app, 'operations@example.test');
    await user.post('/auth/logout', { 'X-CSRF-Token': other.session.csrfToken }).expect(403);
    await user.get('/auth/session').expect(200);
  });

  it('needs our own origin and JSON', async () => {
    const user = await signIn(app, 'owner@example.test');
    await user.post('/auth/logout', { Origin: 'https://evil.example' }).expect(403);
    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@example.test', password: PASSWORD })
      .expect(403);
    await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .type('form')
      .send({ email: 'owner@example.test', password: PASSWORD })
      .expect(415);
  });
});

describe('demo', () => {
  const start = (target = app) =>
    request(target).post('/api/v1/demo/sessions').set('Origin', ORIGIN).type('json');

  it('opens a short viewer session without an email', async () => {
    const response = await start().expect(200);
    expect(response.body).toMatchObject({
      demo: true,
      user: { email: null },
      workspaces: [{ slug: 'tarnwood', role: 'viewer' }],
    });
    const minutes = (Date.parse(response.body.expiresAt) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(59);
    expect(minutes).toBeLessThanOrEqual(60);
  });

  it('cannot be used with a password and can be switched off', async () => {
    await login({ email: DEMO_EMAIL, password: PASSWORD }).expect(401);
    const cookie = (await start()).headers['set-cookie']?.[0] ?? '';
    const off = makeApp({ DEMO_MODE: 'false' }).app;
    await start(off).expect(404);
    await request(off).get('/api/v1/auth/session').set('Cookie', cookie).expect(401);
  });
});

describe('errors', () => {
  it('uses one shape and never leaks internals', async () => {
    const missing = await request(app).get('/api/v1/nope').expect(404);
    expect(Object.keys(missing.body.error).sort()).toEqual([
      'code',
      'fieldErrors',
      'message',
      'requestId',
    ]);
    const malformed = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', ORIGIN)
      .type('json')
      .send('{"email":')
      .expect(400);
    expect(malformed.body.error.code).toBe('INVALID_JSON');
    expect(JSON.stringify(malformed.body)).not.toContain('at ');
    await login({ email: 'a@example.test', password: 'x'.repeat(40_000) }).expect(413);
  });

  it('reports health and readiness', async () => {
    await request(app).get('/api/v1/health').expect(200);
    await request(app).get('/api/v1/ready').expect(200, { status: 'ready' });
  });
});
