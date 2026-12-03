import { isGenerateDesignRequest } from '../../../lib/designGeneration';

export const runtime = 'nodejs';
export const maxDuration = 600;
const MAX_REQUEST_BYTES = 128 * 1024;
const error = (message: string, status: number) => Response.json({ message }, { status });

export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get('origin');
  const requestUrl = new URL(request.url);
  const host = request.headers.get('host') || requestUrl.host;
  const protocol = request.headers.get('x-forwarded-proto')?.split(',')[0].trim() || requestUrl.protocol.slice(0, -1);
  if (origin && origin !== `${protocol}://${host}`) return error('Cross-origin generation is not allowed.', 403);
  const authorization = request.headers.get('authorization');
  if (!authorization || !/^Bearer [^\s]+$/i.test(authorization)) return error('Sign in to generate a saved draft.', 401);
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return error('Send a JSON design request.', 415);
  }
  if (Number(request.headers.get('content-length')) > MAX_REQUEST_BYTES) return error('The design request is too large.', 413);
  let body: unknown;
  if (request.signal.aborted) return error('Generation was cancelled.', 499);
  if (!request.body) return error('Enter a design request.', 400);
  const bodyReader = request.body.getReader();
  const cancelBody = () => { void bodyReader.cancel().catch(() => {}); };
  request.signal.addEventListener('abort', cancelBody, { once: true });
  try {
    const decoder = new TextDecoder();
    let text = '';
    let length = 0;
    while (true) {
      const { value, done } = await bodyReader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_REQUEST_BYTES) {
        await bodyReader.cancel();
        return error('The design request is too large.', 413);
      }
      text += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(text + decoder.decode());
  } catch {
    return error('Invalid design request.', request.signal.aborted ? 499 : 400);
  } finally {
    request.signal.removeEventListener('abort', cancelBody);
    bodyReader.releaseLock();
  }
  if (!isGenerateDesignRequest(body)) return error('Invalid design request or conversation bounds.', 400);
  let endpoint: URL;
  try {
    // This server-only deployment setting is the sole authority for the upstream.
    const base = new URL(process.env.LLM_SERVICE_URL || '');
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
      return error('Design generation is not configured.', 503);
    }
    endpoint = new URL(`${base.pathname.replace(/\/$/, '')}/api/v1/agent/generate-design/stream`, base);
  } catch { return error('Design generation is not configured.', 503); }

  const upstreamAbort = new AbortController();
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let closed = false;
  let downstream: ReadableStreamDefaultController<Uint8Array> | undefined;
  const cleanup = () => request.signal.removeEventListener('abort', disconnect);
  const cancelUpstream = () => {
    upstreamAbort.abort();
    if (reader) {
      const activeReader = reader;
      void activeReader.cancel().catch(() => {}).then(() => {
        try { activeReader.releaseLock(); } catch { /* A pending read still owns the lock. */ }
      });
    }
  };
  const disconnect = () => {
    if (closed) return;
    closed = true;
    cancelUpstream();
    cleanup();
    downstream?.error(new Error('Generation connection closed.'));
  };
  request.signal.addEventListener('abort', disconnect, { once: true });
  if (request.signal.aborted) {
    disconnect();
    return error('Generation was cancelled.', 499);
  }
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { Authorization: authorization, 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      signal: upstreamAbort.signal,
    });
    if (closed || request.signal.aborted) {
      await response.body?.cancel();
      cleanup();
      return error('Generation was cancelled.', 499);
    }
    if (!response.ok) {
      await response.body?.cancel();
      cancelUpstream();
      cleanup();
      const status = [400, 401, 403, 404, 409, 413, 422, 429, 503, 504].includes(response.status) ? response.status : 502;
      return error('Design generation could not be started.', status);
    }
    if (!response.body || !response.headers.get('content-type')?.toLowerCase().includes('text/event-stream')) {
      await response.body?.cancel();
      cancelUpstream();
      cleanup();
      return error('Design generation returned an invalid stream.', 502);
    }
    reader = response.body.getReader();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { downstream = controller; },
      async pull(controller) {
        try {
          const { value, done } = await reader!.read();
          if (closed) return;
          if (done) {
            closed = true;
            cleanup();
            reader!.releaseLock();
            controller.close();
          } else controller.enqueue(value);
        } catch {
          if (closed) return;
          closed = true;
          cancelUpstream();
          cleanup();
          controller.error(new Error('Generation connection interrupted.'));
        }
      },
      cancel() {
        if (closed) return;
        closed = true;
        cancelUpstream();
        cleanup();
      },
    });
    return new Response(stream, {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' },
    });
  } catch {
    cancelUpstream();
    cleanup();
    return error(request.signal.aborted ? 'Generation was cancelled.' : 'Design generation is unavailable.', request.signal.aborted ? 499 : 502);
  }
}
