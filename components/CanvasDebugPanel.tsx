'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bug,
  Check,
  CheckCircle2,
  Copy,
  Play,
  Plug,
  Trash2,
} from 'lucide-react';
import type { CanvasObject, Connection, DesignGroup } from '../types';
import {
  getConnectionEndpoints,
  lintArchitecture,
  type ArchitectureFlow,
} from '../lib/architectureAnalysis';
import {
  analyzeCanvasGeometry,
  clearCanvasDebugEvents,
  getCanvasDebugEvents,
  recordCanvasDebugEvent,
  registerCanvasDebugBridge,
  subscribeCanvasDebugEvents,
  summarizeFlowsForDebug,
  type CanvasDebugBridgeHandle,
  type CanvasDebugBridgeHandlers,
  type CanvasDebugEvent,
  type CanvasDiagnosticsSnapshot,
  type CanvasViewportSnapshot,
} from '../lib/canvasDebugBridge';

export interface CanvasDebugPanelProps {
  designId: string | null;
  designName: string;
  isReadOnlyShowcase: boolean;
  dataProvenance: 'server' | 'cache' | 'new' | 'dirty';
  objects: CanvasObject[];
  connections: Connection[];
  designGroups: DesignGroup[];
  flows: ArchitectureFlow[];
  activeFlowId: string | null;
  activeNodeName: string | null;
  lineRoutingMode: 'orthogonal' | 'curved' | 'per-edge';
  labelMode: 'all' | 'focus';
  camera: CanvasViewportSnapshot;
  patchJson: string;
  patchError: string;
  onPatchJsonChange: (value: string) => void;
  onApplyPatchJson: () => void;
  onSelectFlow: (flowId: string | null) => { activeFlowId: string | null; matched: boolean };
  onInspectNode: (nodeName: string | null) => { inspectedNodeName: string | null; matched: boolean };
  onFitView: () => void;
}

type DebugTab = 'health' | 'trace' | 'webmcp' | 'patch';

const SOURCE_BADGE: Record<CanvasDebugEvent['source'], string> = {
  canvas: 'bg-neutral-700 text-neutral-200',
  load: 'bg-sky-900/70 text-sky-200',
  save: 'bg-emerald-900/70 text-emerald-200',
  generation: 'bg-purple-900/70 text-purple-200',
  chat: 'bg-amber-900/70 text-amber-200',
};

