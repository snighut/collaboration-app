import type { AssetType, CanvasObject } from '../types';
import { ARCHITECTURE_COMPONENTS } from '../constants';

export interface SelectedCanvasConnection {
  from: string;
  to: string;
  fromDisplayName?: string;
  toDisplayName?: string;
  label?: string;
  connectionType?: string;
}

export interface SelectedCanvasFlow {
  name: string;
  nodeNames: string[];
  steps: SelectedCanvasConnection[];
  invariant?: string;
  enforcement?: string;
  recovery?: string;
}

export interface LiveCanvasContext {
  name?: string;
  nodes: Array<{
    name: string;
    displayName?: string;
    type: string;
    purpose?: string;
  }>;
  connections: Array<{
    from: string;
    to: string;
    label?: string;
    connectionType?: string;
  }>;
  selectedNodeName?: string;
  selectedConnection?: SelectedCanvasConnection;
  selectedFlow?: SelectedCanvasFlow;
}

export interface CanvasPatchNode {
  name: string;
  displayName: string;
  type: AssetType;
  purpose?: string;
  pros?: string[];
  cons?: string[];
  costNote?: string;
  latencyNote?: string;
}

export interface CanvasPatchConnection {
  from: string;
  to: string;
  label: string;
  connectionType: 'synchronous_call' | 'asynchronous_call' | 'event_flow' | 'bidirectional';
}

export interface CanvasPatchRemoveConnection {
  from: string;
  to: string;
}

export interface CanvasPatchProposal {
  summary: string;
  addNodes: CanvasPatchNode[];
  addConnections: CanvasPatchConnection[];
  removeNodes?: string[];
  removeConnections?: CanvasPatchRemoveConnection[];
}

export interface ParsedCoBuildReply {
  displayText: string;
  patch: CanvasPatchProposal | null;
  hasPendingPatchFence: boolean;
}

const VALID_ARCH_TYPES = new Set<string>(Object.keys(ARCHITECTURE_COMPONENTS));
const VALID_CONN_TYPES = new Set<CanvasPatchConnection['connectionType']>([
  'synchronous_call',
  'asynchronous_call',
  'event_flow',
  'bidirectional',
]);

function cleanShortString(value: unknown, maxLen: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
}

function cleanStringList(value: unknown, maxItems = 4, maxLen = 180): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .map((v) => cleanShortString(v, maxLen))
    .filter((v): v is string => Boolean(v))
    .slice(0, maxItems);
  return items.length > 0 ? items : undefined;
}

function sanitizeNodeName(raw: unknown, fallbackIndex: number): string {
  const s = typeof raw === 'string' ? raw.trim().replace(/[^a-zA-Z0-9_-]/g, '') : '';
  return s ? s.slice(0, 60) : `Component${fallbackIndex + 1}`;
}

function normalizeAssetType(raw: unknown): AssetType {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (VALID_ARCH_TYPES.has(s)) return s as AssetType;
  if (s.includes('gateway') || s.includes('envoy') || s.includes('kong')) return 'api-gateway';
  if (s.includes('redis') || s.includes('memcached') || s.includes('cache')) return 'cache';
  if (s.includes('db') || s.includes('postgres') || s.includes('dynamo') || s.includes('sql')) return 'database';
  if (s.includes('kafka') || s.includes('sqs') || s.includes('rabbit') || s.includes('queue')) return 'message-queue';
  if (s.includes('lb') || s.includes('balancer')) return 'load-balancer';
  if (s.includes('s3') || s.includes('r2') || s.includes('blob') || s.includes('storage')) return 'storage';
  if (s.includes('cdn') || s.includes('cloudfront') || s.includes('cloudflare')) return 'cdn';
  if (s.includes('web') || s.includes('browser') || s.includes('frontend')) return 'web-app';
  if (s.includes('mobile') || s.includes('ios') || s.includes('android')) return 'mobile-app';
  if (s.includes('monitor') || s.includes('prometheus') || s.includes('grafana')) return 'monitor';
  return 'microservice';
}

