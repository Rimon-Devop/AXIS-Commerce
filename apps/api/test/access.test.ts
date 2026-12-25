import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ROLE_PERMISSIONS, type Permission, type Role } from '@axis/contracts';
import { Membership } from '../src/db/models';
import { makeApp, signIn, useSeededDatabase } from './harness';

useSeededDatabase();
const { app, routes } = makeApp();

const QUERIES: Record<string, string> = {
  '': '',
  '/dashboard/summary': 'from=2026-11-01&to=2026-11-30&store=',
  '/dashboard/series': 'from=2026-11-01&to=2026-11-30&store=',
  '/dashboard/channels': 'from=2026-11-01&to=2026-11-30&store=',
  '/dashboard/attention': 'store=',
  '/dashboard/low-stock': 'store=',
  '/orders': 'store=',
};
const PREFIX = '/workspaces/:workspaceSlug';
const workspaceRoutes = routes
  .filter((route) => route.path.startsWith(PREFIX))
  .map((route) => ({ ...route, suffix: route.path.slice(PREFIX.length) }));
const url = (workspace: string, suffix: string, store: string) => {
  const query = QUERIES[suffix];
  return `/workspaces/${workspace}${suffix}${query ? `?${query}${store}` : ''}`;
};
const email = (role: Role) => `${role}@example.test`;
const ROLES_WITH_LOGIN = ['owner', 'operations', 'inventory', 'marketing', 'support'] as const;

it('covers every workspace route, so a new one must be added here', () => {
  expect(workspaceRoutes.map((route) => route.suffix).sort()).toEqual(Object.keys(QUERIES).sort());
});

describe.each(workspaceRoutes)('$method $path', ({ suffix, access }) => {
  it('needs a session', async () => {
    await request(app)
      .get(`/api/v1${url('tarnwood', suffix, 'tarnwood-home')}`)
      .expect(401);
  });

  it('hides other workspaces in both directions', async () => {
    const tarnwood = await signIn(app, 'owner@example.test');
    const northgate = await signIn(app, 'owner@northgate.example.test');
    const across = await tarnwood.get(url('northgate', suffix, 'northgate-supply')).expect(404);
    await northgate.get(url('tarnwood', suffix, 'tarnwood-home')).expect(404);
    const unknown = await tarnwood.get(url('does-not-exist', suffix, 'x')).expect(404);
    expect(across.body.error.message).toBe(unknown.body.error.message);
  });

  it.runIf(QUERIES[suffix])('refuses a store that belongs to another workspace', async () => {
    const tarnwood = await signIn(app, 'owner@example.test');
    await tarnwood.get(url('tarnwood', suffix, 'northgate-supply')).expect(404);
  });

  it.each(ROLES_WITH_LOGIN)('applies the permission table to %s', async (role) => {
    const user = await signIn(app, email(role));
    const allowed = ROLE_PERMISSIONS[role].includes(access as Permission);
    await user.get(url('tarnwood', suffix, 'tarnwood-home')).expect(allowed ? 200 : 403);
  });
});

it('loses access as soon as a membership is suspended', async () => {
  const user = await signIn(app, 'operations@example.test');
  await user.get('/workspaces/tarnwood').expect(200);
  const membership = await Membership.findOne({ role: 'operations' });
  await Membership.updateOne({ _id: membership?._id }, { state: 'suspended' });
  await user.get('/workspaces/tarnwood').expect(404);
  await Membership.updateOne({ _id: membership?._id }, { state: 'active' });
});
