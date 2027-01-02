export const CHAT_PHASE_LABELS = {
  connecting: 'Connecting...',
  uploading: 'Uploading attachment...',
  processing_attachment: 'Reading attachment...',
  retrieving: 'Retrieving information...',
  sending: 'Sending to model...',
  waiting: 'Waiting for model response...',
  responding: 'Responding...',
} as const;
export type ChatPhase = keyof typeof CHAT_PHASE_LABELS;
export interface ChatStreamMeta {
  intent?: string;
  mode?: 'patch' | 'finish' | 'discovery' | 'pivot' | 'plain';
  canvasScope?: 'no_canvas' | 'selected_focus' | 'canvas_relevant' | 'unrelated_new_domain';
  pivotTopic?: string;
  currentCanvasName?: string;
  currentNodeCount?: number;
}
const CHAT_ERRORS = {
  retrieval_unavailable: 'Reference retrieval is unavailable. Please try again.',
  inference_failed: 'The model could not finish the answer. Please try again.',
  attachment_failed: 'The attachment could not be processed. Use a supported image or PDF of up to four pages.',
};
export class ChatStreamError extends Error {
  constructor(code: keyof typeof CHAT_ERRORS = 'inference_failed') { super(CHAT_ERRORS[code]); this.name = 'ChatStreamError'; }
}

export async function* readChatStream(
  stream: ReadableStream<Uint8Array>,
  options: {
    onStatus?: (phase: ChatPhase) => void;
    onMeta?: (meta: ChatStreamMeta) => void;
    requireDone?: boolean;
  } = {},
): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let dataLines: string[] = [];
  let finished = false;
  let eventName = 'message';

  function* consumeLines(flush = false): Generator<string> {
    // Defer a trailing CR because the next chunk may complete a CRLF.
    const trailingCR = !flush && buffer.endsWith('\r') ? '\r' : '';
    const lines = (trailingCR ? buffer.slice(0, -1) : buffer).split(/\r\n|\r|\n/);
    buffer = (lines.pop() ?? '') + trailingCR;
    if (flush) {
      lines.push(buffer, '');
      buffer = '';
    }

    for (const line of lines) {
      if (line === '') {
        const event = eventName;
        eventName = 'message';
        if (dataLines.length === 0) continue;
        const content = dataLines.join('\n');
        dataLines = [];
        if (event === 'status') {
          let value: unknown;
          try { value = JSON.parse(content); } catch { continue; }
          if (value && typeof value === 'object' && 'phase' in value && typeof value.phase === 'string' &&
              Object.hasOwn(CHAT_PHASE_LABELS, value.phase)) options.onStatus?.(value.phase as ChatPhase);
          continue;
        }
        if (event === 'meta') {
          let value: unknown;
          try { value = JSON.parse(content); } catch { continue; }
          if (value && typeof value === 'object') {
            options.onMeta?.(value as ChatStreamMeta);
          }
          continue;
        }
        if (event === 'error') {
          let value: unknown;
          try { value = JSON.parse(content); } catch { throw new ChatStreamError(); }
          const code = value && typeof value === 'object' && 'code' in value && typeof value.code === 'string' &&
            Object.hasOwn(CHAT_ERRORS, value.code) ? value.code as keyof typeof CHAT_ERRORS : 'inference_failed';
          throw new ChatStreamError(code);
        }
        if (event !== 'message') continue;
        if (content === '[DONE]') {
          finished = true;
          return;
        }
        yield content;
      } else if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line === 'data' || line.startsWith('data:')) {
        const content = line.slice(5);
        dataLines.push(content.startsWith(' ') ? content.slice(1) : content);
      }
    }
  }

  try {
    while (!finished) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        yield* consumeLines(true);
        if (options.requireDone && !finished) throw new ChatStreamError();
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      yield* consumeLines();
    }
  } finally {
    try {
      if (finished) await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
}
