import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, expect, it } from 'vitest';
import { makeApp, ORIGIN } from './harness';

const webRoot = mkdtempSync(path.join(tmpdir(), 'axis-web-'));
writeFileSync(
  path.join(webRoot, 'index.html'),
  '<head><meta property="og:image" content="__ORIGIN__/share.jpg" /></head>',
);
afterAll(() => rmSync(webRoot, { recursive: true }));

it('writes its own address into every page, for the picture of a shared link', async () => {
  const { app } = makeApp({}, { webRoot });
  for (const page of ['/', '/shop/tarnwood-home', '/app/tarnwood/overview']) {
    const { text } = await request(app).get(page).expect(200).expect('Content-Type', /html/);
    expect(text).toContain(`content="${ORIGIN}/share.jpg"`);
  }
});