function normalizeConnectionType(raw: unknown): CanvasPatchConnection['connectionType'] {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (VALID_CONN_TYPES.has(s as CanvasPatchConnection['connectionType'])) {
    return s as CanvasPatchConnection['connectionType'];
  }
  if (s.includes('event') || s.includes('pub') || s.includes('stream')) return 'event_flow';
  if (s.includes('async')) return 'asynchronous_call';
  if (s.includes('bi') || s.includes('ws') || s.includes('duplex')) return 'bidirectional';
  return 'synchronous_call';
}

function validatePatchObject(raw: unknown): CanvasPatchProposal | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const rawNodes = Array.isArray(obj.addNodes) ? obj.addNodes : [];
  const addNodes: CanvasPatchNode[] = [];
  const seenNames = new Set<string>();

  for (let i = 0; i < Math.min(rawNodes.length, 10); i++) {
    const item = rawNodes[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = sanitizeNodeName(rec.name ?? rec.displayName, i);
    if (seenNames.has(name)) continue;
    seenNames.add(name);
    const displayName = cleanShortString(rec.displayName, 80) || name;
    addNodes.push({
      name,
      displayName,
      type: normalizeAssetType(rec.type),
      ...(cleanShortString(rec.purpose, 240) ? { purpose: cleanShortString(rec.purpose, 240) } : {}),
      ...(cleanStringList(rec.pros) ? { pros: cleanStringList(rec.pros) } : {}),
      ...(cleanStringList(rec.cons) ? { cons: cleanStringList(rec.cons) } : {}),
      ...(cleanShortString(rec.costNote, 180) ? { costNote: cleanShortString(rec.costNote, 180) } : {}),
      ...(cleanShortString(rec.latencyNote, 180) ? { latencyNote: cleanShortString(rec.latencyNote, 180) } : {}),
    });
  }

  const rawConns = Array.isArray(obj.addConnections) ? obj.addConnections : [];
  const addConnections: CanvasPatchConnection[] = [];
  for (let i = 0; i < Math.min(rawConns.length, 20); i++) {
    const item = rawConns[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const from = cleanShortString(rec.from, 80);
    const to = cleanShortString(rec.to, 80);
    if (!from || !to || from === to) continue;
    addConnections.push({
      from,
      to,
      label: cleanShortString(rec.label, 120) || 'Calls',
      connectionType: normalizeConnectionType(rec.connectionType),
    });
  }

  const rawRemoveNodes = Array.isArray(obj.removeNodes) ? obj.removeNodes : [];
  const removeNodes = Array.from(
    new Set(
      rawRemoveNodes
        .slice(0, 6)
        .map((v) => cleanShortString(v, 80))
        .filter((v): v is string => Boolean(v)),
    ),
  );

  const rawRemoveConns = Array.isArray(obj.removeConnections) ? obj.removeConnections : [];
  const removeConnections: CanvasPatchRemoveConnection[] = [];
  for (let i = 0; i < Math.min(rawRemoveConns.length, 12); i++) {
    const item = rawRemoveConns[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const from = cleanShortString(rec.from, 80);
    const to = cleanShortString(rec.to, 80);
    if (!from || !to || from === to) continue;
    removeConnections.push({ from, to });
  }

  if (
    addNodes.length === 0 &&
    addConnections.length === 0 &&
    removeNodes.length === 0 &&
    removeConnections.length === 0
  ) {
    return null;
  }

  const defaultSummary =
    removeNodes.length > 0 && addNodes.length > 0
      ? `Replace ${removeNodes.join(', ')} with ${addNodes.map((n) => n.displayName).join(' + ')}`
      : removeNodes.length > 0
        ? `Remove ${removeNodes.join(', ')}`
        : addNodes.length > 0
          ? `Add ${addNodes.map((n) => n.displayName).join(' + ')}`
          : addConnections.length > 0
            ? `Connect ${addConnections[0].from} → ${addConnections[0].to}`
            : `Disconnect ${removeConnections[0].from} → ${removeConnections[0].to}`;

  return {
    summary: cleanShortString(obj.summary, 140) || defaultSummary,
    addNodes,
    addConnections,
    ...(removeNodes.length > 0 ? { removeNodes } : {}),
    ...(removeConnections.length > 0 ? { removeConnections } : {}),
  };
}

const ACRONYM_TOKENS: Record<string, string> = {
  crdt: 'CRDT',
  pci: 'PCI',
  api: 'API',
  db: 'DB',
  sql: 'SQL',
  acid: 'ACID',
  cdn: 'CDN',
  tls: 'TLS',
  mtls: 'mTLS',
  rbac: 'RBAC',
  oidc: 'OIDC',
  jwt: 'JWT',
  sse: 'SSE',
  llm: 'LLM',
  rag: 'RAG',
  ha: 'HA',
  sla: 'SLA',
  slo: 'SLO',
  sqs: 'SQS',
  alb: 'ALB',
  dlq: 'DLQ',
  cdc: 'CDC',
  cqrs: 'CQRS',
  ttl: 'TTL',
  kv: 'KV',
  ml: 'ML',
  gpu: 'GPU',
  k8s: 'K8s',
};

function humanizePatternSlug(slug: string): string {
  return slug
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => {
      const lower = word.toLowerCase();
      if (ACRONYM_TOKENS[lower]) return ACRONYM_TOKENS[lower];
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/**
 * Cleans internal RAG citation markers like [K:pci-vault-double-entry-ledger] or
 * multi-ID [K:a, K:b] (including bold/backtick wrappers) from user-facing prose
 * without leaving dangling markdown (`****`, `()`) or broken grammar.
 */
export function sanitizeChatDisplayText(text: string): string {
  if (!text) return '';
  const kBracket =
    '\\[\\s*K:([a-z0-9][a-z0-9_-]*(?:\\s*[,;]\\s*K:[a-z0-9][a-z0-9_-]*)*)\\s*\\]';

  // 1. If a citation is the grammatical object right after "pattern(s) ", humanize its slug(s)
  const afterPatternRe = new RegExp(
    `\\b(patterns?)[ \\t]+(?:\\*\\*|__|\\*|_|\\\`)?${kBracket}(?:\\*\\*|__|\\*|_|\\\`)?`,
    'gi',
  );
  let cleaned = text.replace(afterPatternRe, (_full, word: string, rawIds: string) => {
    const names = rawIds
      .split(/[,;]/)
      .map((s) => s.replace(/^\s*K:/i, '').trim())
      .filter(Boolean)
      .map(humanizePatternSlug);
    if (!names.length) return word;
    return `${word} **${names.join(', ')}**`;
  });

  // 2. Strip any remaining standalone/trailing [K:...] or ([K:...]) citations including markdown wrappers
  const standaloneRe = new RegExp(
    `[ \\t]*\\(?[ \\t]*(?:\\*\\*|__|\\*|_|\\\`)?${kBracket}(?:\\*\\*|__|\\*|_|\\\`)?[ \\t]*\\)?`,
    'gi',
  );
  cleaned = cleaned.replace(standaloneRe, '');

  return cleaned
    .replace(/\(\s*\)/g, '')
    .replace(/\*{4,}/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractBalancedJsonSlice(source: string, openBraceIndex: number): { jsonText: string; endIndex: number } | null {
  if (source[openBraceIndex] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = openBraceIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return {
          jsonText: source.slice(openBraceIndex, i + 1),
          endIndex: i + 1,
        };
      }
    }
  }
  return null;
}

/**
 * Extracts and validates an optional ```canvas-patch JSON block (or bare unfenced
 * `canvas-patch\n{...}` fallback) from a Chat reply, stripping raw JSON and internal
 * [K:...] markers cleanly from the visible prose (including incomplete trailing blocks while streaming).
 */
export function extractCanvasPatchFromReply(content: string): ParsedCoBuildReply {
  if (!content) {
    return { displayText: '', patch: null, hasPendingPatchFence: false };
  }

  // 1. Match completed fenced ```canvas-patch ... ``` block
  const closedRegex = /```canvas-patch\s*\n([\s\S]*?)```/i;
  const closedMatch = content.match(closedRegex);
  if (closedMatch) {
    let patch: CanvasPatchProposal | null = null;
    try {
      const parsed = JSON.parse(closedMatch[1].trim());
      patch = validatePatchObject(parsed);
    } catch {
      patch = null;
    }
    const displayText = sanitizeChatDisplayText(content.replace(closedRegex, ''));
    return { displayText, patch, hasPendingPatchFence: false };
  }

  // 2. While streaming, hide an unclosed trailing ```canvas-patch block cleanly
  const openIndex = content.search(/```canvas-patch\b/i);
  if (openIndex >= 0) {
    const displayText = sanitizeChatDisplayText(content.slice(0, openIndex));
    return { displayText, patch: null, hasPendingPatchFence: true };
  }

  // 3. Fallback: recover bare/unfenced `canvas-patch\n{ ... }` blocks if the model omitted backticks
  const bareHeaderMatch = /(?:^|\n)[ \t]*canvas-patch[ \t]*\r?\n[ \t]*\{/i.exec(content);
  if (bareHeaderMatch && typeof bareHeaderMatch.index === 'number') {
    const blockStart = bareHeaderMatch.index;
    const openBraceIndex = content.indexOf('{', blockStart);
    const slice = openBraceIndex >= 0 ? extractBalancedJsonSlice(content, openBraceIndex) : null;
    if (slice) {
      let patch: CanvasPatchProposal | null = null;
      try {
        const parsed = JSON.parse(slice.jsonText);
        patch = validatePatchObject(parsed);
      } catch {
        patch = null;
      }
      const before = content.slice(0, blockStart);
      const after = content.slice(slice.endIndex);
      const displayText = sanitizeChatDisplayText(`${before}\n${after}`);
      return { displayText, patch, hasPendingPatchFence: false };
    }
    // Incomplete trailing bare canvas-patch block while streaming -> hide cleanly
    const displayText = sanitizeChatDisplayText(content.slice(0, blockStart));
    return { displayText, patch: null, hasPendingPatchFence: true };
  }

  return { displayText: sanitizeChatDisplayText(content), patch: null, hasPendingPatchFence: false };
}

/**
 * Computes a collision-free left-to-right canvas position for a newly applied co-build node,
 * anchoring relative to its connected neighbor when present.
 */
export function computeSmartNodePlacement(
  existingObjects: Array<Pick<CanvasObject, 'name' | 'x' | 'y' | 'width' | 'height'>>,
  newNodeName: string,
  connections: Array<{ from: string; to: string }>,
  nodeWidth = 120,
  nodeHeight = 80,
): { x: number; y: number } {
  const safeExisting = Array.isArray(existingObjects) ? existingObjects : [];
  if (safeExisting.length === 0) {
    return { x: 140, y: 220 };
  }

  const byName = new Map(safeExisting.map((o) => [o.name, o]));
  const PAD_X = 36;
  const PAD_Y = 36;

  const overlapsAny = (x: number, y: number) =>
    safeExisting.some((o) => {
      const ow = o.width || 120;
      const oh = o.height || 80;
      return (
        x < o.x + ow + PAD_X &&
        x + nodeWidth + PAD_X > o.x &&
        y < o.y + oh + PAD_Y &&
        y + nodeHeight + PAD_Y > o.y
      );
    });

  let anchorX: number;
  let anchorY: number;

  const incomingFrom = connections
    .filter((c) => c.to === newNodeName && byName.has(c.from))
    .map((c) => byName.get(c.from)!);
  const outgoingTo = connections
    .filter((c) => c.from === newNodeName && byName.has(c.to))
    .map((c) => byName.get(c.to)!);

  if (incomingFrom.length > 0) {
    const src = incomingFrom[0];
    anchorX = Math.round(src.x + (src.width || 120) + 160);
    anchorY = Math.round(src.y);
  } else if (outgoingTo.length > 0) {
    const dst = outgoingTo[0];
    anchorX = Math.max(40, Math.round(dst.x - nodeWidth - 160));
    anchorY = Math.round(dst.y);
  } else {
    const rightmost = safeExisting.reduce((best, o) => (o.x > best.x ? o : best), safeExisting[0]);
    anchorX = Math.round(rightmost.x + (rightmost.width || 120) + 160);
    anchorY = Math.round(rightmost.y);
  }

  const yOffsets = [0, 140, -140, 280, -280, 420, -420, 560];
  for (const dy of yOffsets) {
    const candidateY = Math.max(60, anchorY + dy);
    if (!overlapsAny(anchorX, candidateY)) {
      return { x: anchorX, y: candidateY };
    }
  }

  return { x: anchorX + 180, y: Math.max(60, anchorY) };
}

export type PostPatchViewportAdjustment =
  | { action: 'none' }
  | { action: 'fit' }
  | { action: 'pan'; x: number; y: number };

/**
 * Decides the least-disruptive camera adjustment after applying a Co-Build patch:
 * - Never shifts/zooms if added nodes already fit inside the visible canvas rect
 *   (or if no new nodes were added).
 * - Fits to viewport only when populating a brand-new empty canvas or when a
 *   multi-node completion batch (>= 3 nodes) overflows the current viewport.
 * - For incremental 1-2 node additions that land outside the visible rect (e.g.
 *   behind an open Chat sidebar), minimally pans without changing zoom scale.
 */
export function computePostPatchViewportAdjustment(params: {
  previousObjectCount: number;
  addedNodes: Array<{ x: number; y: number; width: number; height: number }>;
  stage: { x: number; y: number; scale: number };
  viewport: {
    width: number;
    height: number;
    leftInset: number;
    rightInset: number;
    topInset?: number;
    bottomInset?: number;
  };
}): PostPatchViewportAdjustment {
  const { previousObjectCount, addedNodes, stage, viewport } = params;
  if (!Array.isArray(addedNodes) || addedNodes.length === 0) {
    return { action: 'none' };
  }
  if (viewport.width <= 100 || viewport.height <= 100) {
    return { action: 'none' };
  }

  if (previousObjectCount === 0) {
    return { action: 'fit' };
  }

  const safeScale = Number.isFinite(stage.scale) && stage.scale > 0 ? stage.scale : 1;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of addedNodes) {
    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) continue;
    const w = Number.isFinite(node.width) ? node.width : 120;
    const h = Number.isFinite(node.height) ? node.height : 80;
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + w);
    maxY = Math.max(maxY, node.y + h);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) {
    return { action: 'none' };
  }

  const screenMinX = stage.x + minX * safeScale;
  const screenMaxX = stage.x + maxX * safeScale;
  const screenMinY = stage.y + minY * safeScale;
  const screenMaxY = stage.y + maxY * safeScale;

  const padX = 24;
  const padY = 16;
  const visLeft = Math.max(0, viewport.leftInset) + padX;
  const visRight = Math.max(visLeft + 80, viewport.width - Math.max(0, viewport.rightInset) - padX);
  const visTop = Math.max(0, viewport.topInset ?? 72) + padY;
  const visBottom = Math.max(
    visTop + 80,
    viewport.height - Math.max(0, viewport.bottomInset ?? 72) - padY,
  );

  const fitsHorizontally = screenMinX >= visLeft && screenMaxX <= visRight;
  const fitsVertically = screenMinY >= visTop && screenMaxY <= visBottom;

  if (fitsHorizontally && fitsVertically) {
    return { action: 'none' };
  }

  if (addedNodes.length >= 3) {
    return { action: 'fit' };
  }

  const availW = visRight - visLeft;
  const availH = visBottom - visTop;
  const addedScreenW = screenMaxX - screenMinX;
  const addedScreenH = screenMaxY - screenMinY;

  let dx = 0;
  if (!fitsHorizontally) {
    if (addedScreenW > availW) {
      dx = (visLeft + visRight) / 2 - (screenMinX + screenMaxX) / 2;
    } else if (screenMaxX > visRight) {
      dx = visRight - screenMaxX;
    } else if (screenMinX < visLeft) {
      dx = visLeft - screenMinX;
    }
  }

  let dy = 0;
  if (!fitsVertically) {
    if (addedScreenH > availH) {
      dy = (visTop + visBottom) / 2 - (screenMinY + screenMaxY) / 2;
    } else if (screenMaxY > visBottom) {
      dy = visBottom - screenMaxY;
    } else if (screenMinY < visTop) {
      dy = visTop - screenMinY;
    }
  }

  const nextX = Math.round(stage.x + dx);
  const nextY = Math.round(stage.y + dy);
  if (nextX === Math.round(stage.x) && nextY === Math.round(stage.y)) {
    return { action: 'none' };
  }
  return { action: 'pan', x: nextX, y: nextY };
}

const CONCRETE_GEN_SIGNALS: readonly RegExp[] = [
  /\b(\d+\s*(k|m|b|million|billion)?\s*(rps|qps|tps|dau|mau|req\/s|requests|users|tb|pb|gb)|high\s+throughput|read[- ]heavy|write[- ]heavy|hyperscale|startup\s+scale)\b/i,
  /\b(p99|p95|<\s*\d+\s*ms|\d+\s*ms\b|sub[- ]?(second|millisecond)|low\s+latency|99\.9\d*%|sla\b|slo\b|real[- ]time)\b/i,
  /\b(acid|serializable|strong\s+consistency|eventual\s+consistency|multi[- ]region|active[- ]active|zero[- ]trust|pci|hipaa|gdpr|soc2|idempoten|double[- ]entry)\b/i,
  /\b(aws|gcp|azure|kubernetes|k8s|homelab|proxmox|envoy|kafka|redis|postgres|postgresql|dynamodb|cassandra|s3|r2|cloudflare|grpc|\$\d+|low\s+cost|budget)\b/i,
];

/**
 * Returns true when a Generate Design prompt is broad/underspecified (e.g. "Design Uber")
 * and the user hasn't discussed requirements in Chat or selected constraint chips yet.
 */
export function isUnderspecifiedDesignPrompt(
  prompt: string,
  opts: {
    hasHistory: boolean;
    hasConstraints: boolean;
    isRefining: boolean;
  },
): boolean {
  const trimmed = (prompt || '').trim();
  if (!trimmed) return false;
  if (opts.hasHistory || opts.hasConstraints || opts.isRefining) return false;

  let signals = 0;
  for (const re of CONCRETE_GEN_SIGNALS) {
    if (re.test(trimmed)) signals += 1;
  }
  if (signals >= 2) return false;
  if (trimmed.length >= 180 && signals >= 1) return false;
  return true;
}

/**
 * Detects an assistant requirements-discovery reply (numbered clarifying questions,
 * no canvas-patch yet) so the UI can show a 1-click "Use defaults & start Step 1" shortcut.
 */
export function isDiscoveryClarificationReply(
  content: string,
  hasPatch: boolean,
): boolean {
  if (hasPatch || !content) return false;
  const hasQuestions = (content.match(/\?/g) || []).length >= 2;
  const mentionsDefaults = /\buse\s+(sensible\s+)?defaults\b/i.test(content);
  const hasNumberedList = /(?:^|\n)\s*1\.\s+[\s\S]*?(?:\n)\s*2\.\s+/.test(content);
  return (hasQuestions && hasNumberedList) || (mentionsDefaults && hasQuestions);
}

const PENDING_PATCH_STORAGE_KEY = 'nighutlabs:pending-canvas-patch';
const PENDING_CHAT_STORAGE_KEY = 'nighutlabs:pending-chat-handoff';
const PENDING_HANDOFF_TTL_MS = 2 * 60 * 1000;

export interface PendingCanvasPatch {
  patch: CanvasPatchProposal;
  patchId?: string;
  createdAt: number;
}

export interface StashedChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  attachmentName?: string;
  includeInContext?: boolean;
  designId?: string;
}

export interface PendingChatHandoff {
  ownerId: string | null;
  messages: StashedChatMessage[];
  appliedPatchIds: Record<string, boolean>;
  scaleConstraint: string | null;
  cloudConstraint: string | null;
  priorityConstraints: string[];
  coBuildMode: boolean;
  forceFreshNewCanvas?: boolean;
  createdAt: number;
}

export function hasPendingFreshCanvasHandoff(
  storage: StorageLike | null | undefined,
  now = Date.now(),
): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(PENDING_CHAT_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<PendingChatHandoff>;
    return Boolean(
      parsed?.forceFreshNewCanvas &&
        typeof parsed.createdAt === 'number' &&
        now - parsed.createdAt <= PENDING_HANDOFF_TTL_MS,
    );
  } catch {
    return false;
  }
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function stashPendingCanvasPatch(
  storage: StorageLike | null | undefined,
  payload: { patch: CanvasPatchProposal; patchId?: string },
  now = Date.now(),
): void {
  if (!storage) return;
  try {
    const entry: PendingCanvasPatch = {
      patch: payload.patch,
      ...(payload.patchId ? { patchId: payload.patchId } : {}),
      createdAt: now,
    };
    storage.setItem(PENDING_PATCH_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

export function hasPendingCanvasPatch(
  storage: StorageLike | null | undefined,
  now = Date.now(),
): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(PENDING_PATCH_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<PendingCanvasPatch>;
    if (!parsed?.patch || typeof parsed.createdAt !== 'number') return false;
    if (now - parsed.createdAt > PENDING_HANDOFF_TTL_MS) {
      storage.removeItem(PENDING_PATCH_STORAGE_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function consumePendingCanvasPatch(
  storage: StorageLike | null | undefined,
  now = Date.now(),
): PendingCanvasPatch | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PENDING_PATCH_STORAGE_KEY);
    if (!raw) return null;
    storage.removeItem(PENDING_PATCH_STORAGE_KEY);
    const parsed = JSON.parse(raw) as Partial<PendingCanvasPatch>;
    if (!parsed?.patch || typeof parsed.createdAt !== 'number') return null;
    if (now - parsed.createdAt > PENDING_HANDOFF_TTL_MS) return null;
    return {
      patch: parsed.patch,
      ...(typeof parsed.patchId === 'string' ? { patchId: parsed.patchId } : {}),
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}

export function stashPendingChatHandoff(
  storage: StorageLike | null | undefined,
  handoff: Omit<PendingChatHandoff, 'createdAt'>,
  now = Date.now(),
): void {
  if (!storage) return;
  try {
    const entry: PendingChatHandoff = {
      ...handoff,
      createdAt: now,
    };
    storage.setItem(PENDING_CHAT_STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Ignore storage errors
  }
}

export function consumePendingChatHandoff(
  storage: StorageLike | null | undefined,
  currentOwnerId: string | null,
  now = Date.now(),
): PendingChatHandoff | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PENDING_CHAT_STORAGE_KEY);
    if (!raw) return null;
    storage.removeItem(PENDING_CHAT_STORAGE_KEY);
    const parsed = JSON.parse(raw) as Partial<PendingChatHandoff>;
    if (
      !Array.isArray(parsed?.messages) ||
      typeof parsed.createdAt !== 'number' ||
      now - parsed.createdAt > PENDING_HANDOFF_TTL_MS
    ) {
      return null;
    }
    const stashedOwner = typeof parsed.ownerId === 'string' ? parsed.ownerId : null;
    if (stashedOwner !== currentOwnerId) {
      return null;
    }
    return {
      ownerId: stashedOwner,
      messages: parsed.messages,
      appliedPatchIds:
        parsed.appliedPatchIds && typeof parsed.appliedPatchIds === 'object'
          ? parsed.appliedPatchIds
          : {},
      scaleConstraint: typeof parsed.scaleConstraint === 'string' ? parsed.scaleConstraint : null,
      cloudConstraint: typeof parsed.cloudConstraint === 'string' ? parsed.cloudConstraint : null,
      priorityConstraints: Array.isArray(parsed.priorityConstraints)
        ? parsed.priorityConstraints.filter((p): p is string => typeof p === 'string')
        : [],
      coBuildMode: parsed.coBuildMode !== false,
      createdAt: parsed.createdAt,
    };
  } catch {
    return null;
  }
}
