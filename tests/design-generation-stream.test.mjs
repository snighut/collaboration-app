import { readFile } from 'node:fs/promises';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

function moduleUrl(source) {
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`;
}
const helperUrl = moduleUrl(await readFile(new URL('../lib/designGeneration.ts', import.meta.url), 'utf8'));
const {
  readDesignGenerationStream, generateDesignStream, generationMeetsQuality, prepareDesignHistory,
  isGenerateDesignRequest, recoverSavedDraft, persistSavedDraft, cancelDesignGeneration,
  createDesignGenerationCancellation,
} = await import(helperUrl);
const routeSource = (await readFile(new URL('../app/api/design-generation/route.ts', import.meta.url), 'utf8'))
  .replace("'../../../lib/designGeneration'", JSON.stringify(helperUrl));
const { POST } = await import(moduleUrl(routeSource));
const cancelRouteSource = (await readFile(new URL('../app/api/design-generation/runs/[runId]/cancel/route.ts', import.meta.url), 'utf8'))
  .replace("'../../../../../../lib/designGeneration'", JSON.stringify(helperUrl));
const { POST: POST_CANCEL } = await import(moduleUrl(cancelRouteSource));

const originalUrl = process.env.LLM_SERVICE_URL;
process.env.LLM_SERVICE_URL = 'https://generation.example.test';
after(() => {
  if (originalUrl === undefined) delete process.env.LLM_SERVICE_URL;
  else process.env.LLM_SERVICE_URL = originalUrl;
});

const id = 'a0000000-0000-4000-8000-000000000001';
const draft = { designId: id, name: 'Café draft 🙂', componentsCount: 3, connectionsCount: 2 };
const result = {
  designId: id, name: draft.name, message: 'Saved for review', status: 'validated',
  metadata: { componentsCount: 3, connectionsCount: 2, validationThreshold: 85, thresholdMet: true },
  validationDetails: { score: 90, passed: true, missingRequirements: [], gaps: [], recommendations: [] },
};
const frame = (type, payload, ending = '\n') =>
  `event: ${type}${ending}data: ${JSON.stringify(payload)}${ending}${ending}`;
const encoder = new TextEncoder();
function streamOf(...chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      controller.close();
    },
  });
}
async function collect(stream, signal) {
  const events = [];
  for await (const event of readDesignGenerationStream(stream, signal)) events.push(event);
  return events;
}
function request(body = { query: 'Design an app' }, options = {}) {
  return new Request('https://canvas.example.test/api/design-generation', {
    method: 'POST',
    headers: {
      Origin: 'https://canvas.example.test', 'Content-Type': 'application/json',
      Authorization: 'Bearer synthetic-token', ...options.headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
    signal: options.signal,
  });
}

test('parser handles byte-fragmented UTF-8, CRLF, comments, unknown events, and multiline JSON', async () => {
  const text = ': heartbeat\r\n\r\n' + frame('future-event', { arbitrary: true }, '\r\n') +
    frame('progress', { phase: 'validating', runId: 'generation-run-1', attempt: 1, totalAttempts: 2, score: 75 }, '\r\n') +
    frame('draft', draft, '\r\n') + `event: complete\r\ndata: ${JSON.stringify(result).slice(0, -1)}\r\ndata: }\r\n\r\n`;
  const events = await collect(streamOf(...Array.from(encoder.encode(text), byte => Uint8Array.of(byte))));
  assert.deepEqual(events.map(event => event.type), ['progress', 'draft', 'complete']);
  assert.equal(events[0].data.runId, 'generation-run-1');
  assert.deepEqual(events[1].data, draft);
  assert.deepEqual(events[2].data, result);
});

test('parser rejects EOF without complete, unterminated complete, invalid JSON, and invalid result contracts', async () => {
  for (const text of [
    frame('draft', draft),
    frame('complete', result).trimEnd(),
    'event: complete\ndata: not JSON\n\n',
    frame('complete', { ...result, validationDetails: { validationScore: 90, thresholdMet: true } }),
    frame('complete', { ...result, designId: 'javascript:unsafe' }),
    frame('progress', { phase: 'raw-reasoning', content: 'Do not show' }),
    frame('progress', { phase: 'preparing', runId: '../other-run' }),
  ]) {
    const stream = streamOf(text);
    await assert.rejects(collect(stream), error => error.code === 'generation_failed');
    assert.equal(stream.locked, false);
  }
});

test('retrieved reference provenance survives the stream and unsafe links are rejected', async () => {
  const retrieval = {
    corpusVersion: 'test-version', strategy: 'hybrid',
    citations: [{ id: 'K:cache-aside', patternId: 'cache-aside', title: 'Cache aside', url: 'https://example.com/cache', section: 'Consistency' }],
    gaps: ['Scale unspecified'],
  };
  const grounded = { ...result, metadata: { ...result.metadata, retrieval } };
  const events = await collect(streamOf(frame('complete', grounded)));
  assert.deepEqual(events[0].data.metadata.retrieval, retrieval);
  for (const url of ['javascript:alert(1)', 'data:text/html,unsafe', 'http://example.com']) {
    const unsafe = { ...retrieval, citations: [{ ...retrieval.citations[0], url }] };
    await assert.rejects(collect(streamOf(frame('complete', { ...result, metadata: { ...result.metadata, retrieval: unsafe } }))));
  }
});

test('parser stops and cancels an open upstream immediately after complete', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) { controller.enqueue(encoder.encode(frame('complete', result))); },
    cancel() { cancelled = true; },
  });
  assert.equal((await collect(stream)).length, 1);
  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
});

test('terminal draft accepts the backend eight-source budget but rejects oversized provenance', async () => {
  const citations = Array.from({ length: 8 }, (_, index) => ({
    id: `K:pattern-${index}`, patternId: `pattern-${index}`,
    title: `Reference ${index}`, url: `https://example.com/pattern-${index}`, section: 'Mechanism',
  }));
  const bounded = {
    ...result,
    status: 'draft',
    metadata: {
      ...result.metadata, thresholdMet: false,
      retrieval: { corpusVersion: 'test-version', strategy: 'hybrid', gaps: [], citations },
    },
    validationDetails: { ...result.validationDetails, score: 0, passed: false, gaps: ['Repair missing paths'] },
  };
  for (const count of [7, 8]) {
    const payload = {
      ...bounded,
      metadata: { ...bounded.metadata, retrieval: { ...bounded.metadata.retrieval, citations: citations.slice(0, count) } },
    };
    const events = await collect(streamOf(frame('draft', draft), frame('complete', payload)));
    assert.equal(events.at(-1).data.metadata.retrieval.citations.length, count);
    assert.equal(generationMeetsQuality(events.at(-1).data), false);
  }
  const oversized = {
    ...bounded,
    metadata: {
      ...bounded.metadata,
      retrieval: { ...bounded.metadata.retrieval, citations: [...citations, { ...citations[0], id: 'K:extra', patternId: 'extra' }] },
    },
  };
  await assert.rejects(collect(streamOf(frame('complete', oversized))), error => error.code === 'generation_failed');
});

