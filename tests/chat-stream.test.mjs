import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const source = await readFile(new URL('../lib/chatStream.ts', import.meta.url), 'utf8');
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;
const { readChatStream } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`);

function streamOf(...chunks) {
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk);
      }
      controller.close();
    },
  });
}

async function collect(stream) {
  let content = '';
  for await (const chunk of readChatStream(stream)) content += chunk;
  return content;
}

test('removes every SSE prefix while preserving Markdown, blank lines, and token spacing', async () => {
  const stream = streamOf(
    'data: Here is \n\ndata: a list:  \ndata: \ndata: - **first**\ndata:   indented code\n\n',
    'data: \ndata: second line\n\ndata: [DONE]\n\n',
  );
  assert.equal(await collect(stream), 'Here is a list:  \n\n- **first**\n  indented code\nsecond line');
});

test('handles split UTF-8 characters, SSE fields, and all line endings across byte boundaries', async () => {
  const bytes = new TextEncoder().encode(': heartbeat\r\nevent: message\r\nid: 1\r\ndata: caf\u00e9 \ud83d\ude42\r\ndata: next\r\n\r\ndata: end\r\rdata: [DONE]\r\r');
  const stream = streamOf(...Array.from(bytes, (byte) => Uint8Array.of(byte)));
  assert.equal(await collect(stream), 'caf\u00e9 \ud83d\ude42\nnextend');
});

test('handles optional data-field spaces and flushes an unterminated final event', async () => {
  const stream = streamOf('data:hello\n\ndata: \ndata\n\ndata: literal data: remains\ndata:   code  ');
  assert.equal(await collect(stream), 'hello\nliteral data: remains\n  code  ');
});

test('stops at DONE and releases the reader even if the connection stays open', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: answer\n\ndata: [DONE]\n\ndata: ignored\n\n'));
    },
    cancel() {
      cancelled = true;
    },
  });
  assert.equal(await collect(stream), 'answer');
  assert.equal(cancelled, true);
  assert.equal(stream.locked, false);
});

test('propagates read failures and releases the reader', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.error(new Error('Connection lost'));
    },
  });
  await assert.rejects(collect(stream), /Connection lost/);
  assert.equal(stream.locked, false);
});

test('reports only whitelisted live phases without rendering progress or reasoning data as answer text', async () => {
    const phases = [];
    const text = 'event: status\ndata: {"phase":"retrieving"}\n\n' +
      'event: status\ndata: {"phase":"waiting"}\n\n' +
      'event: reasoning\ndata: private reasoning must not render\n\n' +
      'event: status\ndata: {"phase":"made_up_phase"}\n\n' +
      'event: status\ndata: {"phase":"responding"}\n\n' +
      'data: Final answer\n\ndata: [DONE]\n\n';
    const bytes = new TextEncoder().encode(text);
    let answer = '';
    for await (const chunk of readChatStream(streamOf(...Array.from(bytes, byte => Uint8Array.of(byte))), { onStatus: phase => phases.push(phase) })) answer += chunk;
    assert.equal(answer, 'Final answer');
    assert.deepEqual(phases, ['retrieving', 'waiting', 'responding']);
});

test('turns coded pipeline errors into fixed messages instead of displaying upstream details', async () => {
    await assert.rejects(collect(streamOf('event: error\ndata: {"code":"retrieval_unavailable","message":"private SDK details"}\n\n')),
      error => /Reference retrieval is unavailable/.test(error.message) && !error.message.includes('private'));
    await assert.rejects(collect(streamOf('event: error\ndata: {"code":"unknown","message":"private SDK details"}\n\n')),
      error => /model could not finish/.test(error.message) && !error.message.includes('private'));
});

test('required completion reports a truncated grounded answer instead of silently completing', async () => {
  async function consume() { for await (const chunk of readChatStream(streamOf('data: partial\n\n'), { requireDone: true })) assert.equal(chunk, 'partial'); }
  await assert.rejects(consume(), /could not finish/);
});
