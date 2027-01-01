import type { ChatHistoryMessage } from './chatHistory';

export interface GenerateDesignOptions {
  enableRagContext?: boolean;
  enableValidationLoop?: boolean;
  validationThreshold?: number;
  maxRefinementCycles?: number;
  maxIterations?: number;
}

export const DEFAULT_GENERATION_OPTIONS: GenerateDesignOptions = {
  enableRagContext: true,
  enableValidationLoop: true,
  validationThreshold: 85,
  maxRefinementCycles: 1,
  maxIterations: 4,
};

export interface GenerateDesignRequest {
  query: string;
  history?: ChatHistoryMessage[];
  designId?: string;
  options?: GenerateDesignOptions;
}

export interface SavedDesignDraft {
  designId: string;
  name: string;
  componentsCount: number;
  connectionsCount: number;
}

export interface DesignGenerationProgress {
  phase: 'preparing' | 'planning' | 'designing' | 'validating' | 'refining' | 'saving';
  runId?: string;
  attempt?: number;
  totalAttempts?: number;
  score?: number;
}

export interface DesignGenerationResult {
  designId: string;
  name: string;
  message: string;
  status: 'validated' | 'draft';
  reasoning?: string[];
  metadata: {
    componentsCount: number;
    connectionsCount: number;
    processingTimeMs?: number;
    validationThreshold: number;
    thresholdMet: boolean;
    retrieval?: {
      corpusVersion: string;
      strategy: string;
      citations: Array<{ id: string; patternId: string; title: string; url: string; section: string }>;
      gaps: string[];
    };
  };
  validationDetails: {
    score: number;
    passed: boolean;
    missingRequirements: string[];
    gaps: string[];
    recommendations: string[];
    attempts?: unknown[];
  };
}

type GenerationEvent =
  | { type: 'progress'; data: DesignGenerationProgress }
  | { type: 'draft'; data: SavedDesignDraft }
  | { type: 'complete'; data: DesignGenerationResult };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isScore = (value: unknown): value is number => isNumber(value) && value >= 0 && value <= 100;
const isCount = (value: unknown): value is number => isNumber(value) && Number.isInteger(value) && value >= 0;
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string');
function isRetrieval(value: unknown): boolean {
  if (!isRecord(value) || typeof value.corpusVersion !== 'string' || typeof value.strategy !== 'string' ||
      !isStrings(value.gaps) || !Array.isArray(value.citations) || value.citations.length > 8) return false;
  return value.citations.every(citation => {
    if (!isRecord(citation) || !['id', 'patternId', 'title', 'url', 'section'].every(key => typeof citation[key] === 'string')) return false;
    try { return new URL(String(citation.url)).protocol === 'https:'; } catch { return false; }
  });
}
export const isDesignId = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const isGenerationRunId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);

export function isSavedDesignDraft(value: unknown): value is SavedDesignDraft {
  return isRecord(value) && isDesignId(value.designId) && typeof value.name === 'string' &&
    Boolean(value.name.trim()) && isCount(value.componentsCount) && isCount(value.connectionsCount);
}

export function isGenerationResult(value: unknown): value is DesignGenerationResult {
  if (!isRecord(value) || !isDesignId(value.designId) ||
      typeof value.name !== 'string' || !value.name.trim()) return false;
  const { metadata, validationDetails: validation } = value;
  return (value.status === 'validated' || value.status === 'draft') &&
    typeof value.message === 'string' && (value.reasoning === undefined || isStrings(value.reasoning)) &&
    isRecord(metadata) && isCount(metadata.componentsCount) && isCount(metadata.connectionsCount) &&
    isScore(metadata.validationThreshold) && typeof metadata.thresholdMet === 'boolean' &&
    (metadata.retrieval === undefined || isRetrieval(metadata.retrieval)) &&
    (metadata.processingTimeMs === undefined || (isNumber(metadata.processingTimeMs) && metadata.processingTimeMs >= 0)) &&
    isRecord(validation) && isScore(validation.score) && typeof validation.passed === 'boolean' &&
    isStrings(validation.missingRequirements) && isStrings(validation.gaps) &&
    isStrings(validation.recommendations) && (validation.attempts === undefined || Array.isArray(validation.attempts));
}

