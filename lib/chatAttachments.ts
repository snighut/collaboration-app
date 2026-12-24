import type { ChatHistoryMessage } from './chatHistory';
import { readChatStream, type ChatPhase } from './chatStream';

export const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENT_PROMPT_LENGTH = 2000;
export const CHAT_ATTACHMENT_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];

export function validateChatAttachment(file: Pick<File, 'size' | 'type'>): string | null {
  if (!CHAT_ATTACHMENT_TYPES.includes(file.type)) {
    return 'Choose a PNG, JPEG, WebP image or PDF.';
  }
  if (file.size === 0 || file.size > MAX_CHAT_ATTACHMENT_BYTES) {
    return 'Choose a non-empty file up to 10 MiB.';
  }
  return null;
}

export function validateChatAttachmentSelection(files: readonly Pick<File, 'size' | 'type'>[]): string | null {
  if (files.length !== 1) return 'Choose exactly one image or PDF.';
  return validateChatAttachment(files[0]);
}

export async function answerChatAttachment(prompt: string, file: File, accessToken?: string, history: ChatHistoryMessage[] = [], options: { onStatus?: (phase: ChatPhase) => void } = {}): Promise<string> {
  const validationError = validateChatAttachment(file);
  if (validationError) throw new Error(validationError);
  if (!prompt.trim() || prompt.trim().length > MAX_ATTACHMENT_PROMPT_LENGTH) {
    throw new Error('Enter a question of 1-2,000 characters.');
  }
  const form = new FormData();
  form.set('prompt', prompt.trim());
  form.set('file', file);
  form.set('history', JSON.stringify(history));
  const response = await fetch('/api/chat/attachment', {
    method: 'POST',
    body: form,
    headers: { Accept: 'text/event-stream', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    signal: AbortSignal.timeout(180_000),
  });
  if (response.ok && response.headers.get('content-type')?.includes('text/event-stream') && response.body) {
    let answer = '';
    for await (const chunk of readChatStream(response.body, { ...options, requireDone: true })) answer += chunk;
    if (!answer.trim()) throw new Error('The model returned an empty answer.');
    return answer;
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    if (response.status === 413) {
      throw new Error('The upload exceeds the 10 MiB file limit.');
    }
    if (response.status === 429) {
      throw new Error('Anonymous chat limit reached. Please try again in a minute.');
    }
    const message = payload && typeof payload === 'object' && 'message' in payload &&
      typeof payload.message === 'string'
      ? payload.message
      : 'The attachment could not be processed. Please try again.';
    throw new Error(message);
  }
  if (!payload || typeof payload !== 'object' || !('response' in payload) ||
      typeof payload.response !== 'string' || !payload.response.trim()) {
    throw new Error('The model returned an invalid answer.');
  }
  return payload.response;
}
