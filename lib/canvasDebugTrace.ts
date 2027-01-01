export type DebugEventSource = 'canvas' | 'load' | 'save' | 'generation' | 'chat';

export interface CanvasDebugEventInput {
  source: DebugEventSource;
  phase: string;
  status?: 'ok' | 'warn' | 'error' | 'info';
  httpStatus?: number;
  durationMs?: number;
  designId?: string;
  runId?: string;
  route?: string;
  detail?: string;
}

export interface CanvasDebugEvent extends CanvasDebugEventInput {
  id: number;
  ts: string;
}

const MAX_DEBUG_EVENTS = 40;
const MAX_STRING_LENGTH = 160;
const REDACT_PATTERN =
  /(bearer\s+[a-z0-9._-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}|sk-[a-zA-Z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[a-zA-Z0-9]{20,})/gi;

let debugEventSeq = 0;
let debugEvents: CanvasDebugEvent[] = [];
const debugListeners = new Set<() => void>();

function sanitizeShortString(value: unknown, maxLen = MAX_STRING_LENGTH): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const redacted = trimmed.replace(REDACT_PATTERN, '[REDACTED]');
  return redacted.length > maxLen ? `${redacted.slice(0, maxLen - 1)}…` : redacted;
}

function sanitizePositiveNumber(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return undefined;
  return Math.round(value);
}

/**
 * Records a strictly allowlisted, secret-free diagnostic event in the in-memory ring buffer.
 * Zero runtime dependencies so callers never pull in debug UI or WebMCP bridge bundles.
 */
export function recordCanvasDebugEvent(input: CanvasDebugEventInput): CanvasDebugEvent {
  const safeStatus =
    input.status === 'ok' || input.status === 'warn' || input.status === 'error' || input.status === 'info'
      ? input.status
      : 'info';

  const entry: CanvasDebugEvent = {
    id: ++debugEventSeq,
    ts: new Date().toISOString(),
    source: input.source,
    phase: sanitizeShortString(input.phase, 64) || 'event',
    status: safeStatus,
    ...(sanitizePositiveNumber(input.httpStatus) !== undefined
      ? { httpStatus: sanitizePositiveNumber(input.httpStatus) }
      : {}),
    ...(sanitizePositiveNumber(input.durationMs) !== undefined
      ? { durationMs: sanitizePositiveNumber(input.durationMs) }
      : {}),
    ...(sanitizeShortString(input.designId, 64) ? { designId: sanitizeShortString(input.designId, 64) } : {}),
    ...(sanitizeShortString(input.runId, 64) ? { runId: sanitizeShortString(input.runId, 64) } : {}),
    ...(sanitizeShortString(input.route, 64) ? { route: sanitizeShortString(input.route, 64) } : {}),
    ...(sanitizeShortString(input.detail, MAX_STRING_LENGTH)
      ? { detail: sanitizeShortString(input.detail, MAX_STRING_LENGTH) }
      : {}),
  };

  debugEvents = [...debugEvents, entry].slice(-MAX_DEBUG_EVENTS);
  for (const listener of debugListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
  return entry;
}

export function getCanvasDebugEvents(source?: DebugEventSource): CanvasDebugEvent[] {
  if (!source) return [...debugEvents];
  return debugEvents.filter((e) => e.source === source);
}

export function clearCanvasDebugEvents(): void {
  debugEvents = [];
  for (const listener of debugListeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

export function subscribeCanvasDebugEvents(listener: () => void): () => void {
  debugListeners.add(listener);
  return () => {
    debugListeners.delete(listener);
  };
}