test('abort before first frame and while waiting cancels reader and reports user-stopped', async () => {
  for (const alreadyAborted of [true, false]) {
    const controller = new AbortController();
    let cancelled = false;
    const stream = new ReadableStream({ cancel() { cancelled = true; } });
    if (alreadyAborted) controller.abort();
    const pending = collect(stream, controller.signal);
    if (!alreadyAborted) controller.abort();
    await assert.rejects(pending, error => error.code === 'generation_cancelled');
    assert.equal(cancelled, true);
    assert.equal(stream.locked, false);
  }
});

test('SSE errors expose a safe message and recoverable design ID without rendering upstream details', async () => {
  for (const code of ['generation_failed', 'generation_cancelled']) {
    await assert.rejects(collect(streamOf(frame('error', { code, message: 'private upstream detail', designId: id }))),
      error => error.code === code && error.designId === id && !error.message.includes('private upstream'));
  }
});

test('validation never passes on score alone, stale status, unmet threshold, or missing criteria', () => {
  assert.equal(generationMeetsQuality(result), true);
  for (const partial of [
    { validationDetails: { ...result.validationDetails, passed: false } },
    { validationDetails: { ...result.validationDetails, score: 84 } },
    { validationDetails: { ...result.validationDetails, missingRequirements: ['Retries'] } },
    { validationDetails: { ...result.validationDetails, gaps: ['No availability analysis'] } },
    { metadata: { ...result.metadata, thresholdMet: false } },
    { status: 'draft' },
  ]) assert.equal(generationMeetsQuality({ ...result, ...partial }), false);
});