export function CanvasDebugPanel({
  designId,
  designName,
  isReadOnlyShowcase,
  dataProvenance,
  objects,
  connections,
  designGroups,
  flows,
  activeFlowId,
  activeNodeName,
  lineRoutingMode,
  labelMode,
  camera,
  patchJson,
  patchError,
  onPatchJsonChange,
  onApplyPatchJson,
  onSelectFlow,
  onInspectNode,
  onFitView,
}: CanvasDebugPanelProps) {
  const [tab, setTab] = useState<DebugTab>('health');
  const [bridge, setBridge] = useState<CanvasDebugBridgeHandle | null>(null);
  const [events, setEvents] = useState<CanvasDebugEvent[]>(() => getCanvasDebugEvents());
  const [copiedSnapshot, setCopiedSnapshot] = useState(false);
  const [toolOutput, setToolOutput] = useState<{ tool: string; output: string } | null>(null);

  const snapshot = useMemo<CanvasDiagnosticsSnapshot>(() => {
    const geometry = analyzeCanvasGeometry(objects, connections, designGroups, camera);
    return {
      capturedAt: new Date().toISOString(),
      designId,
      designName,
      isReadOnlyShowcase,
      dataProvenance,
      activeFlowId,
      activeNodeName,
      lineRoutingMode,
      labelMode,
      camera,
      geometry,
      nodes: objects.map((o) => ({
        name: o.name,
        displayName: o.displayName || o.name,
        type: o.type,
        x: Math.round(o.x),
        y: Math.round(o.y),
        width: Math.round(o.width || 120),
        height: Math.round(o.height || 80),
      })),
      connections: connections.map((conn, index) => {
        const { from, to } = getConnectionEndpoints(conn);
        return {
          index,
          from,
          to,
          label: conn.name || '',
          type: String(conn.connectionType || 'default'),
        };
      }),
      groups: designGroups.map((g) => ({
        id: g.id,
        name: g.displayName || g.name,
        x: Math.round(g.uidata?.x ?? 0),
        y: Math.round(g.uidata?.y ?? 0),
        width: Math.round(g.uidata?.width ?? 300),
        height: Math.round(g.uidata?.height ?? 200),
      })),
    };
  }, [
    objects,
    connections,
    designGroups,
    camera,
    designId,
    designName,
    isReadOnlyShowcase,
    dataProvenance,
    activeFlowId,
    activeNodeName,
    lineRoutingMode,
    labelMode,
  ]);

  const handlersRef = useRef<CanvasDebugBridgeHandlers | null>(null);
  handlersRef.current = {
    getDiagnostics: () => snapshot,
    getLintReport: () => ({
      health: lintArchitecture(objects, connections),
      flows: summarizeFlowsForDebug(flows),
    }),
    selectFlow: onSelectFlow,
    inspectNode: onInspectNode,
    fitView: () => {
      onFitView();
      recordCanvasDebugEvent({ source: 'canvas', phase: 'fit-view', status: 'ok' });
      return { ok: true, scale: camera.scale };
    },
  };

  useEffect(() => {
    const { bridge: nextBridge, unregister } = registerCanvasDebugBridge({
      getDiagnostics: () => handlersRef.current!.getDiagnostics(),
      getLintReport: () => handlersRef.current!.getLintReport(),
      selectFlow: (flowId) => handlersRef.current!.selectFlow(flowId),
      inspectNode: (nodeName) => handlersRef.current!.inspectNode(nodeName),
      fitView: () => handlersRef.current!.fitView(),
    });
    setBridge(nextBridge);
    recordCanvasDebugEvent({
      source: 'canvas',
      phase: 'debug-bridge-ready',
      status: 'ok',
      detail: nextBridge.webMcpRegistered
        ? 'WebMCP native + window.__CANVAS_DEBUG__'
        : 'window.__CANVAS_DEBUG__ bridge (lazy chunk)',
    });
    return () => {
      unregister();
      setBridge(null);
    };
  }, []);

  useEffect(() => {
    setEvents(getCanvasDebugEvents());
    return subscribeCanvasDebugEvents(() => {
      setEvents(getCanvasDebugEvents());
    });
  }, []);

  const activeObject = activeNodeName ? objects.find((o) => o.name === activeNodeName) || null : null;
  const { summary, nodeOverlaps, orphanNodes, brokenConnections, outOfViewportNodes } = snapshot.geometry;
  const issueCount = summary.overlapCount + summary.brokenConnectionCount + summary.duplicateNameCount;

  const handleCopySnapshot = async () => {
    try {
      const bundle = {
        snapshot,
        trace: events,
        webMcp: {
          available: Boolean(bridge?.webMcpAvailable),
          registered: Boolean(bridge?.webMcpRegistered),
          tools: bridge?.toolNames || [],
        },
      };
      await navigator.clipboard.writeText(JSON.stringify(bundle, null, 2));
      setCopiedSnapshot(true);
      setTimeout(() => setCopiedSnapshot(false), 1600);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const handleRunTool = async (toolName: string) => {
    if (!bridge) return;
    try {
      const result = await bridge.callTool(toolName, {});
      setToolOutput({
        tool: toolName,
        output: JSON.stringify(result, null, 2),
      });
    } catch (err) {
      setToolOutput({
        tool: toolName,
        output: `Error: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  };

  return (
    <div
      data-testid="canvas-debug-panel"
      className="pt-4 border-t border-gray-200 dark:border-neutral-700 space-y-2.5"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Bug size={13} className="text-emerald-400 shrink-0" />
          <span className="text-[11px] font-bold tracking-wide text-gray-600 dark:text-gray-300 truncate">
            DEV TOOLS (?debug=1)
          </span>
        </div>
        <button
          type="button"
          data-testid="debug-copy-snapshot-btn"
          onClick={handleCopySnapshot}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-gray-200 dark:bg-neutral-700 hover:bg-gray-300 dark:hover:bg-neutral-600 text-[10px] font-semibold text-gray-700 dark:text-gray-200 transition-colors shrink-0"
          title="Copy secret-free diagnostic JSON snapshot"
        >
          {copiedSnapshot ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
          <span>{copiedSnapshot ? 'Copied' : 'Copy JSON'}</span>
        </button>
      </div>

      {/* WebMCP Status Line */}
      <div className="flex items-center justify-between px-2 py-1 rounded bg-gray-100 dark:bg-neutral-900/90 border border-gray-200 dark:border-neutral-700 text-[10px]">
        <span className="inline-flex items-center gap-1.5 text-gray-600 dark:text-gray-300 font-medium">
          <Plug size={11} className={bridge?.webMcpRegistered ? 'text-emerald-400' : 'text-sky-400'} />
          {bridge?.webMcpRegistered ? 'WebMCP Native Active' : 'WebMCP Bridge Ready'}
        </span>
        <span className="font-mono text-[9px] text-gray-500 dark:text-gray-400">
          {bridge?.toolNames.length || 0} tools
        </span>
      </div>

      {/* Compact 4-Tab Bar */}
      <div className="grid grid-cols-4 gap-1 bg-gray-100 dark:bg-neutral-900 p-0.5 rounded-lg border border-gray-200 dark:border-neutral-700 text-[10px]">
        {(
          [
            ['health', 'Health'],
            ['trace', `Trace (${events.length})`],
            ['webmcp', 'WebMCP'],
            ['patch', 'Patch'],
          ] as [DebugTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`debug-tab-${id}`}
            onClick={() => setTab(id)}
            className={`py-1 px-1 rounded font-semibold truncate transition-colors ${
              tab === id
                ? 'bg-white dark:bg-neutral-700 text-gray-900 dark:text-white shadow-xs'
                : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* HEALTH TAB */}
      {tab === 'health' && (
        <div className="space-y-2 text-[10px]">
          <div className="grid grid-cols-3 gap-1.5 font-mono">
            <div className="p-1.5 rounded bg-gray-100 dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700">
              <div className="text-[9px] text-gray-500 dark:text-gray-400">NODES</div>
              <div className="text-xs font-bold text-gray-900 dark:text-gray-100">{summary.archNodeCount}</div>
            </div>
            <div className="p-1.5 rounded bg-gray-100 dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700">
              <div className="text-[9px] text-gray-500 dark:text-gray-400">EDGES</div>
              <div className="text-xs font-bold text-gray-900 dark:text-gray-100">{summary.connectionCount}</div>
            </div>
            <div
              className={`p-1.5 rounded border ${
                summary.overlapCount > 0
                  ? 'bg-amber-950/40 border-amber-700 text-amber-200'
                  : 'bg-gray-100 dark:bg-neutral-900 border-gray-200 dark:border-neutral-700 text-gray-900 dark:text-gray-100'
              }`}
            >
              <div className="text-[9px] opacity-70">OVERLAPS</div>
              <div className="text-xs font-bold">{summary.overlapCount}</div>
            </div>
            <div className="p-1.5 rounded bg-gray-100 dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700">
              <div className="text-[9px] text-gray-500 dark:text-gray-400">ORPHANS</div>
              <div className="text-xs font-bold text-gray-900 dark:text-gray-100">{summary.orphanCount}</div>
            </div>
            <div className="p-1.5 rounded bg-gray-100 dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700">
              <div className="text-[9px] text-gray-500 dark:text-gray-400">OFFSCREEN</div>
              <div className="text-xs font-bold text-gray-900 dark:text-gray-100">{summary.outOfViewportCount}</div>
            </div>
            <div className="p-1.5 rounded bg-gray-100 dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700">
              <div className="text-[9px] text-gray-500 dark:text-gray-400">ZOOM</div>
              <div className="text-xs font-bold text-gray-900 dark:text-gray-100">
                {Math.round(snapshot.camera.scale * 100)}%
              </div>
            </div>
          </div>

          <div className="p-2 rounded bg-gray-100 dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 font-mono text-[9px] text-gray-600 dark:text-gray-400 space-y-0.5">
            <div className="truncate">
              id: <span className="text-gray-900 dark:text-gray-200">{snapshot.designId || 'new'}</span>
            </div>
            <div>
              source: <span className="text-gray-900 dark:text-gray-200">{snapshot.dataProvenance}</span> · mode:{' '}
              <span className="text-gray-900 dark:text-gray-200">{snapshot.lineRoutingMode}</span>
            </div>
            <div>
              cam: ({Math.round(snapshot.camera.x)}, {Math.round(snapshot.camera.y)}) ·{' '}
              {snapshot.camera.width}×{snapshot.camera.height}
            </div>
          </div>

          {issueCount === 0 && orphanNodes.length === 0 ? (
            <div className="flex items-center gap-1.5 px-2 py-1.5 rounded bg-emerald-950/30 border border-emerald-800/60 text-emerald-300">
              <CheckCircle2 size={12} />
              <span>Zero overlaps, broken edges, or orphan nodes.</span>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {nodeOverlaps.slice(0, 6).map((ov) => (
                <button
                  key={`${ov.a}-${ov.b}`}
                  type="button"
                  onClick={() => onInspectNode(ov.a)}
                  className="w-full text-left px-2 py-1 rounded bg-amber-950/30 hover:bg-amber-900/40 border border-amber-800/60 text-amber-200 flex items-center justify-between gap-1"
                >
                  <span className="inline-flex items-center gap-1 truncate">
                    <AlertTriangle size={10} className="shrink-0" />
                    <span className="truncate">
                      {ov.a} ↔ {ov.b}
                    </span>
                  </span>
                  <span className="font-mono text-[9px] shrink-0">{ov.overlapAreaPx}px²</span>
                </button>
              ))}
              {brokenConnections.map((bc) => (
                <div
                  key={`broken-${bc.index}`}
                  className="px-2 py-1 rounded bg-red-950/40 border border-red-800/70 text-red-200 font-mono text-[9px]"
                >
                  Broken edge #{bc.index}: {bc.from || '?'} → {bc.to || '?'}
                </div>
              ))}
              {orphanNodes.slice(0, 6).map((name) => (
                <button
                  key={`orphan-${name}`}
                  type="button"
                  onClick={() => onInspectNode(name)}
                  className="w-full text-left px-2 py-1 rounded bg-neutral-900 hover:bg-neutral-700 border border-neutral-700 text-neutral-300 flex items-center justify-between"
                >
                  <span className="truncate">Orphan: {name}</span>
                  <span className="text-[9px] text-neutral-500">Inspect</span>
                </button>
              ))}
            </div>
          )}

          {outOfViewportNodes.length > 0 && (
            <button
              type="button"
              onClick={onFitView}
              className="w-full py-1.5 px-2 rounded bg-neutral-700 hover:bg-neutral-600 text-neutral-100 font-semibold transition-colors"
            >
              Reset View ({outOfViewportNodes.length} off-screen)
            </button>
          )}
        </div>
      )}

      {/* TRACE TAB */}
      {tab === 'trace' && (
        <div className="space-y-2 text-[10px]">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-gray-500 dark:text-gray-400">
              <Activity size={11} />
              Sanitized metadata ring buffer
            </span>
            <button
              type="button"
              onClick={() => clearCanvasDebugEvents()}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] text-gray-400 hover:text-white hover:bg-neutral-700"
            >
              <Trash2 size={10} />
              Clear
            </button>
          </div>
          <div className="max-h-56 overflow-y-auto space-y-1 font-mono">
            {events.length === 0 ? (
              <div className="py-6 text-center text-gray-500">
                No trace events recorded yet. Load, save, select a flow, or run Chat/Generate.
              </div>
            ) : (
              [...events].reverse().map((ev) => (
                <div
                  key={ev.id}
                  className="p-1.5 rounded bg-gray-100 dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className={`px-1 py-0.2 rounded text-[8px] uppercase font-bold ${SOURCE_BADGE[ev.source]}`}>
                        {ev.source}
                      </span>
                      <span
                        className={`truncate font-semibold ${
                          ev.status === 'error'
                            ? 'text-red-400'
                            : ev.status === 'warn'
                              ? 'text-amber-300'
                              : 'text-gray-900 dark:text-gray-200'
                        }`}
                      >
                        {ev.phase}
                      </span>
                    </div>
                    <span className="text-[8px] text-gray-500 shrink-0">
                      {ev.durationMs !== undefined ? `${ev.durationMs}ms` : ev.ts.slice(11, 19)}
                    </span>
                  </div>
                  {ev.detail && (
                    <div className="text-[9px] text-gray-500 dark:text-gray-400 break-words">
                      {ev.detail}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* WEBMCP TAB */}
      {tab === 'webmcp' && (
        <div className="space-y-2 text-[10px]">
          <div className="p-2 rounded bg-gray-100 dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 text-[9px] text-gray-600 dark:text-gray-400 leading-snug">
            Registers read-first canvas tools on{' '}
            <code className="text-emerald-400">navigator.modelContext</code> (when supported) and{' '}
            <code className="text-sky-400">window.__CANVAS_DEBUG__</code> for Playwright / browser agents.
          </div>

          <div className="space-y-1 max-h-44 overflow-y-auto">
            {(bridge?.listTools() || []).map((t) => (
              <div
                key={t.name}
                className="px-2 py-1.5 rounded bg-gray-100 dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="font-mono text-[10px] font-semibold text-gray-900 dark:text-gray-100 truncate">
                    {t.name}
                  </div>
                  <div className="text-[9px] text-gray-500 dark:text-gray-400 truncate">
                    {t.readOnly ? 'read-only' : 'view action'}
                  </div>
                </div>
                <button
                  type="button"
                  data-testid={`debug-run-tool-${t.name}`}
                  onClick={() => handleRunTool(t.name)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-700 hover:bg-neutral-600 text-white text-[9px] font-semibold shrink-0"
                >
                  <Play size={9} />
                  Run
                </button>
              </div>
            ))}
          </div>

          {toolOutput && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[9px] font-mono text-emerald-400">
                <span>{toolOutput.tool}()</span>
                <button
                  type="button"
                  onClick={() => setToolOutput(null)}
                  className="text-gray-400 hover:text-white"
                >
                  Clear
                </button>
              </div>
              <pre
                data-testid="debug-webmcp-output"
                className="text-[9px] bg-black text-emerald-400 p-2 rounded border border-neutral-800 overflow-auto max-h-40 font-mono"
              >
                {toolOutput.output}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* PATCH TAB */}
      {tab === 'patch' && (
        <div className="space-y-3">
          <div>
            <h4 className="text-[10px] font-bold text-gray-500 dark:text-gray-400 mb-1.5">
              SELECTED NODE
            </h4>
            <pre className="text-[9px] bg-gray-900 dark:bg-black text-green-400 p-2.5 rounded-lg overflow-auto max-h-40 font-mono">
              {JSON.stringify(
                activeObject
                  ? {
                      canvas: {
                        objectCount: snapshot.geometry.summary.objectCount,
                        x: Math.round(snapshot.camera.x),
                        y: Math.round(snapshot.camera.y),
                      },
                      type: activeObject.type,
                      name: activeObject.name,
                      position: { x: Math.round(activeObject.x), y: Math.round(activeObject.y) },
                      dimensions: {
                        width: Math.round(activeObject.width),
                        height: Math.round(activeObject.height),
                      },
                      zIndex: activeObject.zIndex,
                    }
                  : {
                      canvas: {
                        objectCount: snapshot.geometry.summary.objectCount,
                        x: Math.round(snapshot.camera.x),
                        y: Math.round(snapshot.camera.y),
                      },
                      activeObject: null,
                      message: 'No object selected',
                    },
                null,
                2,
              )}
            </pre>
          </div>

          <div>
            <h4 className="text-[10px] font-bold text-gray-500 dark:text-gray-400 mb-1.5">
              PATCH CANVAS
            </h4>
            <textarea
              id="patch-canvas-json"
              style={{ color: 'green', backgroundColor: 'rgb(0 0 0 / 1)' }}
              className="w-full min-h-[72px] max-h-36 p-2 rounded-lg border border-gray-300 dark:border-neutral-600 bg-gray-100 dark:bg-neutral-800 text-xs font-mono mb-2"
              placeholder="Paste JSON object here..."
              value={patchJson}
              onChange={(e) => onPatchJsonChange(e.target.value)}
            />
            {patchError && <div className="text-xs text-red-500 mb-2">{patchError}</div>}
            <button
              type="button"
              className="w-full py-1.5 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 transition-colors"
              onClick={onApplyPatchJson}
            >
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
