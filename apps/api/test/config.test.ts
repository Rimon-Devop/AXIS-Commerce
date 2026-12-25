import { expect, it } from 'vitest';
import { loadConfig } from '../src/config';

const valid = {
  APP_ORIGIN: 'http://localhost:5173',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/axis',
  SESSION_SECRET: 'x'.repeat(32),
};

it('has safe defaults', () => {
  expect(loadConfig(valid)).toMatchObject({ DEMO_MODE: false, INTEGRATION_MODE: 'simulated' });
});

it('names the problem without printing the value', () => {
  const load = () => loadConfig({ ...valid, SESSION_SECRET: 'short-secret' });
  expect(load).toThrow(/SESSION_SECRET/);
  expect(load).not.toThrow(/short-secret/);
});

it('refuses live providers and plain http in production', () => {
  expect(() => loadConfig({ ...valid, ALLOW_LIVE_PROVIDER_ACTIONS: 'true' })).toThrow();
  expect(() => loadConfig({ ...valid, NODE_ENV: 'production' })).toThrow(/https/);
});

it('takes the address from Render unless one is set, and fills only a demo', () => {
  const RENDER_EXTERNAL_URL = 'https://axis.example.test';
  const { APP_ORIGIN, ...rest } = valid;
  expect(loadConfig({ ...rest, RENDER_EXTERNAL_URL }).APP_ORIGIN).toBe(RENDER_EXTERNAL_URL);
  expect(loadConfig({ ...valid, RENDER_EXTERNAL_URL }).APP_ORIGIN).toBe(APP_ORIGIN);
  expect(() => loadConfig({ ...valid, SEED_WHEN_EMPTY: 'true' })).toThrow(/DEMO_MODE/);
});