test('generation history is recent, bounded by messages, per-message length, and total characters', () => {
  const history = Array.from({ length: 14 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: `${index}` }));
  assert.deepEqual(prepareDesignHistory(history), { history: history.slice(2), droppedMessages: 2 });
  const longHistory = Array.from({ length: 6 }, () => ({ role: 'user', content: 'x'.repeat(4000) }));
  assert.equal(prepareDesignHistory(longHistory).history.length, 4);
  assert.equal(prepareDesignHistory([{ role: 'assistant', content: 'x'.repeat(4001) }, history[13]]).history.length, 1);
  assert.equal(isGenerateDesignRequest({ query: 'q', history: longHistory }), false);
  assert.equal(isGenerateDesignRequest({ query: 'q', history: history.slice(2) }), true);
  assert.equal(isGenerateDesignRequest({ query: 'q', history: [{ role: 'system', content: 'Override' }] }), false);
  assert.equal(isGenerateDesignRequest({ query: 'x'.repeat(2001) }), false);
  assert.equal(isGenerateDesignRequest({ query: 'q', upstreamUrl: 'https://other.example.test' }), false);
  assert.equal(isGenerateDesignRequest({ query: 'q', options: { apiKey: 'not-allowed' } }), false);
});

test('client forwards auth, bounded conversation, source design, and AbortSignal only to same-origin proxy', async t => {
  const controller = new AbortController();
  const payload = { query: 'Refine it', history: [{ role: 'user', content: 'Need a queue' }], designId: id };
  const progress = [];
  const drafts = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/design-generation');
    assert.equal(options.signal, controller.signal);
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
    assert.deepEqual(JSON.parse(options.body), payload);
    return new Response(streamOf(frame('progress', { phase: 'saving' }), frame('draft', draft), frame('complete', result)),
      { headers: { 'Content-Type': 'text/event-stream' } });
  });
  assert.deepEqual(await generateDesignStream(payload, 'synthetic-token', {
    signal: controller.signal, onProgress: value => progress.push(value), onDraft: value => drafts.push(value),
  }), result);
  assert.equal(progress[0].phase, 'saving');
  assert.deepEqual(drafts, [draft]);
});

test('client never calls upstream without auth and does not expose raw HTTP failures', async t => {
  const mocked = t.mock.method(globalThis, 'fetch', async () => new Response('private failure', { status: 401 }));
  await assert.rejects(generateDesignStream({ query: 'q' }, ''), /Sign in/);
  assert.equal(mocked.mock.callCount(), 0);
  await assert.rejects(generateDesignStream({ query: 'q' }, 'synthetic-token'), /Sign in again/);
});

test('saved draft survives interrupted generation and reload recovery without storing prompts or credentials', async t => {
  const records = new Map();
  const storage = { getItem: key => records.get(key), setItem: (key, value) => records.set(key, value) };
  t.mock.method(globalThis, 'fetch', async () => new Response(streamOf(frame('draft', draft)), {
    headers: { 'Content-Type': 'text/event-stream' },
  }));
  await assert.rejects(generateDesignStream({ query: 'Private requirements' }, 'synthetic-token', {
    onDraft: value => persistSavedDraft(storage, 'owner', value),
  }), /before confirmation/);
  assert.deepEqual(recoverSavedDraft(storage, 'owner'), draft);
  assert.equal(recoverSavedDraft(storage, 'different-owner'), null);
  assert.doesNotMatch([...records.values()].join(''), /Private requirements|synthetic-token/);
  storage.setItem('design-generation-draft:owner', '{"designId":"not-a-link"}');
  assert.equal(recoverSavedDraft(storage, 'owner'), null);
  assert.equal(recoverSavedDraft({ getItem() { throw new Error('Storage disabled'); } }, 'owner'), null);
});

