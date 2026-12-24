import { readFile } from 'node:fs/promises';
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

function moduleUrl(source) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`;
}
const readSource = path => readFile(new URL(path, import.meta.url), 'utf8');
const cacheUrl = moduleUrl(await readSource('../lib/localCache.ts'));
const schemaUrl = moduleUrl(await readSource('../lib/schemaTransform.ts'));
const { getDesignCacheKey, getDesignCache, setDesignCache } = await import(cacheUrl);
const { transformToBackendSchema } = await import(schemaUrl);
const { canvasReducer } = await import(moduleUrl(await readSource('../lib/canvasReducer.ts')));
const canvasLoadSource = (await readSource('../lib/designCanvasLoad.ts'))
  .replace("'./localCache'", JSON.stringify(cacheUrl))
  .replace("'./schemaTransform'", JSON.stringify(schemaUrl));
const { buildForkContext, loadCanvasDesign } = await import(moduleUrl(canvasLoadSource));
const { getDesign, getDesigns, saveDesign, updateDesignTitle, deleteDesign } =
  await import(moduleUrl(await readSource('../app/actions/designs.ts')));
const { createDesign } = await import(moduleUrl(await readSource('../app/actions/createDesign.ts')));
const { uploadThumbnail } = await import(moduleUrl(await readSource('../app/actions/uploadThumbnail.ts')));
const { GET: getThumbnail } = await import(moduleUrl(await readSource('../app/api/lab-thumbnails/[fileName]/route.ts')));

const originalUrl = process.env.DESIGN_SERVICE_URL;
process.env.DESIGN_SERVICE_URL = 'https://design.example.test';
after(() => {
  if (originalUrl === undefined) delete process.env.DESIGN_SERVICE_URL;
  else process.env.DESIGN_SERVICE_URL = originalUrl;
});
beforeEach(t => {
  t.mock.method(console, 'log', () => {});
  t.mock.method(console, 'error', () => {});
});

const id = 'a0000000-0000-4000-8000-000000000001';
const fixture = {
  id, name: 'Owner-only generated draft', description: 'Needs review',
  items: [{
    id: 'item-1', name: 'db', displayName: 'Database',
    uidata: { type: 'database', content: 'Database', x: 120, y: 80, width: 140, height: 100 },
  }],
  connections: [], designGroups: [],
};
function browserStorage(t) {
  const original = globalThis.window;
  const records = new Map();
  globalThis.window = {
    localStorage: {
      getItem: key => records.get(key) ?? null,
      setItem: (key, value) => records.set(key, value),
      removeItem: key => records.delete(key),
    },
  };
  t.after(() => {
    if (original === undefined) delete globalThis.window;
    else globalThis.window = original;
  });
  return records;
}

test('moving and saving a generated component preserves its mechanisms on reopen without logging them', async t => {
  const context = {
    purpose: 'Keep synthetic records durable',
    mechanisms: ['PRIVATE_CONTEXT_CANARY: commit state and outbox atomically'],
    limitations: 'One database commit boundary',
    alternatives: 'Committed CDC',
    scalingPlan: 'Measure write load first',
  };
  let stored = { ...fixture, items: [{ ...fixture.items[0], context }] };
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'PUT') stored = { ...stored, ...JSON.parse(options.body) };
    return Response.json(stored);
  });
  const fetchDesign = () => getDesign(id, 'synthetic-owner-token');
  const loaded = await loadCanvasDesign('context-roundtrip', fetchDesign, false);
  assert.equal(loaded.success, true);
  const moved = canvasReducer(loaded.data, {
    type: 'UPDATE_OBJECT', name: 'db', updates: { x: 420 },
  });
  const saved = await saveDesign(transformToBackendSchema(moved), id, 'synthetic-owner-token');
  assert.equal(saved.success, true);
  const reopened = await loadCanvasDesign('context-roundtrip', fetchDesign, false);
  assert.deepEqual(reopened.data.objects[0].context, context);
  assert.equal(reopened.data.objects[0].x, 420);
  assert.equal(JSON.stringify(console.log.mock.calls).includes('PRIVATE_CONTEXT_CANARY'), false);
});

test('older local caches regain missing component context without losing unsaved positions or adding deleted nodes', async t => {
  browserStorage(t);
  const key = getDesignCacheKey(id, 'synthetic-owner');
  const context = { mechanisms: ['Check ownerId and revision before committing'] };
  const cached = {
    id, name: fixture.name, description: '', thumbnail: null,
    objects: [{ name: 'db', type: 'database', x: 555, y: 80, width: 140, height: 100, content: 'Database', zIndex: 1 }],
    connections: [], designGroups: [], x: 0, y: 0,
  };
  setDesignCache(key, cached);
  const result = await loadCanvasDesign(key, async () => ({
    success: true,
    data: { ...fixture, items: [
      { ...fixture.items[0], context },
      { ...fixture.items[0], name: 'locally-deleted', context },
    ] },
  }));
  assert.equal(result.data.objects.length, 1);
  assert.equal(result.data.objects[0].x, 555);
  assert.deepEqual(result.data.objects[0].context, context);
});

test('existing design read and list actions forward owner bearer auth while retaining anonymous public reads', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.cache, 'no-store');
    const authenticated = options.headers.Authorization === 'Bearer synthetic-owner-token';
    calls.push({ url, authenticated });
    const publicDesign = { ...fixture, id: 'legacy-public-id', name: 'Public legacy design' };
    if (String(url).endsWith('/api/v1/designs')) {
      return Response.json({ designs: authenticated ? [fixture, publicDesign] : [publicDesign] });
    }
    if (String(url).endsWith(`/api/v1/designs/${id}`)) {
      return authenticated ? Response.json(fixture) : new Response(null, { status: 404 });
    }
    assert.equal(options.headers.Authorization, undefined);
    return Response.json(publicDesign);
  });
  assert.equal((await getDesign(id, 'synthetic-owner-token')).data.id, id);
  assert.equal((await getDesigns('synthetic-owner-token')).data.some(design => design.id === id), true);
  assert.equal((await getDesign(id)).success, false);
  assert.equal((await getDesign('legacy-public-id')).data.name, 'Public legacy design');
  assert.equal((await getDesigns()).data.some(design => design.id === id), false);
  assert.equal(calls.filter(call => call.authenticated).length, 2);
});

test('existing create/save/title/delete/thumbnail actions all require and forward the signed-in bearer', async t => {
  const calls = [];
  const mocked = t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer synthetic-owner-token');
    calls.push([String(url), options.method]);
    return Response.json({ id, name: 'Updated', url: `/api/lab-thumbnails/${id}.jpg` });
  });
  const payload = { name: 'Draft', items: [], connections: [] };
  for (const operation of [
    () => createDesign(payload),
    () => saveDesign(payload, id),
    () => updateDesignTitle(id, { name: 'Updated' }),
    () => deleteDesign(id),
    () => uploadThumbnail(id, 'data:image/jpeg;base64,c3ludGhldGlj'),
  ]) assert.equal((await operation()).success, false);
  assert.equal(mocked.mock.callCount(), 0);
  assert.equal((await createDesign(payload, 'synthetic-owner-token')).success, true);
  assert.equal((await saveDesign(payload, id, 'synthetic-owner-token')).success, true);
  assert.equal((await updateDesignTitle(id, { name: 'Updated' }, 'synthetic-owner-token')).success, true);
  assert.equal((await deleteDesign(id, 'synthetic-owner-token')).success, true);
  assert.equal((await uploadThumbnail(id, 'data:image/jpeg;base64,c3ludGhldGlj', 'synthetic-owner-token')).success, true);
  assert.deepEqual(calls.map(([, method]) => method), ['POST', 'PUT', 'PATCH', 'DELETE', 'POST']);
});

test('generated owner-only design loads into editable Canvas schema and saves the edit with bearer auth', async t => {
  browserStorage(t);
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer synthetic-owner-token');
    if (options.method === 'GET') return Response.json(fixture);
    assert.equal(options.method, 'PUT');
    const saved = JSON.parse(options.body);
    assert.equal(saved.items[0].uidata.content, 'Database with backups');
    assert.equal(saved.items[0].uidata.x, 180);
    return Response.json({ id });
  });
  const loaded = await loadCanvasDesign(getDesignCacheKey(id, 'owner'), () => getDesign(id, 'synthetic-owner-token'));
  assert.equal(loaded.success, true);
  assert.equal(loaded.data.objects[0].type, 'database');
  const edited = canvasReducer(loaded.data, {
    type: 'UPDATE_OBJECT', name: 'db', updates: { x: 180, content: 'Database with backups' },
  });
  const payload = transformToBackendSchema(edited);
  assert.equal((await saveDesign(payload, id, 'synthetic-owner-token')).success, true);
});

test('Canvas cache is viewer-scoped and saved-design access is rechecked before restoring any cached edits', async t => {
  const records = browserStorage(t);
  const ownerKey = getDesignCacheKey(id, 'owner');
  const anonKey = getDesignCacheKey(id);
  const otherKey = getDesignCacheKey(id, 'other-owner');
  const edits = { id, name: 'Unsaved owner edits', objects: [{ name: 'db' }], connections: [] };
  setDesignCache(ownerKey, edits);
  records.set(`design-cache-${id}`, JSON.stringify(edits));
  assert.equal(getDesignCache(anonKey), null);
  assert.equal(getDesignCache(otherKey), null);
  const mocked = t.mock.method(globalThis, 'fetch', async (_url, options) =>
    options.headers.Authorization === 'Bearer synthetic-owner-token'
      ? Response.json(fixture) : new Response(null, { status: 404 }));
  const allowed = await loadCanvasDesign(ownerKey, () => getDesign(id, 'synthetic-owner-token'));
  assert.equal(allowed.data.name, 'Unsaved owner edits');
  const denied = await loadCanvasDesign(ownerKey, () => getDesign(id, 'synthetic-different-token'));
  assert.equal(denied.success, false);
  assert.equal(denied.data, undefined);
  assert.equal((await loadCanvasDesign(anonKey, () => getDesign(id))).success, false);
  assert.equal(mocked.mock.callCount(), 3);
  assert.equal(records.has(`design-cache-${id}`), true);
});

test('Canvas load preserves anonymous public legacy schema and refresh explicitly bypasses stale cached edits', async t => {
  browserStorage(t);
  const key = getDesignCacheKey(id);
  setDesignCache(key, { id, name: 'Cached edits', objects: [], connections: [] });
  const legacy = { ...fixture, items: undefined, data: { objects: [{ name: 'old', type: 'rectangle', x: 1, y: 2 }], connections: [] } };
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.headers.Authorization, undefined);
    return Response.json(legacy);
  });
  const loaded = await loadCanvasDesign(key, () => getDesign(id), false);
  assert.equal(loaded.success, true);
  assert.equal(loaded.data.name, fixture.name);
  assert.equal(loaded.data.objects[0].name, 'old');
});

test('thumbnail proxy forwards optional bearer auth without making private responses publicly cacheable', async t => {
  const contexts = { params: Promise.resolve({ fileName: `${id}.jpg` }) };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(options.headers?.authorization);
    assert.equal(String(url), `https://design.example.test/lab-thumbnails/${id}.jpg`);
    assert.equal(options.cache, 'no-store');
    return new Response('synthetic image');
  });
  for (const headers of [{ Authorization: 'Bearer synthetic-owner-token' }, {}]) {
    const response = await getThumbnail(new Request(`https://canvas.example.test/api/lab-thumbnails/${id}.jpg`, { headers }), contexts);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.equal(response.headers.get('vary'), 'Authorization');
    assert.equal(await response.text(), 'synthetic image');
  }
  assert.deepEqual(calls, ['Bearer synthetic-owner-token', undefined]);
});