export function generationMeetsQuality(result: DesignGenerationResult): boolean {
  const validation = result.validationDetails;
  return result.status === 'validated' && validation.passed && result.metadata.thresholdMet &&
    validation.score >= result.metadata.validationThreshold &&
    validation.missingRequirements.length === 0 && validation.gaps.length === 0;
}

export function prepareDesignHistory(history: readonly ChatHistoryMessage[]) {
  let length = 0;
  let start = history.length;
  while (start > 0 && history.length - start < 12) {
    const message = history[start - 1];
    if (!message.content.trim() || message.content.length > 4000 || length + message.content.length > 16000) break;
    length += message.content.length;
    start -= 1;
  }
  return { history: history.slice(start), droppedMessages: start };
}

export function isGenerateDesignRequest(value: unknown): value is GenerateDesignRequest {
  if (!isRecord(value) || Object.keys(value).some(key => !['query', 'history', 'designId', 'options'].includes(key)) ||
      typeof value.query !== 'string' || !value.query.trim() || value.query.length > 2000 ||
      (value.designId !== undefined && !isDesignId(value.designId))) return false;
  if (value.history !== undefined) {
    if (!Array.isArray(value.history) || value.history.length > 12) return false;
    let length = 0;
    for (const message of value.history) {
      if (!isRecord(message) || Object.keys(message).some(key => key !== 'role' && key !== 'content') ||
          !['user', 'assistant'].includes(String(message.role)) || typeof message.content !== 'string' ||
          !message.content.trim() || message.content.length > 4000) return false;
      length += message.content.length;
    }
    if (length > 16000) return false;
  }
  if (value.options !== undefined) {
    if (!isRecord(value.options)) return false;
    for (const [key, option] of Object.entries(value.options)) {
      if (key === 'enableRagContext' || key === 'enableValidationLoop') {
        if (typeof option !== 'boolean') return false;
      } else if (key === 'validationThreshold') {
        if (!isScore(option)) return false;
      } else if (key === 'maxRefinementCycles') {
        if (!isCount(option) || option > 5) return false;
      } else if (key === 'maxIterations') {
        if (!isCount(option) || option < 1 || option > 20) return false;
      } else return false;
    }
  }
  return true;
}

export class DesignGenerationError extends Error {
  constructor(
    message: string,
    public readonly code: 'generation_failed' | 'generation_cancelled' = 'generation_failed',
    public readonly designId?: string,
  ) {
    super(message);
    this.name = 'DesignGenerationError';
  }
}

function stopped() {
  return new DesignGenerationError('Generation stopped by you. Any saved draft remains available.', 'generation_cancelled');
}