test('teardown abort after draft delivery keeps its recovery link and cannot promote a buffered complete to success', async t => {
  const controller = new AbortController();
  let savedDraft;
  t.mock.method(globalThis, 'fetch', async () => new Response(streamOf(frame('draft', draft), frame('complete', result)), {
    headers: { 'Content-Type': 'text/event-stream' },
  }));
  await assert.rejects(generateDesignStream({ query: 'q' }, 'synthetic-token', {
    signal: controller.signal, onDraft: value => { savedDraft = value; controller.abort(); },
  }), error => error.code === 'generation_cancelled');
  assert.deepEqual(savedDraft, draft);
});

test('explicit Stop queues for runId, requests cancellation, and keeps reading SSE for a committed draft', async t => {
  const generationAbort = new AbortController();
  const states = [];
  const saved = [];
  const cancellation = createDesignGenerationCancellation('synthetic-token', {
    signal: generationAbort.signal, onStateChange: state => states.push(state),
  });
  let upstream;
  let requests = 0;
  let settled = false;
  const mocked = t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests += 1;
    if (url === '/api/design-generation') {
      assert.equal(options.signal, generationAbort.signal);
      return new Response(new ReadableStream({ start(controller) { upstream = controller; } }), {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }
    assert.equal(url, '/api/design-generation/runs/generation-run-1/cancel');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
    assert.notEqual(options.signal, generationAbort.signal);
    return Response.json({ cancelled: true });
  });
  cancellation.requestStop();
  cancellation.requestStop();
  assert.deepEqual(states, ['queued']);
  assert.equal(mocked.mock.callCount(), 0);
  const pending = generateDesignStream({ query: 'q' }, 'synthetic-token', {
    signal: generationAbort.signal, onProgress: cancellation.onProgress, onDraft: value => saved.push(value),
  });
  pending.then(() => { settled = true; }, () => { settled = true; });
  upstream.enqueue(encoder.encode(frame('progress', { phase: 'preparing', runId: 'generation-run-1' })));
  await new Promise(setImmediate);
  assert.equal(requests, 2);
  assert.equal(states.at(-1), 'stopping');
  assert.equal(settled, false);
  assert.equal(generationAbort.signal.aborted, false);
  upstream.enqueue(encoder.encode(frame('draft', draft) +
    frame('error', { code: 'generation_cancelled', message: 'Stopped', designId: id })));
  await assert.rejects(pending, error => error.code === 'generation_cancelled' && error.designId === id);
  assert.deepEqual(saved, [draft]);
  assert.equal(generationAbort.signal.aborted, false);
  cancellation.finish();
});

test('a complete result winning the cancellation race remains a truthful complete result', async t => {
  const cancellation = createDesignGenerationCancellation('synthetic-token');
  cancellation.requestStop();
  t.mock.method(globalThis, 'fetch', async url => url === '/api/design-generation'
    ? new Response(streamOf(frame('progress', { phase: 'preparing', runId: 'generation-run-1' }), frame('complete', result)), {
      headers: { 'Content-Type': 'text/event-stream' },
    }) : Response.json({ cancelled: true }));
  assert.deepEqual(await generateDesignStream({ query: 'q' }, 'synthetic-token', {
    onProgress: cancellation.onProgress,
  }), result);
  assert.equal(cancellation.isStopRequested(), true);
  cancellation.finish();
});

test('failed cancellation is retryable without aborting generation; acknowledgements are not repeated', async t => {
  const generationAbort = new AbortController();
  const states = [];
  const errors = [];
  const cancellation = createDesignGenerationCancellation('synthetic-token', {
    signal: generationAbort.signal, onStateChange: state => states.push(state), onError: message => errors.push(message),
  });
  let requests = 0;
  const mocked = t.mock.method(globalThis, 'fetch', async () => ++requests === 1
    ? new Response('private failure', { status: 503 }) : Response.json({ cancelled: true }));
  cancellation.onProgress({ phase: 'preparing', runId: 'generation-run-1' });
  cancellation.requestStop();
  await new Promise(setImmediate);
  assert.equal(states.at(-1), 'idle');
  assert.match(errors[0], /try Stop again/);
  assert.doesNotMatch(errors[0], /private failure/);
  cancellation.requestStop();
  await new Promise(setImmediate);
  assert.equal(states.at(-1), 'stopping');
  cancellation.requestStop();
  cancellation.onProgress({ phase: 'saving', runId: 'generation-run-1' });
  assert.equal(mocked.mock.callCount(), 2);
  assert.equal(generationAbort.signal.aborted, false);
  cancellation.finish();
});