test('thumbnail denial stays denied and is not cached as a public success', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response('private backend detail', { status: 403 }));
  const response = await getThumbnail(new Request('https://canvas.example.test/api/lab-thumbnails/example.jpg'), {
    params: Promise.resolve({ fileName: 'example.jpg' }),
  });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(await response.text(), 'Thumbnail unavailable');
});

test('anonymous local edits promote into the signed-in viewer cache after access check and fork context strips original ownership', async t => {
  browserStorage(t);
  const anonKey = getDesignCacheKey(id, null);
  const signedInKey = getDesignCacheKey(id, 'fork-user');
  setDesignCache(anonKey, {
    id,
    name: 'Visitor sandbox edits',
    description: '',
    thumbnail: null,
    objects: [{ name: 'db', type: 'database', x: 777, y: 80, width: 140, height: 100, content: 'Database', zIndex: 1 }],
    connections: [],
    designGroups: [],
    x: 0,
    y: 0,
  });
  const publicShowcase = { ...fixture, isPublic: true, isOwner: false };
  const loaded = await loadCanvasDesign(
    signedInKey,
    async () => ({ success: true, data: publicShowcase }),
    true,
    anonKey,
  );
  assert.equal(loaded.success, true);
  assert.equal(loaded.promotedAnonymousDraft, true);
  assert.equal(loaded.data.name, 'Visitor sandbox edits');
  assert.equal(loaded.data.objects[0].x, 777);
  assert.equal(loaded.data.isOwner, false);
  assert.equal(getDesignCache(anonKey), null);
  assert.equal(getDesignCache(signedInKey)?.name, 'Visitor sandbox edits');

  const forked = buildForkContext(
    {
      pricingProfile: 'homelab',
      generation: { ownerId: 'original-owner', visibility: 'public', runId: 'old-run', status: 'validated' },
    },
    'abc-123',
  );
  assert.equal(forked.pricingProfile, 'homelab');
  assert.equal(forked.generation.ownerId, undefined);
  assert.equal(forked.generation.visibility, undefined);
  assert.equal(forked.generation.runId, 'fork-abc-123');
});
