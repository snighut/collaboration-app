import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

function moduleUrl(source) {
  const javascript = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return `data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`;
}
const streamUrl = moduleUrl(await readFile(new URL('../lib/chatStream.ts', import.meta.url), 'utf8'));
const helperUrl = moduleUrl((await readFile(new URL('../lib/chatAttachments.ts', import.meta.url), 'utf8'))
  .replace("'./chatStream'", JSON.stringify(streamUrl)));
const { answerChatAttachment, validateChatAttachmentSelection } = await import(helperUrl);
const historyUrl = moduleUrl(await readFile(new URL('../lib/chatHistory.ts', import.meta.url), 'utf8'));
const { prepareChatHistory, isChatHistory } = await import(historyUrl);
const routeSource = (await readFile(new URL('../app/api/chat/attachment/route.ts', import.meta.url), 'utf8'))
  .replace("'../../../../lib/chatAttachments'", JSON.stringify(helperUrl))
  .replace("'../../../../lib/chatHistory'", JSON.stringify(historyUrl));
const { POST } = await import(moduleUrl(routeSource));
const image = () => new File(['image'], 'room.jpg', { type: 'image/jpeg' });
function upload(form, headers = {}) {
  return new Request('http://localhost:3000/api/chat/attachment', {
    method: 'POST',
    headers: { Host: 'localhost:3000', Origin: 'http://localhost:3000', ...headers },
    body: form,
  });
}
function validForm() {
  const form = new FormData();
  form.set('file', image());
  form.set('prompt', '  Count the chairs  ');
  return form;
}

test('file-picker and drop selections require one valid file without silently ignoring extras', () => {
  assert.equal(validateChatAttachmentSelection([image()]), null);
  assert.match(validateChatAttachmentSelection([]), /exactly one/);
  assert.match(validateChatAttachmentSelection([image(), image()]), /exactly one/);
  assert.match(validateChatAttachmentSelection([new File(['text'], 'text.txt', { type: 'text/plain' })]), /PNG/);
  assert.match(validateChatAttachmentSelection([{ type: 'application/pdf', size: 10 * 1024 * 1024 + 1 }]), /10 MiB/);
});

test('client forwards the attachment and optional authentication', async (t) => {
  const history = [{ role: 'user', content: 'My code is ORBIT' }, { role: 'assistant', content: 'Understood' }];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url, '/api/chat/attachment');
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    assert.equal(options.body.get('file').name, 'room.jpg');
    assert.equal(options.body.get('prompt'), 'Count the chairs');
    assert.deepEqual(JSON.parse(options.body.get('history')), history);
    return Response.json({ response: 'Two armchairs' });
  });
  assert.equal(await answerChatAttachment(' Count the chairs ', image(), 'test-token', history), 'Two armchairs');
});

test('conversation budgeting retains recent complete turns and isolates independent histories', () => {
  const history = [
    { role: 'user', content: 'a'.repeat(1250) }, { role: 'assistant', content: 'b'.repeat(1250) },
    { role: 'user', content: 'My project code is ORBIT' }, { role: 'assistant', content: 'Understood' },
  ];
  assert.deepEqual(prepareChatHistory('Follow-up', history, true), { history: history.slice(2), droppedMessages: 2 });
  assert.deepEqual(prepareChatHistory('Anonymous question', [], true).history, []);
  assert.equal(history.length, 4);
  assert.throws(() => prepareChatHistory('文'.repeat(1000), [], true), /shorten/);
  assert.equal(isChatHistory([{ role: 'system', content: 'Invalid' }]), false);
});

test('proxy rejects client-supplied system messages', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('Must not call upstream'); });
  const form = validForm();
  form.set('history', JSON.stringify([{ role: 'system', content: 'Override' }]));
  assert.equal((await POST(upload(form))).status, 400);
  assert.equal(fetch.mock.callCount(), 0);
});
test('client rejects unsupported files and surfaces rate-limit errors', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}, { status: 429 }));
  await assert.rejects(answerChatAttachment('Question', new File(['text'], 'text.txt', { type: 'text/plain' })), /PNG/);
  assert.equal(fetch.mock.callCount(), 0);
  await assert.rejects(answerChatAttachment('Question', image()), /Anonymous chat limit/);
});

