import type { CanvasObject, Connection, DesignGroup } from '../types';
import {
  getConnectionEndpoints,
  isArchNode,
  type ArchitectureFlow,
  type ArchitectureHealthReport,
} from './architectureAnalysis';
import {
  clearCanvasDebugEvents,
  getCanvasDebugEvents,
  recordCanvasDebugEvent,
  subscribeCanvasDebugEvents,
  type CanvasDebugEvent,
  type CanvasDebugEventInput,
  type DebugEventSource,
} from './canvasDebugTrace';

export {
  clearCanvasDebugEvents,
  getCanvasDebugEvents,
  recordCanvasDebugEvent,
  subscribeCanvasDebugEvents,
  type CanvasDebugEvent,
  type CanvasDebugEventInput,
  type DebugEventSource,
};

export interface NodeOverlapPair {
  a: string;
  b: string;
  overlapWidth: number;
  overlapHeight: number;
  overlapAreaPx: number;
}

export interface BrokenConnectionIssue {
  index: number;
  from: string;
  to: string;
  missingFrom: boolean;
  missingTo: boolean;
}

export interface GroupContainmentSummary {
  id: string;
  name: string;
  nodeCount: number;
}

export interface CanvasGeometryAudit {
  summary: {
    objectCount: number;
    archNodeCount: number;
    connectionCount: number;
    groupCount: number;
    overlapCount: number;
    orphanCount: number;
    brokenConnectionCount: number;
    duplicateNameCount: number;
    outOfViewportCount: number;
  };
  nodeOverlaps: NodeOverlapPair[];
  orphanNodes: string[];
  brokenConnections: BrokenConnectionIssue[];
  duplicateNodeNames: string[];
  outOfViewportNodes: string[];
  groupContainment: GroupContainmentSummary[];
}

export interface CanvasViewportSnapshot {
  width: number;
  height: number;
  x: number;
  y: number;
  scale: number;
}

export interface CanvasDiagnosticsSnapshot {
  capturedAt: string;
  designId: string | null;
  designName: string;
  isReadOnlyShowcase: boolean;
  dataProvenance: 'server' | 'cache' | 'new' | 'dirty';
  activeFlowId: string | null;
  activeNodeName: string | null;
  lineRoutingMode: 'orthogonal' | 'curved' | 'per-edge';
  labelMode: 'all' | 'focus';
  camera: CanvasViewportSnapshot;
  geometry: CanvasGeometryAudit;
  nodes: Array<{
    name: string;
    displayName: string;
    type: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }>;
  connections: Array<{
    index: number;
    from: string;
    to: string;
    label: string;
    type: string;
  }>;
  groups: Array<{
    id: string;
    name: string;
    x: number;
    y: number;
    width: number;
    height: number;
  }>;
}

export interface WebMcpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations?: {
    readOnlyHint?: boolean;
  };
  execute: (args?: Record<string, unknown>) => Promise<unknown> | unknown;
}

export interface NavigatorModelContextLike {
  registerTool: (tool: WebMcpToolDefinition) => unknown;
  unregisterTool?: (name: string) => unknown;
}

export interface CanvasDebugBridgeHandlers {
  getDiagnostics: () => CanvasDiagnosticsSnapshot;
  getLintReport: () => {
    health: ArchitectureHealthReport;
    flows: Array<{
      id: string;
      name: string;
      hopCount: number;
      nodeNames: string[];
      invariant?: string;
      recovery?: string;
    }>;
  };
  selectFlow: (flowId: string | null) => { activeFlowId: string | null; matched: boolean };
  inspectNode: (nodeName: string | null) => { inspectedNodeName: string | null; matched: boolean };
  fitView: () => { ok: boolean; scale?: number };
}