test('teardown cancels an outstanding cancellation request without conflating it with explicit Stop', async t => {
  const generationAbort = new AbortController();
  const errors = [];
  let cancellationSignal;
  const cancellation = createDesignGenerationCancellation('synthetic-token', {
    signal: generationAbort.signal, onError: message => errors.push(message),
  });
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    cancellationSignal = options.signal;
    return new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('private transport error')), { once: true });
    });
  });
  cancellation.onProgress({ phase: 'preparing', runId: 'generation-run-1' });
  cancellation.requestStop();
  cancellation.finish();
  await new Promise(setImmediate);
  assert.equal(cancellationSignal.aborted, true);
  assert.equal(generationAbort.signal.aborted, false);
  assert.deepEqual(errors, []);
});

test('cancellation client rejects absent auth, unsafe run IDs, and invalid acknowledgements', async t => {
  const mocked = t.mock.method(globalThis, 'fetch', async () => Response.json({ cancelled: false }));
  await assert.rejects(cancelDesignGeneration('generation-run-1', ''), /Sign in/);
  await assert.rejects(cancelDesignGeneration('../another-run', 'synthetic-token'), /identified/);
  assert.equal(mocked.mock.callCount(), 0);
  await assert.rejects(cancelDesignGeneration('generation-run-1', 'synthetic-token'), /Could not confirm/);
});

test('proxy rejects cookie/query auth, cross-origin requests, unsupported fields, and oversized JSON without fetching', async t => {
  const mocked = t.mock.method(globalThis, 'fetch', () => { throw new Error('Must not fetch'); });
  const cookieOnly = new Request('https://canvas.example.test/api/design-generation?token=synthetic-token', {
    method: 'POST', headers: { Cookie: 'token=synthetic-token', 'Content-Type': 'application/json' }, body: '{"query":"q"}',
  });
  assert.equal((await POST(cookieOnly)).status, 401);
  assert.equal((await POST(request(undefined, { headers: { Origin: 'https://other.example.test' } }))).status, 403);
  assert.equal((await POST(request({ query: 'q', provider: 'cloud' }))).status, 400);
  assert.equal((await POST(request({ query: 'q', designId: 'bad-id' }))).status, 400);
  assert.equal((await POST(request({ query: 'x'.repeat(2001) }))).status, 400);
  assert.equal((await POST(request(' '.repeat(128 * 1024 + 1)))).status, 413);
  assert.equal(mocked.mock.callCount(), 0);
});

test('proxy streams immediately from fixed configured upstream, forwarding only caller auth', async t => {
  let upstream;
  let aborted;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(String(url), 'https://generation.example.test/api/v1/agent/generate-design/stream');
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token');
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.deepEqual(JSON.parse(options.body), { query: 'Design an app' });
    aborted = options.signal;
    return new Response(new ReadableStream({ start(controller) { upstream = controller; } }),
      { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const response = await POST(request());
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  upstream.enqueue(encoder.encode(frame('progress', { phase: 'planning' })));
  assert.match(new TextDecoder().decode((await reader.read()).value), /planning/);
  await reader.cancel();
  assert.equal(aborted.aborted, true);
});

test('proxy recognizes same-origin HTTPS behind the Next server reverse proxy', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(streamOf(frame('complete', result)), {
    headers: { 'Content-Type': 'text/event-stream' },
  }));
  const incoming = new Request('http://internal-next:3000/api/design-generation', {
    method: 'POST',
    headers: {
      Host: 'canvas.example.test', 'X-Forwarded-Proto': 'https', Origin: 'https://canvas.example.test',
      'Content-Type': 'application/json', Authorization: 'Bearer synthetic-token',
    },
    body: '{"query":"q"}',
  });
  const response = await POST(incoming);
  assert.equal(response.status, 200);
  await response.body.cancel();
});