export async function* readDesignGenerationStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<GenerationEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = '';
  let data: string[] = [];
  let eventLength = 0;
  let complete = false;
  const abort = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', abort, { once: true });

  function parseEvent(): GenerationEvent | undefined {
    const text = data.join('\n');
    const type = event;
    event = '';
    data = [];
    eventLength = 0;
    if (!text || !['progress', 'draft', 'complete', 'error'].includes(type)) return;
    let payload: unknown;
    try { payload = JSON.parse(text); } catch { throw new DesignGenerationError('The generation stream contained invalid data.'); }
    if (type === 'error') {
      if (!isRecord(payload) || !['generation_failed', 'generation_cancelled'].includes(String(payload.code))) {
        throw new DesignGenerationError('The generation stream contained an invalid error.');
      }
      const cancelled = payload.code === 'generation_cancelled';
      throw new DesignGenerationError(
        cancelled ? 'Generation was stopped. Any saved draft remains available.' : 'Generation failed. Any saved draft remains available for review.',
        cancelled ? 'generation_cancelled' : 'generation_failed',
        isDesignId(payload.designId) ? payload.designId : undefined,
      );
    }
    if (type === 'draft' && isSavedDesignDraft(payload)) return { type, data: payload };
    if (type === 'complete' && isGenerationResult(payload)) return { type, data: payload };
    if (type === 'progress' && isRecord(payload) &&
        ['preparing', 'planning', 'designing', 'validating', 'refining', 'saving'].includes(String(payload.phase)) &&
        (payload.runId === undefined || isGenerationRunId(payload.runId)) &&
        (payload.attempt === undefined || isCount(payload.attempt)) &&
        (payload.totalAttempts === undefined || isCount(payload.totalAttempts)) &&
        (payload.score === undefined || isScore(payload.score))) {
      return { type, data: payload as unknown as DesignGenerationProgress };
    }
    throw new DesignGenerationError('The generation stream contained an invalid event.');
  }

  try {
    if (signal?.aborted) throw stopped();
    while (true) {
      const { value, done } = await reader.read();
      if (signal?.aborted) throw stopped();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      while (true) {
        if (signal?.aborted) throw stopped();
        const index = buffer.search(/[\r\n]/);
        if (index < 0 || (!done && index === buffer.length - 1 && buffer[index] === '\r')) break;
        const line = buffer.slice(0, index);
        const width = buffer[index] === '\r' && buffer[index + 1] === '\n' ? 2 : 1;
        buffer = buffer.slice(index + width);
        eventLength += line.length;
        if (eventLength > 1_000_000) throw new DesignGenerationError('The generation event was too large.');
        if (!line) {
          const parsed = parseEvent();
          if (parsed) {
            if (parsed.type === 'complete') complete = true;
            yield parsed;
            if (complete) return;
          }
        } else if (line.startsWith('event:')) {
          event = line.slice(6).trim();
        } else if (line === 'data' || line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''));
        }
      }
      if (buffer.length + eventLength > 1_000_000) throw new DesignGenerationError('The generation event was too large.');
      // SSE frames must end with a blank line. EOF never promotes a partial result to success.
      if (done) throw new DesignGenerationError('Generation ended before confirmation. Any saved draft is available for review; try again for a validated result.');
    }
  } catch (error) {
    if (signal?.aborted) throw stopped();
    if (error instanceof DesignGenerationError) throw error;
    throw new DesignGenerationError('The generation connection was interrupted. Any saved draft remains available.');
  } finally {
    signal?.removeEventListener('abort', abort);
    try { await reader.cancel(); } catch { /* The upstream may already have disconnected. */ }
    reader.releaseLock();
  }
}

export async function generateDesignStream(
  request: GenerateDesignRequest,
  accessToken: string,
  handlers: {
    signal?: AbortSignal;
    onProgress?: (progress: DesignGenerationProgress) => void;
    onDraft?: (draft: SavedDesignDraft) => void;
  } = {},
): Promise<DesignGenerationResult> {
  if (!accessToken) throw new DesignGenerationError('Sign in to generate a saved draft.');
  if (!isGenerateDesignRequest(request)) throw new DesignGenerationError('Enter a design request of 1–2,000 characters with valid conversation context.');
  try {
    const response = await fetch('/api/design-generation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(request),
      signal: handlers.signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      await response.body?.cancel();
      const message = response.status === 401 || response.status === 403
        ? 'Sign in again to generate a saved draft.'
        : response.status === 429 ? 'Generation is busy. Please try again later.'
          : 'Design generation is unavailable. Please try again.';
      throw new DesignGenerationError(message);
    }
    if (!response.body || !response.headers.get('content-type')?.toLowerCase().includes('text/event-stream')) {
      await response.body?.cancel();
      throw new DesignGenerationError('The generation service did not return a stream.');
    }
    for await (const event of readDesignGenerationStream(response.body, handlers.signal)) {
      if (event.type === 'progress') handlers.onProgress?.(event.data);
      if (event.type === 'draft') handlers.onDraft?.(event.data);
      if (event.type === 'complete') return event.data;
    }
    throw new DesignGenerationError('Generation ended without a confirmed result.');
  } catch (error) {
    if (handlers.signal?.aborted) throw stopped();
    if (error instanceof DesignGenerationError) throw error;
    throw new DesignGenerationError('The generation connection failed. Any saved draft remains available.');
  }
}