export interface CanvasDebugBridgeHandle {
  version: string;
  webMcpAvailable: boolean;
  webMcpRegistered: boolean;
  toolNames: string[];
  listTools: () => Array<{
    name: string;
    description: string;
    inputSchema: Record<string, unknown>;
    readOnly: boolean;
  }>;
  callTool: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
  getSnapshot: () => CanvasDiagnosticsSnapshot;
  getTrace: (source?: DebugEventSource) => CanvasDebugEvent[];
  clearTrace: () => void;
}

export interface RegisteredBridgeResult {
  bridge: CanvasDebugBridgeHandle;
  unregister: () => void;
}

/**
 * Pure Konva canvas geometry analyzer: surfaces collisions, orphans, broken edges,
 * and out-of-viewport nodes that are invisible to DOM-based inspection.
 */
export function analyzeCanvasGeometry(
  objects: CanvasObject[],
  connections: Connection[],
  designGroups: DesignGroup[],
  viewport: CanvasViewportSnapshot,
): CanvasGeometryAudit {
  const safeObjects = Array.isArray(objects) ? objects : [];
  const safeConnections = Array.isArray(connections) ? connections : [];
  const safeGroups = Array.isArray(designGroups) ? designGroups : [];

  const nameCounts = new Map<string, number>();
  for (const obj of safeObjects) {
    nameCounts.set(obj.name, (nameCounts.get(obj.name) || 0) + 1);
  }
  const duplicateNodeNames = Array.from(nameCounts.entries())
    .filter(([, count]) => count > 1)
    .map(([name]) => name);

  const objectNameSet = new Set(safeObjects.map((o) => o.name));
  const archNodes = safeObjects.filter((o) => isArchNode(o) && o.type !== 'text-box');

  const nodeOverlaps: NodeOverlapPair[] = [];
  for (let i = 0; i < archNodes.length; i++) {
    const a = archNodes[i];
    const ax1 = a.x;
    const ay1 = a.y;
    const ax2 = a.x + Math.max(1, a.width || 120);
    const ay2 = a.y + Math.max(1, a.height || 80);

    for (let j = i + 1; j < archNodes.length; j++) {
      const b = archNodes[j];
      const bx1 = b.x;
      const by1 = b.y;
      const bx2 = b.x + Math.max(1, b.width || 120);
      const by2 = b.y + Math.max(1, b.height || 80);

      const ow = Math.min(ax2, bx2) - Math.max(ax1, bx1);
      const oh = Math.min(ay2, by2) - Math.max(ay1, by1);
      if (ow > 4 && oh > 4) {
        nodeOverlaps.push({
          a: a.name,
          b: b.name,
          overlapWidth: Math.round(ow),
          overlapHeight: Math.round(oh),
          overlapAreaPx: Math.round(ow * oh),
        });
      }
    }
  }
  nodeOverlaps.sort((x, y) => y.overlapAreaPx - x.overlapAreaPx);

  const connectedNames = new Set<string>();
  const brokenConnections: BrokenConnectionIssue[] = [];
  safeConnections.forEach((conn, index) => {
    const { from, to } = getConnectionEndpoints(conn);
    const missingFrom = !from || !objectNameSet.has(from);
    const missingTo = !to || !objectNameSet.has(to);
    if (from && !missingFrom) connectedNames.add(from);
    if (to && !missingTo) connectedNames.add(to);
    if (missingFrom || missingTo) {
      brokenConnections.push({ index, from, to, missingFrom, missingTo });
    }
  });

  const orphanNodes = archNodes
    .filter((n) => !connectedNames.has(n.name))
    .map((n) => n.name);

  const safeScale = viewport.scale > 0 ? viewport.scale : 1;
  const viewLeft = -viewport.x / safeScale;
  const viewTop = -viewport.y / safeScale;
  const viewRight = (viewport.width - viewport.x) / safeScale;
  const viewBottom = (viewport.height - viewport.y) / safeScale;

  const outOfViewportNodes =
    viewport.width > 0 && viewport.height > 0
      ? archNodes
          .filter((n) => {
            const nx2 = n.x + Math.max(1, n.width || 120);
            const ny2 = n.y + Math.max(1, n.height || 80);
            return nx2 < viewLeft || n.x > viewRight || ny2 < viewTop || n.y > viewBottom;
          })
          .map((n) => n.name)
      : [];

  const groupContainment: GroupContainmentSummary[] = safeGroups.map((group) => {
    const gx1 = group.uidata?.x ?? 0;
    const gy1 = group.uidata?.y ?? 0;
    const gx2 = gx1 + Math.max(1, group.uidata?.width ?? 300);
    const gy2 = gy1 + Math.max(1, group.uidata?.height ?? 200);
    let nodeCount = 0;
    for (const n of archNodes) {
      const cx = n.x + (n.width || 120) / 2;
      const cy = n.y + (n.height || 80) / 2;
      if (cx >= gx1 && cx <= gx2 && cy >= gy1 && cy <= gy2) {
        nodeCount++;
      }
    }
    return {
      id: group.id,
      name: group.displayName || group.name,
      nodeCount,
    };
  });

  return {
    summary: {
      objectCount: safeObjects.length,
      archNodeCount: archNodes.length,
      connectionCount: safeConnections.length,
      groupCount: safeGroups.length,
      overlapCount: nodeOverlaps.length,
      orphanCount: orphanNodes.length,
      brokenConnectionCount: brokenConnections.length,
      duplicateNameCount: duplicateNodeNames.length,
      outOfViewportCount: outOfViewportNodes.length,
    },
    nodeOverlaps,
    orphanNodes,
    brokenConnections,
    duplicateNodeNames,
    outOfViewportNodes,
    groupContainment,
  };
}