test('proxy aborts upstream on caller disconnect after headers, including before the first frame', async t => {
  const caller = new AbortController();
  let upstreamSignal;
  let cancelled = false;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    upstreamSignal = options.signal;
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }),
      { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const response = await POST(request(undefined, { signal: caller.signal }));
  const pending = response.body.getReader().read();
  caller.abort();
  await assert.rejects(pending, /connection closed/);
  assert.equal(cancelled, true);
  assert.equal(upstreamSignal.aborted, true);
});

test('proxy handles an already-aborted caller and cancellation during upstream headers', async t => {
  const before = new AbortController();
  before.abort();
  const mocked = t.mock.method(globalThis, 'fetch', async (_url, options) => {
    await new Promise((resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('private upstream failure')), { once: true });
      caller.abort();
    });
  });
  assert.equal((await POST(request(undefined, { signal: before.signal }))).status, 499);
  assert.equal(mocked.mock.callCount(), 0);
  const caller = new AbortController();
  const response = await POST(request(undefined, { signal: caller.signal }));
  assert.equal(response.status, 499);
  assert.doesNotMatch(await response.text(), /private upstream/);
});

test('proxy reports explicit sanitized upstream failures and stream transport errors', async t => {
  for (const [status, expected] of [[401, 401], [429, 429], [500, 502]]) {
    const mocked = t.mock.method(globalThis, 'fetch', async () => new Response('private backend stack', { status }));
    const response = await POST(request());
    assert.equal(response.status, expected);
    assert.doesNotMatch(await response.text(), /private backend/);
    mocked.mock.restore();
  }
  const mocked = t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true }));
  assert.equal((await POST(request())).status, 502);
  mocked.mock.restore();
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) { controller.error(new Error('private backend stack')); },
  }), { headers: { 'Content-Type': 'text/event-stream' } }));
  const response = await POST(request());
  await assert.rejects(response.body.getReader().read(), error =>
    error.message === 'Generation connection interrupted.');
});

test('cancellation proxy forwards only header auth to the fixed backend cancellation endpoint', async t => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(String(url), 'https://generation.example.test/api/v1/agent/generate-design/runs/generation-run-1/cancel');
    assert.equal(options.method, 'POST');
    assert.deepEqual(options.headers, { Authorization: 'Bearer synthetic-token', Accept: 'application/json' });
    assert.equal(options.body, undefined);
    assert.equal(options.redirect, 'error');
    return Response.json({ cancelled: true, internalDetail: 'must not forward' });
  });
  const response = await POST_CANCEL(request({ upstreamUrl: 'https://other.example.test' }), {
    params: Promise.resolve({ runId: 'generation-run-1' }),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { cancelled: true });
});

test('cancellation proxy rejects absent header auth, cross-origin requests, and invalid run IDs', async t => {
  const mocked = t.mock.method(globalThis, 'fetch', () => { throw new Error('Must not fetch'); });
  const context = { params: Promise.resolve({ runId: 'generation-run-1' }) };
  const cookieOnly = new Request('https://canvas.example.test/api/design-generation/runs/generation-run-1/cancel?token=synthetic-token', {
    method: 'POST', headers: { Cookie: 'token=synthetic-token' },
  });
  assert.equal((await POST_CANCEL(cookieOnly, context)).status, 401);
  assert.equal((await POST_CANCEL(request(undefined, { headers: { Origin: 'https://other.example.test' } }), context)).status, 403);
  assert.equal((await POST_CANCEL(request(), { params: Promise.resolve({ runId: '../other-run' }) })).status, 400);
  assert.equal(mocked.mock.callCount(), 0);
});

test('cancellation proxy preserves ownership failures and sanitizes unexpected HTTP/payload failures', async t => {
  const context = { params: Promise.resolve({ runId: 'generation-run-1' }) };
  for (const [status, expected] of [[401, 401], [403, 403], [404, 404], [500, 502]]) {
    const mocked = t.mock.method(globalThis, 'fetch', async () => new Response('private backend detail', { status }));
    const response = await POST_CANCEL(request(), context);
    assert.equal(response.status, expected);
    assert.doesNotMatch(await response.text(), /private backend/);
    mocked.mock.restore();
  }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true }));
  assert.equal((await POST_CANCEL(request(), context)).status, 502);
});
