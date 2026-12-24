import { MAX_CHAT_ATTACHMENT_BYTES, MAX_ATTACHMENT_PROMPT_LENGTH, validateChatAttachment } from '../../../../lib/chatAttachments';
import { isChatHistory } from '../../../../lib/chatHistory';

export const runtime = 'nodejs';
export const maxDuration = 180;
const MAX_REQUEST_BYTES = MAX_CHAT_ATTACHMENT_BYTES + 64 * 1024;

function error(message: string, status: number) {
  return Response.json({ message }, { status });
}

export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      if (new URL(origin).host !== request.headers.get('host')) {
        return error('Cross-origin uploads are not allowed.', 403);
      }
    } catch {
      return error('Invalid upload origin.', 400);
    }
  }
  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().startsWith('multipart/form-data;')) {
    return error('Send the attachment as multipart form data.', 400);
  }
  if (Number(request.headers.get('content-length')) > MAX_REQUEST_BYTES) {
    return error('The upload exceeds the 10 MiB file limit.', 413);
  }
  if (!request.body) return error('Choose an image or PDF.', 400);
  let form: FormData;
  try {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > MAX_REQUEST_BYTES) {
          await reader.cancel();
          return error('The upload exceeds the 10 MiB file limit.', 413);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    form = await new Response(bytes, { headers: { 'Content-Type': contentType } }).formData();
  } catch {
    console.warn('Invalid attachment upload');
    return error('The upload could not be read. Choose the file again.', 400);
  }
  const file = form.get('file');
  const prompt = form.get('prompt');
  if (!(file instanceof File) || form.getAll('file').length !== 1 ||
      Array.from(form.keys()).some((key) => key !== 'file' && key !== 'prompt' && key !== 'history')) {
    return error('Choose exactly one image or PDF.', 400);
  }
  const validationError = validateChatAttachment(file);
  if (validationError) return error(validationError, 400);
  if (typeof prompt !== 'string' || !prompt.trim() ||
      prompt.trim().length > MAX_ATTACHMENT_PROMPT_LENGTH || form.getAll('prompt').length !== 1) {
    return error('Enter a question of 1-2,000 characters.', 400);
  }
  form.set('prompt', prompt.trim());
  if (form.getAll('history').length > 1) return error('Send only one conversation history.', 400);
  const rawHistory = form.get('history');
  let history: unknown = [];
  if (rawHistory !== null) {
    if (typeof rawHistory !== 'string' || new TextEncoder().encode(rawHistory).length > 32_000) {
      return error('Conversation history is too large.', 400);
    }
    try {
      history = JSON.parse(rawHistory);
    } catch {
      return error('Conversation history must be a valid JSON array.', 400);
    }
  }
  if (!isChatHistory(history)) return error('Invalid conversation history.', 400);
  form.set('history', JSON.stringify(history));
  try {
    const authorization = request.headers.get('authorization');
    const wantsProgress = request.headers.get('accept')?.includes('text/event-stream');
    const response = await fetch(
      `${process.env.LLM_SERVICE_URL || 'http://localhost:3002'}/api/v1/llm/attachment-answer`,
      {
        method: 'POST',
        body: form,
        headers: { ...(authorization ? { Authorization: authorization } : {}), ...(wantsProgress ? { Accept: 'text/event-stream' } : {}) },
        signal: AbortSignal.timeout(170_000),
        cache: 'no-store',
      },
    );
    if (response.ok && wantsProgress && response.headers.get('content-type')?.includes('text/event-stream') && response.body) {
      return new Response(response.body, { headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      } });
    }
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    const headers = new Headers();
    const retryAfter = response.headers.get('retry-after');
    if (retryAfter) headers.set('Retry-After', retryAfter);
    if (!response.ok) {
      const message = payload && typeof payload === 'object' && 'message' in payload &&
        typeof payload.message === 'string'
        ? payload.message
        : 'The attachment could not be processed. Please try again.';
      return Response.json({ message }, { status: response.status, headers });
    }
    if (!payload || typeof payload !== 'object' || !('response' in payload) ||
        typeof payload.response !== 'string' || !payload.response.trim()) {
      return error('The model returned an invalid answer.', 502);
    }
    return Response.json({ response: payload.response });
  } catch {
    console.error('Attachment service request failed');
    return error('Attachment processing is unavailable. Please try again.', 502);
  }
}