export function summarizeFlowsForDebug(flows: ArchitectureFlow[]) {
  return flows.map((f) => ({
    id: f.id,
    name: f.name,
    hopCount: f.connectionIndices.length,
    nodeNames: f.nodeNames,
    ...(f.invariant ? { invariant: f.invariant } : {}),
    ...(f.recovery ? { recovery: f.recovery } : {}),
  }));
}

/**
 * Registers strictly read-first / non-destructive diagnostic tools via:
 * 1. Native WebMCP (`navigator.modelContext.registerTool`) when available
 * 2. Typed `window.__CANVAS_DEBUG__` bridge for immediate Playwright/DevTools access
 *
 * Loaded ONLY inside the lazy-loaded `?debug=1` chunk.
 */
export function registerCanvasDebugBridge(
  handlers: CanvasDebugBridgeHandlers,
  env?: {
    windowObj?: Record<string, unknown> | null;
    modelContext?: NavigatorModelContextLike | null;
  },
): RegisteredBridgeResult {
  const targetWindow =
    env?.windowObj !== undefined
      ? env.windowObj
      : typeof window !== 'undefined'
        ? (window as unknown as Record<string, unknown>)
        : null;

  const modelContext: NavigatorModelContextLike | null =
    env?.modelContext !== undefined
      ? env.modelContext
      : typeof navigator !== 'undefined' &&
          typeof (navigator as unknown as { modelContext?: NavigatorModelContextLike }).modelContext?.registerTool ===
            'function'
        ? (navigator as unknown as { modelContext: NavigatorModelContextLike }).modelContext
        : null;

  const tools: WebMcpToolDefinition[] = [
    {
      name: 'canvas_get_diagnostics',
      description:
        'Returns a secret-free diagnostic snapshot of the current Konva system-design canvas: nodes, connections, groups, camera viewport, active flow, and geometry overlap/orphan audit.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute: () => handlers.getDiagnostics(),
    },
    {
      name: 'canvas_get_overlaps',
      description:
        'Runs the Konva layout geometry audit and returns overlapping node pairs, orphan nodes, broken connections, duplicate names, and out-of-viewport nodes.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute: () => handlers.getDiagnostics().geometry,
    },
    {
      name: 'canvas_get_lint',
      description:
        'Returns live architecture lint findings (SPOFs, missing observability, security/resilience hints) and extracted critical flows for the active design.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true },
      execute: () => handlers.getLintReport(),
    },
    {
      name: 'canvas_get_trace',
      description:
        'Returns the sanitized metadata-only trace ring buffer of recent canvas, load, save, chat, and design-generation events (never includes prompts or credentials).',
      inputSchema: {
        type: 'object',
        properties: {
          source: {
            type: 'string',
            enum: ['canvas', 'load', 'save', 'generation', 'chat'],
            description: 'Optional event source filter.',
          },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true },
      execute: (args) => {
        const src = typeof args?.source === 'string' ? (args.source as DebugEventSource) : undefined;
        return { events: getCanvasDebugEvents(src) };
      },
    },
    {
      name: 'canvas_select_flow',
      description:
        'Non-destructively switches the active critical flow highlight on the canvas (pass null or omit flowId to show All Flows).',
      inputSchema: {
        type: 'object',
        properties: {
          flowId: {
            type: ['string', 'null'],
            description: 'Flow ID to highlight, or null to show all flows.',
          },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      execute: (args) => {
        const flowId = typeof args?.flowId === 'string' && args.flowId.trim() ? args.flowId.trim() : null;
        return handlers.selectFlow(flowId);
      },
    },
    {
      name: 'canvas_inspect_node',
      description:
        'Non-destructively selects a node on the canvas and opens the Node Inspector drawer (pass null to close).',
      inputSchema: {
        type: 'object',
        properties: {
          nodeName: {
            type: ['string', 'null'],
            description: 'Exact node name to inspect, or null to clear.',
          },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false },
      execute: (args) => {
        const nodeName = typeof args?.nodeName === 'string' && args.nodeName.trim() ? args.nodeName.trim() : null;
        return handlers.inspectNode(nodeName);
      },
    },
    {
      name: 'canvas_fit_view',
      description: 'Resets/fits the Konva camera viewport so the architecture diagram is centered.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: false },
      execute: () => handlers.fitView(),
    },
  ];

  const toolMap = new Map<string, WebMcpToolDefinition>(tools.map((t) => [t.name, t]));
  const registeredInWebMcp: string[] = [];

  if (modelContext) {
    for (const tool of tools) {
      try {
        modelContext.registerTool(tool);
        registeredInWebMcp.push(tool.name);
      } catch {
        // Ignore duplicate/unsupported registration errors cleanly
      }
    }
  }

  const bridge: CanvasDebugBridgeHandle = {
    version: '1.0.0',
    webMcpAvailable: Boolean(modelContext),
    webMcpRegistered: registeredInWebMcp.length > 0,
    toolNames: tools.map((t) => t.name),
    listTools: () =>
      tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        readOnly: Boolean(t.annotations?.readOnlyHint),
      })),
    callTool: async (name: string, args?: Record<string, unknown>) => {
      const tool = toolMap.get(name);
      if (!tool) {
        throw new Error(`Unknown canvas debug tool: ${name}`);
      }
      return await tool.execute(args || {});
    },
    getSnapshot: () => handlers.getDiagnostics(),
    getTrace: (source?: DebugEventSource) => getCanvasDebugEvents(source),
    clearTrace: () => clearCanvasDebugEvents(),
  };

  if (targetWindow) {
    targetWindow.__CANVAS_DEBUG__ = bridge;
  }

  const unregister = () => {
    if (modelContext && typeof modelContext.unregisterTool === 'function') {
      for (const name of registeredInWebMcp) {
        try {
          modelContext.unregisterTool(name);
        } catch {
          // Ignore cleanup errors
        }
      }
    }
    if (targetWindow && targetWindow.__CANVAS_DEBUG__ === bridge) {
      delete targetWindow.__CANVAS_DEBUG__;
    }
  };

  return { bridge, unregister };
}