export async function cancelDesignGeneration(runId: string, accessToken: string, signal?: AbortSignal): Promise<void> {
  if (!accessToken) throw new DesignGenerationError('Sign in again to stop generation.');
  if (!isGenerationRunId(runId)) throw new DesignGenerationError('The generation run could not be identified.');
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, 15_000);
  try {
    const response = await fetch(`/api/design-generation/runs/${encodeURIComponent(runId)}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new DesignGenerationError(response.status === 401 || response.status === 403
        ? 'Sign in again to stop generation. The original generation is still being monitored.'
        : 'Could not confirm the stop request. Still monitoring generation; try Stop again.');
    }
    const payload: unknown = await response.json();
    if (!isRecord(payload) || payload.cancelled !== true) throw new Error('Invalid acknowledgement');
  } catch (error) {
    if (error instanceof DesignGenerationError) throw error;
    throw new DesignGenerationError('Could not confirm the stop request. Still monitoring generation; try Stop again.');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export type GenerationStopState = 'idle' | 'queued' | 'requesting' | 'stopping';

export function createDesignGenerationCancellation(
  accessToken: string,
  handlers: {
    signal?: AbortSignal;
    onStateChange?: (state: GenerationStopState) => void;
    onError?: (message: string) => void;
  } = {},
) {
  let runId: string | undefined;
  let requested = false;
  let acknowledged = false;
  let inFlight = false;
  let finished = false;
  const controller = new AbortController();
  const abort = () => controller.abort();
  handlers.signal?.addEventListener('abort', abort, { once: true });
  if (handlers.signal?.aborted) controller.abort();
  const send = () => {
    if (!requested || !runId || inFlight || acknowledged || finished || controller.signal.aborted) return;
    inFlight = true;
    handlers.onStateChange?.('requesting');
    void cancelDesignGeneration(runId, accessToken, controller.signal).then(() => {
      if (finished || controller.signal.aborted) return;
      acknowledged = true;
      handlers.onStateChange?.('stopping');
    }, error => {
      if (finished || controller.signal.aborted) return;
      requested = false;
      handlers.onStateChange?.('idle');
      handlers.onError?.(error instanceof DesignGenerationError ? error.message
        : 'Could not confirm the stop request. Still monitoring generation; try Stop again.');
    }).finally(() => {
      inFlight = false;
      send();
    });
  };
  return {
    requestStop() {
      if (requested || finished || controller.signal.aborted) return;
      requested = true;
      handlers.onStateChange?.('queued');
      send();
    },
    onProgress(progress: DesignGenerationProgress) {
      if (!runId && isGenerationRunId(progress.runId)) runId = progress.runId;
      send();
    },
    isStopRequested: () => requested,
    finish() {
      finished = true;
      controller.abort();
      handlers.signal?.removeEventListener('abort', abort);
    },
  };
}

export function recoverSavedDraft(storage: Pick<Storage, 'getItem'>, owner: string): SavedDesignDraft | null {
  try {
    const value: unknown = JSON.parse(storage.getItem(`design-generation-draft:${owner}`) || 'null');
    return isSavedDesignDraft(value) ? value : null;
  } catch { return null; }
}

export function persistSavedDraft(storage: Pick<Storage, 'setItem'>, owner: string, draft: SavedDesignDraft) {
  try {
    storage.setItem(`design-generation-draft:${owner}`, JSON.stringify({
      designId: draft.designId, name: draft.name,
      componentsCount: draft.componentsCount, connectionsCount: draft.connectionsCount,
    }));
  } catch { /* Recovery links still work in memory when browser storage is unavailable. */ }
}

export function clearSavedDraft(storage: Pick<Storage, 'removeItem'>, owner: string) {
  try {
    storage.removeItem(`design-generation-draft:${owner}`);
  } catch { /* Ignore storage errors. */ }
}