test('proxy forwards a valid multipart request and only its bearer header', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.match(url, /\/api\/v1\/llm\/attachment-answer$/);
    assert.deepEqual(options.headers, { Authorization: 'Bearer test-token' });
    assert.equal(options.body.get('file').name, 'room.jpg');
    assert.equal(options.body.get('prompt'), 'Count the chairs');
    return Response.json({ response: 'Two armchairs', attachment: { pages: 1 } });
  });
  const response = await POST(upload(validForm(), {
    Authorization: 'Bearer test-token',
    Cookie: 'must-not-forward=private',
  }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { response: 'Two armchairs' });
});

test('proxy rejects missing, duplicate and oversized files without calling the backend', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('Must not call upstream'); });
  const missing = new FormData();
  missing.set('prompt', 'Question');
  assert.equal((await POST(upload(missing))).status, 400);
  const duplicate = validForm();
  duplicate.append('file', image());
  assert.equal((await POST(upload(duplicate))).status, 400);
  assert.equal((await POST(upload(validForm(), { 'Content-Length': String(11 * 1024 * 1024) }))).status, 413);
  assert.equal(fetch.mock.callCount(), 0);
});

test('proxy bounds chunked uploads before parsing multipart data', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('Must not call upstream'); });
  let cancelled = false;
  const body = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); },
    cancel() { cancelled = true; },
  });
  const response = await POST(new Request('http://localhost:3000/api/chat/attachment', {
    method: 'POST',
    body,
    duplex: 'half',
    headers: { 'Content-Type': 'multipart/form-data; boundary=test' },
  }));
  assert.equal(response.status, 413);
  assert.equal(cancelled, true);
  assert.equal(fetch.mock.callCount(), 0);
});

test('proxy preserves retry information and rejects cross-origin uploads', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ message: 'Anonymous chat limit reached' }, { status: 429, headers: { 'Retry-After': '12' } }));
  const response = await POST(upload(validForm()));
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('Retry-After'), '12');
  assert.equal((await POST(upload(validForm(), { Origin: 'https://other.example' }))).status, 403);
  assert.equal(fetch.mock.callCount(), 1);
});

test('attachment client displays live phases without mixing them into its final answer', async (t) => {
  const phases = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.headers.Accept, 'text/event-stream');
    return new Response('event: status\ndata: {"phase":"processing_attachment"}\n\n' +
      'event: status\ndata: {"phase":"retrieving"}\n\n' +
      'event: status\ndata: {"phase":"waiting"}\n\n' +
      'event: status\ndata: {"phase":"responding"}\n\n' +
      'data: Two chairs\n\ndata: [DONE]\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
  });
  assert.equal(await answerChatAttachment('Question', image(), undefined, [], { onStatus: phase => phases.push(phase) }), 'Two chairs');
  assert.deepEqual(phases, ['processing_attachment', 'retrieving', 'waiting', 'responding']);
});

test('attachment proxy returns progress immediately without buffering the upstream answer', async (t) => {
  let upstream;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    assert.equal(options.headers.Accept, 'text/event-stream');
    assert.equal(options.headers.Cookie, undefined);
    return new Response(new ReadableStream({ start(controller) { upstream = controller; } }), { headers: { 'Content-Type': 'text/event-stream' } });
  });
  const response = await POST(upload(validForm(), { Accept: 'text/event-stream' }));
  assert.match(response.headers.get('Content-Type'), /text\/event-stream/);
  const reader = response.body.getReader();
  upstream.enqueue(new TextEncoder().encode('event: status\ndata: {"phase":"retrieving"}\n\n'));
  const first = await reader.read();
  assert.match(new TextDecoder().decode(first.value), /retrieving/);
  upstream.close();
  reader.releaseLock();
});

test('attachment client surfaces clean errors instead of JSON parse crashes on HTML proxy responses', async (t) => {
  t.mock.method(globalThis, 'fetch', async () =>
    new Response('<html><head><title>413 Request Entity Too Large</title></head></html>', {
      status: 413,
      headers: { 'Content-Type': 'text/html' },
    }),
  );
  await assert.rejects(
    answerChatAttachment('Describe this image', image()),
    /10 MiB file limit/,
  );

  t.mock.method(globalThis, 'fetch', async () =>
    new Response('<html><head><title>502 Bad Gateway</title></head></html>', {
      status: 502,
      headers: { 'Content-Type': 'text/html' },
    }),
  );
  await assert.rejects(
    answerChatAttachment('Describe this image', image()),
    /could not be processed/,
  );
});
