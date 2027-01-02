import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

function loadTs(relPath) {
  const source = fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText, 'utf8').toString('base64')}`);
}

const designsRoute = await loadTs('app/api/designs/route.ts');
const designByIdRoute = await loadTs('app/api/designs/[id]/route.ts');
const visibilityRoute = await loadTs('app/api/designs/[id]/visibility/route.ts');

const originalUrl = process.env.DESIGN_SERVICE_URL;
process.env.DESIGN_SERVICE_URL = 'http://design-service.test:3000';
after(() => {
  if (originalUrl === undefined) delete process.env.DESIGN_SERVICE_URL;
  else process.env.DESIGN_SERVICE_URL = originalUrl;
});
beforeEach((t) => {
  t.mock.method(console, 'error', () => {});
});

const validId = 'a0000000-0000-4000-8000-000000000001';

test('GET /api/designs proxies list with optional bearer auth and no-store cache', async (t) => {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    seen.push({ url: String(url), auth: init?.headers?.Authorization ?? null, cache: init?.cache });
    return Response.json({ designs: [{ id: validId, name: 'Test Architecture' }], total: 1 });
  });

  const anonRes = await designsRoute.GET(new Request('https://nighutlabs.dev/api/designs'));
  assert.equal(anonRes.status, 200);
  const anonJson = await anonRes.json();
  assert.equal(anonJson.success, true);
  assert.equal(anonJson.total, 1);

  const authRes = await designsRoute.GET(
    new Request('https://nighutlabs.dev/api/designs', {
      headers: { Authorization: 'Bearer synthetic-token' },
    }),
  );
  assert.equal(authRes.status, 200);
  assert.deepEqual(seen, [
    { url: 'http://design-service.test:3000/api/v1/designs', auth: null, cache: 'no-store' },
    { url: 'http://design-service.test:3000/api/v1/designs', auth: 'Bearer synthetic-token', cache: 'no-store' },
  ]);
});

test('/api/designs/[id] rejects malformed UUIDs and unauthenticated or cross-origin mutations', async () => {
  const badIdRes = await designByIdRoute.GET(
    new Request('https://nighutlabs.dev/api/designs/not-a-uuid'),
    { params: Promise.resolve({ id: 'not-a-uuid' }) },
  );
  assert.equal(badIdRes.status, 400);

  const unauthDel = await designByIdRoute.DELETE(
    new Request(`https://nighutlabs.dev/api/designs/${validId}`, { method: 'DELETE' }),
    { params: Promise.resolve({ id: validId }) },
  );
  assert.equal(unauthDel.status, 401);

  const crossOriginPut = await designByIdRoute.PUT(
    new Request(`https://nighutlabs.dev/api/designs/${validId}`, {
      method: 'PUT',
      headers: {
        Origin: 'https://evil.example',
        Host: 'nighutlabs.dev',
        Authorization: 'Bearer synthetic-token',
      },
      body: '{}',
    }),
    { params: Promise.resolve({ id: validId }) },
  );
  assert.equal(crossOriginPut.status, 403);
});

test('PATCH /api/designs/[id]/visibility validates payload and proxies bearer token', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ isPublic: true }));

  const badBody = await visibilityRoute.PATCH(
    new Request(`https://nighutlabs.dev/api/designs/${validId}/visibility`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer synthetic-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'everyone' }),
    }),
    { params: Promise.resolve({ id: validId }) },
  );
  assert.equal(badBody.status, 400);

  const okRes = await visibilityRoute.PATCH(
    new Request(`https://nighutlabs.dev/api/designs/${validId}/visibility`, {
      method: 'PATCH',
      headers: { Authorization: 'Bearer synthetic-token', 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    }),
    { params: Promise.resolve({ id: validId }) },
  );
  assert.equal(okRes.status, 200);
  const okJson = await okRes.json();
  assert.equal(okJson.success, true);
  assert.equal(okJson.isPublic, true);
});

test('GET /api/designs falls back to public read when a stale bearer token gets 401', async (t) => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    const hasAuth = Boolean(init?.headers?.Authorization);
    calls.push(hasAuth);
    if (hasAuth) return Response.json({ message: 'Invalid token' }, { status: 401 });
    return Response.json({ designs: [{ id: validId, name: 'Public Showcase' }], total: 1 });
  });

  const res = await designsRoute.GET(
    new Request('https://nighutlabs.dev/api/designs', {
      headers: { Authorization: 'Bearer expired-token' },
    }),
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.success, true);
  assert.equal(body.total, 1);
  assert.deepEqual(calls, [true, false]);
});
