import React, { useState, useRef, useCallback, useReducer, useMemo } from 'react';
import { Stage, Layer, Line, Rect, Text as KonvaText, Group as KonvaGroup, Arrow as KonvaArrow } from 'react-konva';
import { AssetType, CanvasObject, Connection } from '../types';
import { ARCHITECTURE_COMPONENTS } from '../constants';
import { Trash2, Layers, Network, Server, Database, Cloud, Cpu, HardDrive, Globe, Smartphone, Monitor, Shield, Activity, Plus, ChevronDown, ChevronUp, ZoomIn, ZoomOut, RotateCcw, Undo2, Redo2, GitBranch, Scale, FileCode2, ZapOff, X, Boxes, Workflow, Pencil, PanelLeftClose, PanelLeftOpen, ArrowLeftRight, Tag as TagIcon } from 'lucide-react';
import { useAuth } from './AuthProvider';
import AuthProviders from './AuthProviders';
import { toast } from 'sonner';

import DraggableObject from './DraggableObject';
import ConnectionRenderer from './ConnectionRenderer';
import DesignGroupRenderer from './DesignGroupRenderer';
import NodeInspectorDrawer from './NodeInspectorDrawer';
import ArchitectureReviewDrawer, { type ReviewDrawerTab } from './ArchitectureReviewDrawer';
import dynamic from 'next/dynamic';
import FlowEditorDrawer from './FlowEditorDrawer';
import { recordCanvasDebugEvent } from '../lib/canvasDebugTrace';
import {
  computePostPatchViewportAdjustment,
  computeSmartNodePlacement,
  consumePendingCanvasPatch,
  hasPendingCanvasPatch,
  hasPendingFreshCanvasHandoff,
  type CanvasPatchProposal,
  type LiveCanvasContext,
  type SelectedCanvasConnection,
  type SelectedCanvasFlow,
} from '../lib/canvasCoBuild';
import type { NodeRuntimeSpec } from '../lib/nodeInspector';
import {
  extractCanvasFlows,
  simulateNodeOutage,
  extractArchitectureADRs,
  getConnectionEndpoints,
  upsertCanvasFlow,
  deleteCanvasFlow,
  upsertCustomADR,
  deleteADR,
  isArchNode,
  type ManualFlowDraft,
} from '../lib/architectureAnalysis';

const LazyCanvasDebugPanel = dynamic(
  () => import('./CanvasDebugPanel').then((mod) => mod.CanvasDebugPanel),
  { ssr: false },
);
import { Save } from 'lucide-react';
import { saveDesign, getDesign } from '../lib/designsClient';
import { uploadThumbnail } from '../app/actions/uploadThumbnail';
import { generateThumbnailFromStage } from '../lib/thumbnailGenerator';

import { useEffect } from 'react';
import { getDesignCache, getDesignCacheKey, setDesignCache, clearDesignCache } from '../lib/localCache';
import { buildForkContext, loadCanvasDesign } from '../lib/designCanvasLoad';
import {
  canvasHistoryReducer,
  createInitialCanvasHistoryState,
  type CanvasState,
} from '../lib/canvasReducer';
import { createDesign } from '@/app/actions/createDesign';
import { transformFromBackendSchema, transformToBackendSchema } from '../lib/schemaTransform';
import { ConnectionType, getConnectionTypesByCategory, getConnectionTypeDefinition, getDefaultConnectionData } from '../lib/connectionTypes';

interface CanvasToolProps {
  designId?: string | null;
  onTitleChange?: (title: string) => void;
  onAccessChange?: (access: { isOwner: boolean; isPublic: boolean }) => void;
  refreshCanvas?: number;
}

const CanvasTool: React.FC<CanvasToolProps> = ({ designId, onTitleChange, onAccessChange, refreshCanvas }) => {
  const { session, loading: authLoading } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [resetInteraction, setResetInteraction] = useState(0);
    // PATCH CANVAS panel state
    const [patchJson, setPatchJson] = useState('');
    const [patchError, setPatchError] = useState('');
  // Save state for feedback
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Centralized canvas state with unified Undo/Redo history stack
  const [historyState, dispatch] = useReducer(
    canvasHistoryReducer,
    {
      name: '',
      description: '',
      thumbnail: null,
      objects: [],
      connections: [],
      designGroups: [],
      x: 0,
      y: 0,
    },
    createInitialCanvasHistoryState,
  );
  const canvasState = historyState.present;
  const canUndo = historyState.past.length > 0;
  const canRedo = historyState.future.length > 0;

  // Key for localStorage cache
  const localCacheKey = getDesignCacheKey(designId, session?.user.id);
  const [loadedCacheKey, setLoadedCacheKey] = useState<string | null>(null);
  const canvasIdentity = useRef(localCacheKey);
  canvasIdentity.current = localCacheKey;
  const canvasReady = !authLoading && !loading && loadedCacheKey === localCacheKey && !loadError;

  const [activeName, setActiveName] = useState<string | null>(null);
  const [inspectedNodeName, setInspectedNodeName] = useState<string | null>(null);
  const [activeGroupId, setActiveGroupId] = useState<string | null>(null);
  const [activeFlowId, setActiveFlowId] = useState<string | null>(null);
  const [c4View, setC4View] = useState<'components' | 'groups'>('components');
  const [forceLinePattern, setForceLinePattern] = useState<'orthogonal' | 'curved' | null>('orthogonal');
  const [killedNodeName, setKilledNodeName] = useState<string | null>(null);
  const [reviewDrawerTab, setReviewDrawerTab] = useState<ReviewDrawerTab | null>(null);
  const [flowDraft, setFlowDraft] = useState<ManualFlowDraft | null>(null);
  const [editingFlowName, setEditingFlowName] = useState<string | null>(null);

  const anyRightDrawerOpen = Boolean(reviewDrawerTab || inspectedNodeName || flowDraft);

  const flows = useMemo(
    () => extractCanvasFlows(canvasState.objects, canvasState.connections, canvasState.context),
    [canvasState.objects, canvasState.connections, canvasState.context],
  );
  const activeFlow = useMemo(
    () => (activeFlowId ? flows.find((f) => f.id === activeFlowId) ?? null : null),
    [flows, activeFlowId],
  );
  const draftPreview = useMemo(() => {
    if (!flowDraft || flowDraft.nodeNames.length === 0) return null;
    const nodeSet = new Set(flowDraft.nodeNames);
    const edgeSet = new Set<number>();
    const stepMap: Record<number, number> = {};
    let step = 0;
    // Highlight edges matching consecutive draft hops first
    for (let i = 0; i < flowDraft.nodeNames.length - 1; i++) {
      const a = flowDraft.nodeNames[i];
      const b = flowDraft.nodeNames[i + 1];
      canvasState.connections.forEach((conn, idx) => {
        const { from, to } = getConnectionEndpoints(conn);
        if ((from === a && to === b) || (from === b && to === a)) {
          if (!edgeSet.has(idx)) {
            edgeSet.add(idx);
            stepMap[idx] = ++step;
          }
        }
      });
    }
    // Also highlight any other edge connecting two selected flow nodes
    canvasState.connections.forEach((conn, idx) => {
      const { from, to } = getConnectionEndpoints(conn);
      if (nodeSet.has(from) && nodeSet.has(to) && !edgeSet.has(idx)) {
        edgeSet.add(idx);
        stepMap[idx] = ++step;
      }
    });
    return { nodeSet, edgeSet, stepMap };
  }, [flowDraft, canvasState.connections]);
  const adrs = useMemo(
    () => extractArchitectureADRs(canvasState.objects, canvasState.connections, canvasState.context),
    [canvasState.objects, canvasState.connections, canvasState.context],
  );
  const outageSim = useMemo(
    () =>
      killedNodeName
        ? simulateNodeOutage(killedNodeName, canvasState.objects, canvasState.connections)
        : null,
    [killedNodeName, canvasState.objects, canvasState.connections],
  );
  const flowNodeSet = useMemo(
    () => draftPreview?.nodeSet ?? (activeFlow ? new Set(activeFlow.nodeNames) : null),
    [draftPreview, activeFlow],
  );
  const flowEdgeSet = useMemo(
    () => draftPreview?.edgeSet ?? (activeFlow ? new Set(activeFlow.connectionIndices) : null),
    [draftPreview, activeFlow],
  );
  const activeStepMap = useMemo(
    () => draftPreview?.stepMap ?? activeFlow?.stepMap ?? null,
    [draftPreview, activeFlow],
  );
  const brokenEdgeSet = useMemo(
    () => (outageSim ? new Set(outageSim.brokenConnectionIndices) : null),
    [outageSim],
  );
  const mitigatedEdgeSet = useMemo(
    () => (outageSim ? new Set(outageSim.mitigatedConnectionIndices) : null),
    [outageSim],
  );

  // Reset walkthrough/outage overlays when switching designs
  useEffect(() => {
    setActiveFlowId(null);
    setKilledNodeName(null);
    setC4View('components');
    setReviewDrawerTab(null);
    setFlowDraft(null);
    setEditingFlowName(null);
  }, [localCacheKey]);

  const [activeConnectionIndex, setActiveConnectionIndex] = useState<number | null>(null);

  const selectedConnection: SelectedCanvasConnection | null = useMemo(() => {
    if (activeConnectionIndex === null) return null;
    const conn = canvasState.connections[activeConnectionIndex];
    if (!conn) return null;
    const { from, to } = getConnectionEndpoints(conn);
    if (!from || !to) return null;
    const fromObj = canvasState.objects.find((o) => o.name === from);
    const toObj = canvasState.objects.find((o) => o.name === to);
    return {
      from,
      to,
      ...(fromObj?.displayName ? { fromDisplayName: fromObj.displayName } : {}),
      ...(toObj?.displayName ? { toDisplayName: toObj.displayName } : {}),
      ...(conn.name ? { label: conn.name } : {}),
      ...(conn.connectionType ? { connectionType: String(conn.connectionType) } : {}),
    };
  }, [activeConnectionIndex, canvasState.connections, canvasState.objects]);

  const selectedFlow: SelectedCanvasFlow | null = useMemo(() => {
    if (!activeFlow) return null;
    const objByName = new Map(canvasState.objects.map((o) => [o.name, o]));
    const orderedIndices = [...activeFlow.connectionIndices].sort(
      (a, b) => (activeFlow.stepMap[a] ?? 999) - (activeFlow.stepMap[b] ?? 999),
    );
    const steps: SelectedCanvasConnection[] = orderedIndices
      .map((idx) => {
        const conn = canvasState.connections[idx];
        if (!conn) return null;
        const { from, to } = getConnectionEndpoints(conn);
        if (!from || !to) return null;
        const fromObj = objByName.get(from);
        const toObj = objByName.get(to);
        return {
          from,
          to,
          ...(fromObj?.displayName ? { fromDisplayName: fromObj.displayName } : {}),
          ...(toObj?.displayName ? { toDisplayName: toObj.displayName } : {}),
          ...(conn.name ? { label: conn.name } : {}),
          ...(conn.connectionType ? { connectionType: String(conn.connectionType) } : {}),
        };
      })
      .filter((s): s is SelectedCanvasConnection => Boolean(s))
      .slice(0, 40);
    return {
      name: activeFlow.name,
      nodeNames: activeFlow.nodeNames.slice(0, 30),
      steps,
      ...(activeFlow.invariant ? { invariant: activeFlow.invariant.slice(0, 280) } : {}),
      ...(activeFlow.enforcement ? { enforcement: activeFlow.enforcement.slice(0, 280) } : {}),
      ...(activeFlow.recovery ? { recovery: activeFlow.recovery.slice(0, 280) } : {}),
    };
  }, [activeFlow, canvasState.connections, canvasState.objects]);

  useEffect(() => {
    if (!activeName) {
      setInspectedNodeName(null);
    }
    const activeObj = activeName
      ? canvasState.objects.find((o) => o.name === activeName)
      : undefined;
    window.dispatchEvent(
      new CustomEvent('nighutlabs:canvas-selection', {
        detail: {
          selectedNodeName: activeName,
          selectedNodeDisplayName: activeObj?.displayName || activeName || null,
          selectedConnection,
          selectedFlow,
        },
      }),
    );
  }, [activeName, selectedConnection, selectedFlow, canvasState.objects]);

  // Broadcast live in-memory canvas state (even when unsaved / ground zero) so Chat co-builder stays synced
  const liveCanvasRef = useRef<LiveCanvasContext>({ nodes: [], connections: [] });
  useEffect(() => {
    const liveCanvas: LiveCanvasContext = {
      ...(canvasState.name ? { name: canvasState.name } : {}),
      nodes: canvasState.objects.slice(0, 40).map((o) => ({
        name: o.name,
        ...(o.displayName ? { displayName: o.displayName } : {}),
        type: o.type,
        ...(typeof o.context?.purpose === 'string' && o.context.purpose.trim()
          ? { purpose: o.context.purpose.trim().slice(0, 240) }
          : {}),
      })),
      connections: canvasState.connections.slice(0, 80).map((c) => {
        const { from, to } = getConnectionEndpoints(c);
        return {
          from,
          to,
          ...(c.name ? { label: c.name } : {}),
          ...(c.connectionType ? { connectionType: String(c.connectionType) } : {}),
        };
      }),
      ...(activeName ? { selectedNodeName: activeName } : {}),
      ...(selectedConnection ? { selectedConnection } : {}),
      ...(selectedFlow ? { selectedFlow } : {}),
    };
    liveCanvasRef.current = liveCanvas;
    window.dispatchEvent(
      new CustomEvent('nighutlabs:live-canvas', { detail: liveCanvas }),
    );
  }, [canvasState.name, canvasState.objects, canvasState.connections, activeName, selectedConnection, selectedFlow]);

  useEffect(() => {
    const handleRequestLiveCanvas = () => {
      window.dispatchEvent(
        new CustomEvent('nighutlabs:live-canvas', { detail: liveCanvasRef.current }),
      );
    };
    window.addEventListener('nighutlabs:request-live-canvas', handleRequestLiveCanvas);
    return () => window.removeEventListener('nighutlabs:request-live-canvas', handleRequestLiveCanvas);
  }, []);
  const [hoveredConnectionIndex, setHoveredConnectionIndex] = useState<number | null>(null);
  const [editingConnectionIndex, setEditingConnectionIndex] = useState<number | null>(null);
  const [connectionEditWorldPos, setConnectionEditWorldPos] = useState<{ x: number; y: number } | null>(null);
  const [connectionEditOriginalName, setConnectionEditOriginalName] = useState<string>('');
  const connectionInlineInputRef = useRef<HTMLInputElement | null>(null);
  const [labelMode, setLabelMode] = useState<'all' | 'focus'>('all');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(true);
  const [selectedColor, setSelectedColor] = useState('#4ECDC4');
  const [selectedConnectionType, setSelectedConnectionType] = useState<ConnectionType>(ConnectionType.DEFAULT);
  const [showAllConnectionTypes, setShowAllConnectionTypes] = useState<boolean>(false);
  const [showDebugPanel, setShowDebugPanel] = useState<boolean>(false);
  const [dataProvenance, setDataProvenance] = useState<'server' | 'cache' | 'new' | 'dirty'>('new');
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setShowDebugPanel(new URLSearchParams(window.location.search).get('debug') === '1');
  }, []);
  const [isDraggingObject, setIsDraggingObject] = useState(false);
  const [designGroupsExpanded, setDesignGroupsExpanded] = useState(false);
  const [mobilePanelExpanded, setMobilePanelExpanded] = useState(false);
  const LEFT_PANEL_MIN = 220;
  const LEFT_PANEL_MAX = 480;
  const LEFT_PANEL_DEFAULT = 300;
  const [desktopPanelWidth, setDesktopPanelWidth] = useState<number>(LEFT_PANEL_DEFAULT);
  const [desktopPanelCollapsed, setDesktopPanelCollapsed] = useState<boolean>(false);
  const [isResizingLeftPanel, setIsResizingLeftPanel] = useState<boolean>(false);

  // Sync Konva canvas styling with the active Tailwind dark/light theme
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncTheme = () => setIsDarkMode(document.documentElement.classList.contains('dark'));
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  // Keep inline connection editor state aligned with valid selection
  useEffect(() => {
    if (
      editingConnectionIndex !== null &&
      (editingConnectionIndex < 0 || editingConnectionIndex >= canvasState.connections.length)
    ) {
      setEditingConnectionIndex(null);
      setConnectionEditWorldPos(null);
    }
    if (
      activeConnectionIndex !== null &&
      (activeConnectionIndex < 0 || activeConnectionIndex >= canvasState.connections.length)
    ) {
      setActiveConnectionIndex(null);
    }
  }, [activeConnectionIndex, editingConnectionIndex, canvasState.connections.length]);

  const updateConnectionByIndex = useCallback(
    (index: number, updates: Partial<Connection>) => {
      dispatch({ type: 'UPDATE_CONNECTION', index, updates });
    },
    [],
  );

  const startConnectionInlineEdit = useCallback(
    (index: number, worldPos: { x: number; y: number }) => {
      const targetConn = canvasState.connections[index];
      if (!targetConn) return;
      setActiveConnectionIndex(index);
      setActiveName(null);
      setActiveGroupId(null);
      setEditingTextName(null);
      setTextInputPosition(null);
      setConnectionEditOriginalName(targetConn.name || '');
      setEditingConnectionIndex(index);
      setConnectionEditWorldPos(worldPos);
      requestAnimationFrame(() => {
        connectionInlineInputRef.current?.focus();
        connectionInlineInputRef.current?.select();
      });
    },
    [canvasState.connections],
  );

  const reverseConnectionDirection = useCallback(
    (index: number) => {
      const targetConn = canvasState.connections[index];
      if (!targetConn) return;
      dispatch({
        type: 'UPDATE_CONNECTION',
        index,
        updates: {
          from: targetConn.to,
          to: targetConn.from,
          fromPoint: targetConn.toPoint,
          toPoint: targetConn.fromPoint,
        },
      });
    },
    [canvasState.connections],
  );

  // Hydrate desktop left-panel preferences from localStorage after mount (SSR-safe)
  useEffect(() => {
    try {
      const savedWidth = Number(localStorage.getItem('nighutlabs:left-panel-width'));
      if (Number.isFinite(savedWidth) && savedWidth >= LEFT_PANEL_MIN && savedWidth <= LEFT_PANEL_MAX) {
        setDesktopPanelWidth(savedWidth);
      }
      if (localStorage.getItem('nighutlabs:left-panel-collapsed') === 'true') {
        setDesktopPanelCollapsed(true);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleDesktopPanelCollapsed = useCallback(() => {
    setDesktopPanelCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('nighutlabs:left-panel-collapsed', String(next));
      } catch {
        // Ignore storage access errors
      }
      return next;
    });
  }, []);

  const handleLeftPanelResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      const startX = e.clientX;
      const startWidth = desktopPanelWidth;
      let latestWidth = startWidth;
      setIsResizingLeftPanel(true);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const onMouseMove = (moveEvent: MouseEvent) => {
        const nextWidth = Math.min(
          LEFT_PANEL_MAX,
          Math.max(LEFT_PANEL_MIN, Math.round(startWidth + (moveEvent.clientX - startX))),
        );
        latestWidth = nextWidth;
        setDesktopPanelWidth(nextWidth);
      };

      const onMouseUp = () => {
        setIsResizingLeftPanel(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        try {
          localStorage.setItem('nighutlabs:left-panel-width', String(latestWidth));
        } catch {
          // Ignore storage access errors
        }
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [desktopPanelWidth],
  );

  const resetDesktopPanelWidth = useCallback(() => {
    setDesktopPanelWidth(LEFT_PANEL_DEFAULT);
    try {
      localStorage.setItem('nighutlabs:left-panel-width', String(LEFT_PANEL_DEFAULT));
    } catch {
      // Ignore storage access errors
    }
  }, []);
  
  // Track group drag state for real-time visual updates
  const [groupDragState, setGroupDragState] = useState<{
    groupId: string;
    objectNames: string[];
    offsetX: number;
    offsetY: number;
  } | null>(null);
  // Track single-node drag offset so connected arrows follow smoothly in real time
  const [nodeDragState, setNodeDragState] = useState<{
    objectName: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const handleUndo = useCallback(() => {
    if (!canUndo) return;
    dispatch({ type: 'UNDO' });
    setDataProvenance('dirty');
    setActiveName(null);
    setActiveGroupId(null);
    setActiveConnectionIndex(null);
    setEditingConnectionIndex(null);
    setConnectionEditWorldPos(null);
    recordCanvasDebugEvent({
      source: 'canvas',
      phase: 'undo',
      status: 'ok',
      detail: `Undo (${historyState.past.length - 1} remaining)`,
    });
  }, [canUndo, historyState.past.length]);

  const handleRedo = useCallback(() => {
    if (!canRedo) return;
    dispatch({ type: 'REDO' });
    setDataProvenance('dirty');
    setActiveName(null);
    setActiveGroupId(null);
    setActiveConnectionIndex(null);
    setEditingConnectionIndex(null);
    setConnectionEditWorldPos(null);
    recordCanvasDebugEvent({
      source: 'canvas',
      phase: 'redo',
      status: 'ok',
      detail: `Redo (${historyState.future.length - 1} remaining)`,
    });
  }, [canRedo, historyState.future.length]);

  // Bind keyboard shortcuts: Cmd/Ctrl+Z (Undo), Cmd+Shift+Z / Ctrl+Y (Redo), Delete/Backspace
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger canvas shortcuts if typing in an input, textarea, or contentEditable
      const activeEl = document.activeElement;
      const isEditing = activeEl && (
        activeEl.tagName === 'INPUT' ||
        activeEl.tagName === 'TEXTAREA' ||
        (activeEl as HTMLElement).isContentEditable
      );
      if (isEditing) return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && !e.altKey) {
        const lower = e.key.toLowerCase();
        if (lower === 'z') {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
          return;
        }
        if (lower === 'y' && e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          handleRedo();
          return;
        }
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (activeName) {
          removeObject(activeName);
        } else if (activeGroupId) {
          removeDesignGroup(activeGroupId);
        } else if (activeConnectionIndex !== null) {
          removeConnection(activeConnectionIndex);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeName, activeGroupId, activeConnectionIndex, handleUndo, handleRedo]);

  useEffect(() => {
    if (authLoading) return;
    let current = true;
    setLoading(true);
    setLoadError(null);
    setLoadedCacheKey(null);
    setSaving(false);
    setSaveSuccess(false);
    setActiveName(null);
    setActiveGroupId(null);
    setActiveConnectionIndex(null);
    setGroupDragState(null);
    dispatch({ type: 'RESET' });
    onTitleChange?.('');
    if (!designId || designId === 'new') {
      const pendingHandoff =
        typeof window !== 'undefined' &&
        (hasPendingCanvasPatch(window.sessionStorage) ||
          hasPendingFreshCanvasHandoff(window.sessionStorage));
      const anonNewKey = getDesignCacheKey('new', null);
      let cached = pendingHandoff ? null : getDesignCache<CanvasState>(localCacheKey);
      if (!pendingHandoff && !cached && session?.user.id && anonNewKey !== localCacheKey) {
        const anonCached = getDesignCache<CanvasState>(anonNewKey);
        if (anonCached) {
          cached = anonCached;
          setDesignCache(localCacheKey, anonCached);
          clearDesignCache(anonNewKey);
        }
      }
      if (cached) {
        dispatch({ type: 'SET_STATE', payload: cached, clearHistory: true });
        setDataProvenance('cache');
        recordCanvasDebugEvent({
          source: 'load',
          phase: 'cache-restored',
          status: 'ok',
          designId: 'new',
          detail: `${cached.objects?.length ?? 0} objects from local cache`,
        });
      } else {
        setDataProvenance('new');
        recordCanvasDebugEvent({ source: 'load', phase: 'new-canvas', status: 'info', designId: 'new' });
      }
      setLoadedCacheKey(localCacheKey);
      setLoading(false);
    } else {
      const loadStartedAt = Date.now();
      const anonymousKey = session?.user.id ? getDesignCacheKey(designId, null) : undefined;
      loadCanvasDesign(
        localCacheKey,
        () => getDesign(designId, session?.access_token),
        !refreshCanvas,
        anonymousKey,
      )
        .then((result) => {
          if (!current) return;
          if (result.success && result.data) {
            dispatch({ type: 'SET_STATE', payload: result.data, clearHistory: true });
            setDataProvenance(result.promotedAnonymousDraft ? 'cache' : 'server');
            recordCanvasDebugEvent({
              source: 'load',
              phase: result.promotedAnonymousDraft ? 'cache-restored' : 'loaded',
              status: 'ok',
              designId,
              durationMs: Date.now() - loadStartedAt,
              detail: `${result.data.objects.length} nodes · ${result.data.connections.length} edges`,
            });
            if (result.promotedAnonymousDraft) {
              toast.info(
                result.data.isOwner === false
                  ? 'Local edits restored — click Save Copy to save to your account.'
                  : 'Local edits restored — click Save to persist.',
              );
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                if (url.searchParams.has('fork')) {
                  url.searchParams.delete('fork');
                  window.history.replaceState({}, '', url.toString());
                }
              }
            }
          } else {
            recordCanvasDebugEvent({
              source: 'load',
              phase: 'error',
              status: 'error',
              designId,
              durationMs: Date.now() - loadStartedAt,
              detail: result.error || 'Failed to load design',
            });
            setLoadError(result.error || 'Failed to load design');
          }
        })
        .catch(() => {
          if (current) {
            recordCanvasDebugEvent({
              source: 'load',
              phase: 'error',
              status: 'error',
              designId,
              durationMs: Date.now() - loadStartedAt,
              detail: 'Network/access error loading design',
            });
            setLoadError('Failed to load design. Sign in if this is a private draft.');
          }
        })
        .finally(() => {
          if (!current) return;
          setLoadedCacheKey(localCacheKey);
          setLoading(false);
        });
    }
    return () => { current = false; };
  }, [designId, localCacheKey, authLoading, session?.access_token, onTitleChange, refreshCanvas]);

  const isReadOnlyShowcase = Boolean(
    designId &&
    designId !== 'new' &&
    (!session?.access_token || canvasState.isOwner === false),
  );

  // Sync cache and onTitleChange on every canvasState change
  useEffect(() => {
    if (authLoading || loadedCacheKey !== localCacheKey) return;
    if (onTitleChange) onTitleChange(canvasState.name);
    if (onAccessChange) {
      onAccessChange({
        isOwner: canvasState.isOwner !== false && Boolean(session?.access_token),
        isPublic: Boolean(canvasState.isPublic),
      });
    }
    // Persist edits locally in browser cache (server Save remains owner-only)
    if ((canvasState.objects && canvasState.objects.length > 0) || (canvasState.connections && canvasState.connections.length > 0)) {
      setDesignCache(localCacheKey, canvasState);
    }
  }, [canvasState, onTitleChange, onAccessChange, authLoading, loadedCacheKey, localCacheKey, session?.access_token]);

  // Save handler (saves owned designs via PUT, or forks non-owned public designs via POST)
  const handleSave = async () => {
    const shouldFork = Boolean(designId && designId !== 'new' && canvasState.isOwner === false);
    if (!session) {
      if ((canvasState.objects && canvasState.objects.length > 0) || (canvasState.connections && canvasState.connections.length > 0)) {
        setDesignCache(localCacheKey, canvasState);
      }
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        if (designId && designId !== 'new') {
          url.searchParams.set('fork', '1');
        }
        const fullPath = url.pathname + url.search;
        window.location.href = `/login?redirect=${encodeURIComponent(fullPath)}`;
        return;
      }
      setShowAuthModal(true);
      return;
    }

    setSaving(true);
    setSaveSuccess(false);
    const saveStartedAt = Date.now();
    const id = designId || canvasState.id;
    recordCanvasDebugEvent({
      source: 'save',
      phase: shouldFork ? 'fork-start' : 'start',
      status: 'info',
      designId: id || 'new',
      detail: `${canvasState.objects.length} nodes · ${canvasState.connections.length} edges`,
    });
    const accessToken = session?.access_token;
    const isCurrentSave = () => canvasIdentity.current === localCacheKey;
    
    try {
      // Step 1: First, create or update the design to get an ID (if needed)
      let result;
      let newId = id;
      const forkRunToken =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}`;
      
      // Transform to new backend schema
      const backendSchema = transformToBackendSchema({
        name: canvasState.name || 'Untitled Design',
        description: canvasState.description || '',
        thumbnail: shouldFork ? null : canvasState.thumbnail, // Fresh thumbnail uploaded below for forks
        context: shouldFork ? buildForkContext(canvasState.context, forkRunToken) : canvasState.context,
        objects: canvasState.objects,
        connections: canvasState.connections,
        designGroups: canvasState.designGroups,
      });
      
      // Send the flattened backend schema directly (no nested 'data' field)
      const payload = backendSchema;
      
      if (!id || id === 'new' || shouldFork) {
        result = await createDesign({ ...payload }, accessToken);
        if (!isCurrentSave()) return;
        if (result.success && result.id) {
          newId = result.id;
          clearDesignCache(localCacheKey);
          // Update the URL to use the new id
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.set('id', result.id);
            url.searchParams.delete('fork');
            window.history.replaceState({}, '', url.toString());
          }
          // Update state with the new owned ID
          dispatch({
            type: 'SET_STATE',
            payload: {
              id: newId,
              isOwner: true,
              isPublic: false,
              context: payload.context as Record<string, unknown> | undefined,
            },
          });
          if (shouldFork) {
            toast.success('Saved a copy to your account!');
          }
        }
      } else {
        result = await saveDesign({ ...payload }, id, accessToken);
        if (!isCurrentSave()) return;
      }
      
      if (!result.success){
        recordCanvasDebugEvent({
          source: 'save',
          phase: 'error',
          status: 'error',
          designId: newId || id || 'new',
          durationMs: Date.now() - saveStartedAt,
          detail: result.error || 'Save failed',
        });
        toast.error(result.error || 'Failed to create/save design');
        setSaving(false);
        return;
      }

      // Step 2: Generate and upload thumbnail if we have a stage ref and design ID
      if (stageRef.current && newId && newId !== 'new') {
        try {
          // Generate thumbnail from Konva stage
          const thumbnailBlob = await generateThumbnailFromStage(stageRef.current, {
            width: 400,
            height: 300,
            quality: 0.8,
          });
          if (!isCurrentSave()) return;
          
          // Convert blob to base64
          const reader = new FileReader();
          const base64Promise = new Promise<string>((resolve, reject) => {
            reader.onloadend = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(thumbnailBlob);
          });
          
          const base64Data = await base64Promise;
          if (!isCurrentSave()) return;
          
          // Upload thumbnail to backend
          const uploadResult = await uploadThumbnail(newId, base64Data, accessToken);
          if (!isCurrentSave()) return;
          
          if (uploadResult.success && uploadResult.url) {
            // Update local state with new thumbnail URL
            dispatch({ type: 'SET_STATE', payload: { thumbnail: uploadResult.url } });
            toast.success('Design and thumbnail saved successfully!');
          } else {
            // Design saved but thumbnail upload failed - still consider it a success
            toast.success('Design saved! (Thumbnail upload skipped)');
            console.warn('Thumbnail upload skipped:', uploadResult.error);
          }
        } catch (thumbnailError) {
          if (!isCurrentSave()) return;
          // Design saved but thumbnail generation failed - still consider it a success
          console.warn('Failed to generate/upload thumbnail:', thumbnailError);
          toast.success('Design saved! (Thumbnail generation failed)');
        }
      } else {
        toast.success('Design saved successfully!');
      }
      
      setSaving(false);
      setSaveSuccess(result.success);
      setTimeout(() => setSaveSuccess(false), 1200);
      
      // Clear localStorage cache after successful save
      if (result.success) {
        clearDesignCache(localCacheKey);
        setDataProvenance('server');
        recordCanvasDebugEvent({
          source: 'save',
          phase: 'complete',
          status: 'ok',
          designId: newId || id || 'new',
          durationMs: Date.now() - saveStartedAt,
        });
      }
    } catch (e) {
      if (!isCurrentSave()) return;
      setSaving(false);
      setSaveSuccess(false);
      toast.error('Failed to save design');
      console.error('Save error:', e);
    }
  };
  const [editingTextName, setEditingTextName] = useState<string | null>(null);
  const [textInputPosition, setTextInputPosition] = useState<{ x: number; y: number } | null>(null);
  // Group name editing state
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameInputPosition, setGroupNameInputPosition] = useState<{ x: number; y: number } | null>(null);
  const groupNameInputRef = useRef<HTMLInputElement>(null);
  const [isDraggingConnection, setIsDraggingConnection] = useState(false);
  const [connectionDragStart, setConnectionDragStart] = useState<{
    objName: string; anchorPosition: string; x: number; y: number;
  } | null>(null);
  const [connectionDragEnd, setConnectionDragEnd] = useState<{ x: number; y: number } | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  const stageRef = useRef<any>(null);
  const layerRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [stageDimensions, setStageDimensions] = useState({ width: 0, height: 0 });
  
  // Zoom/scale state for pinch and wheel zoom
  const [scale, setScale] = useState(1);
  const SCALE_MIN = 0.25;
  const SCALE_MAX = 3;
  const SCALE_STEP = 0.1;

  // Set default zoom for mobile devices on empty canvas (0.8)
  useEffect(() => {
    // Basic mobile detection
    const isMobile = typeof window !== 'undefined' && /Mobi|Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
    if (isMobile) {
      setScale(1 - 2 * SCALE_STEP);
    }
  }, []);
  
  // Refs for pinch zoom gesture tracking
  const lastCenter = useRef<{ x: number; y: number } | null>(null);
  const lastDist = useRef<number>(0);

  const addObject = (type: AssetType, content: string = '') => {
    const name = Math.random().toString(36).substr(2, 9);
    // Find the first non-overlapping grid slot so adding multiple components forms a clean row
    const colStep = 170;
    const rowStep = 145;
    const startX = 120;
    const startY = 140;
    let slotX = startX;
    let slotY = startY;
    for (let slot = 0; slot < 80; slot++) {
      const candidateX = startX + (slot % 5) * colStep;
      const candidateY = startY + Math.floor(slot / 5) * rowStep;
      const collides = canvasState.objects.some((existing) => {
        if (existing.type === 'line' || existing.type === 'arrow') return false;
        const ew = existing.width || 112;
        const eh = existing.height || 92;
        return (
          candidateX < existing.x + ew + 24 &&
          candidateX + 112 + 24 > existing.x &&
          candidateY < existing.y + eh + 24 &&
          candidateY + 92 + 24 > existing.y
        );
      });
      if (!collides) {
        slotX = candidateX;
        slotY = candidateY;
        break;
      }
    }
    const baseObj = {
      name,
      type,
      x: slotX,
      y: slotY,
      content: content || (type === 'text' ? 'New Text Idea' : ''),
      zIndex: canvasState.objects.length + 1,
    };
    let newObj: CanvasObject;
    switch (type) {
      case 'text':
        newObj = { ...baseObj, width: 200, height: 60, color: '#000000' };
        break;
      case 'line':
        newObj = { 
          ...baseObj, 
          width: 150, 
          height: 2, 
          color: selectedColor,
          points: [0, 0, 150, 0] // horizontal line
        };
        break;
      case 'arrow':
        newObj = { 
          ...baseObj, 
          width: 150, 
          height: 20, 
          color: selectedColor,
          points: [0, 10, 150, 10], // horizontal arrow
          content: 'arrow'
        };
        break;
      case 'circle':
        newObj = { ...baseObj, width: 80, height: 80, color: selectedColor };
        break;
      case 'rectangle':
        newObj = { ...baseObj, width: 120, height: 80, color: selectedColor };
        break;
      case 'triangle':
        newObj = { ...baseObj, width: 100, height: 100, color: selectedColor };
        break;
      case 'color':
        newObj = { ...baseObj, width: 100, height: 100, color: content || selectedColor };
        break;
      // Architectural components
      case 'api-gateway':
      case 'microservice':
      case 'database':
      case 'cache':
      case 'message-queue':
      case 'load-balancer':
      case 'storage':
      case 'cdn':
      case 'lambda':
      case 'container':
      case 'kubernetes':
      case 'cloud':
      case 'server':
      case 'user':
      case 'mobile-app':
      case 'web-app':
      case 'firewall':
      case 'monitor':
      case 'text-box':
      case 'llm':
      case 'slm':
      case 'vllm':
      case 'llmd':
      case 'kv-cache':
      case 'vector-db':
      case 'agent-orchestrator':
      case 'guardrail':
      case 'model-router':
      case 'embedding-model':
        const componentDef = ARCHITECTURE_COMPONENTS[type as keyof typeof ARCHITECTURE_COMPONENTS];
        newObj = {
          ...baseObj,
          // Uniform crisp card proportions for all standard architecture nodes (keep text-box wide)
          width: type === 'text-box' ? (componentDef?.width || 180) : 112,
          height: type === 'text-box' ? (componentDef?.height || 80) : 92,
          color: componentDef?.color || selectedColor,
          // For text-box, start with empty content for user to add text
          // For other components, use the component label
          content: type === 'text-box' ? '' : (componentDef?.label || type)
        };
        break;
      case 'image':
      case 'svg':
      default:
        newObj = { 
          ...baseObj, 
          width: 100, 
          height: 100, 
          color: selectedColor 
        };
    }
    dispatch({ type: 'ADD_OBJECT', payload: newObj });
    setActiveName(name);
  };

  const draggedNodeGroupIdRef = useRef<string | null>(null);

  const updateObject = (name: string, updates: Partial<CanvasObject>) => {
    dispatch({ type: 'UPDATE_OBJECT', name, updates });
    // If a member node moved outside its owning DesignGroup, auto-expand the group cleanly around it
    if (
      (typeof updates.x === 'number' || typeof updates.y === 'number') &&
      canvasState.designGroups.length > 0
    ) {
      const targetObj = canvasState.objects.find((o) => o.name === name);
      const groupId = draggedNodeGroupIdRef.current;
      if (targetObj && groupId) {
        const group = canvasState.designGroups.find((g) => g.id === groupId);
        if (group) {
          const gx = group.uidata?.x ?? 0;
          const gy = group.uidata?.y ?? 0;
          const gw = group.uidata?.width ?? 200;
          const gh = group.uidata?.height ?? 150;
          const nx = typeof updates.x === 'number' ? updates.x : targetObj.x;
          const ny = typeof updates.y === 'number' ? updates.y : targetObj.y;
          const nw = updates.width ?? targetObj.width ?? 112;
          const nh = updates.height ?? targetObj.height ?? 92;
          const padX = 24;
          const padTop = 34;
          const padBottom = 24;
          const newX = Math.min(gx, nx - padX);
          const newY = Math.min(gy, ny - padTop);
          const newRight = Math.max(gx + gw, nx + nw + padX);
          const newBottom = Math.max(gy + gh, ny + nh + padBottom);
          const newW = newRight - newX;
          const newH = newBottom - newY;
          if (newX !== gx || newY !== gy || newW !== gw || newH !== gh) {
            dispatch({
              type: 'UPDATE_DESIGN_GROUP',
              id: groupId,
              recordHistory: false,
              updates: {
                uidata: {
                  ...group.uidata,
                  x: newX,
                  y: newY,
                  width: newW,
                  height: newH,
                },
              },
            });
          }
        }
      }
    }
  };

  const removeObject = (name: string) => {
    dispatch({ type: 'REMOVE_OBJECT', name });
    setActiveName(null);
    if (inspectedNodeName === name) setInspectedNodeName(null);
  };

  const removeDesignGroup = (id: string) => {
    dispatch({ type: 'REMOVE_DESIGN_GROUP', id });
    setActiveGroupId(null);
  };

  const removeConnection = (index: number) => {
    dispatch({ type: 'REMOVE_CONNECTION', id: String(index) });
    setActiveConnectionIndex(null);
  };

  // Add a new design group to the canvas
  const addDesignGroup = () => {
    const id = `group-${Math.random().toString(36).substr(2, 9)}`;
    const groupIndex = canvasState.designGroups.length;
    const groupColors = ['#607D8B', '#FF9800', '#2196F3', '#4CAF50', '#9C27B0', '#F44336', '#00BCD4', '#795548'];
    const newGroup = {
      id,
      name: `Group ${groupIndex + 1}`,
      displayName: `Group ${groupIndex + 1}`,
      description: '',
      uidata: {
        x: 100 + (groupIndex * 50) % 200,
        y: 100 + (groupIndex * 50) % 150,
        width: 200,
        height: 150,
        borderColor: groupColors[groupIndex % groupColors.length],
        borderThickness: 2,
        borderStyle: 'dashed' as const,
      },
      designs: [],
    };
    dispatch({ type: 'ADD_DESIGN_GROUP', payload: newGroup });
    setActiveGroupId(id);
  };

  const isOverlappedByHigher = useCallback((id: string, self: CanvasObject) => {
    return canvasState.objects.some(other => {
      if (other.name === id) return false;
      if (other.zIndex <= self.zIndex) return false;
      const buffer = 0;
      return (
        self.x < other.x + other.width + buffer &&
        self.x + self.width > other.x - buffer &&
        self.y < other.y + other.height + buffer &&
        self.y + self.height > other.y - buffer
      );
    });
  }, [canvasState.objects]);

  // Helper to get anchor point position in absolute coordinates
  const getAnchorPosition = (objName: string, position: string) => {
    const obj = canvasState.objects.find(o => o.name === objName);
    if (!obj) return { x: 0, y: 0 };
    let x = obj.x;
    let y = obj.y;
    if (obj.type === 'line' || obj.type === 'arrow') {
      const points = obj.points || [0, 0, obj.width, 0];
      if (position === 'start') {
        x += points[0];
        y += points[1];
      } else {
        x += points[2];
        y += points[3];
      }
    } else {
      switch (position) {
        case 'top':
          x += obj.width / 2;
          break;
        case 'right':
          x += obj.width;
          y += obj.height / 2;
          break;
        case 'bottom':
          x += obj.width / 2;
          y += obj.height;
          break;
        case 'left':
          y += obj.height / 2;
          break;
      }
    }
    return { x, y };
  };

  // Handler for starting a connection drag from an anchor
  const handleAnchorDragStart = (objName: string, anchorPosition: string, x: number, y: number) => {
    setIsDraggingConnection(true);
    setConnectionDragStart({ objName, anchorPosition, x, y });
    setConnectionDragEnd({ x, y });
  };

  // Handler for dragging the connection line
  const handleConnectionDrag = (x: number, y: number) => {
    if (isDraggingConnection) {
      setConnectionDragEnd({ x, y });
    }
  };

  // Helper to get all anchor points for an object
  const getObjectAnchorPoints = (obj: CanvasObject) => {
    const points: { x: number; y: number; position: string }[] = [];
    if (obj.type === 'line' || obj.type === 'arrow') {
      const linePoints = obj.points || [0, 0, obj.width, 0];
      points.push(
        { x: obj.x + linePoints[0], y: obj.y + linePoints[1], position: 'start' },
        { x: obj.x + linePoints[2], y: obj.y + linePoints[3], position: 'end' }
      );
    } else {
      points.push(
        { x: obj.x + obj.width / 2, y: obj.y, position: 'top' },
        { x: obj.x + obj.width, y: obj.y + obj.height / 2, position: 'right' },
        { x: obj.x + obj.width / 2, y: obj.y + obj.height, position: 'bottom' },
        { x: obj.x, y: obj.y + obj.height / 2, position: 'left' }
      );
    }
    return points;
  };

  // Helper to find nearest anchor point on target object
  const findNearestAnchor = (targetObj: CanvasObject, x: number, y: number) => {
    const anchors = getObjectAnchorPoints(targetObj);
    let nearestAnchor = anchors[0];
    let minDistance = Infinity;
    anchors.forEach(anchor => {
      const distance = Math.sqrt(
        Math.pow(anchor.x - x, 2) + Math.pow(anchor.y - y, 2)
      );
      if (distance < minDistance) {
        minDistance = distance;
        nearestAnchor = anchor;
      }
    });
    return nearestAnchor.position;
  };

  // Helper to find optimal anchor points between two objects for minimal turns
  const findOptimalAnchors = (fromObj: CanvasObject, toObj: CanvasObject): { fromPoint: string; toPoint: string } => {
    // Calculate center points
    const fromCenter = {
      x: fromObj.x + fromObj.width / 2,
      y: fromObj.y + fromObj.height / 2
    };
    const toCenter = {
      x: toObj.x + toObj.width / 2,
      y: toObj.y + toObj.height / 2
    };
    
    const dx = toCenter.x - fromCenter.x;
    const dy = toCenter.y - fromCenter.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    
    // Determine primary direction (horizontal or vertical)
    if (absDx > absDy) {
      // Primarily horizontal layout
      if (dx > 0) {
        // Target is to the right
        return { fromPoint: 'right', toPoint: 'left' };
      } else {
        // Target is to the left
        return { fromPoint: 'left', toPoint: 'right' };
      }
    } else {
      // Primarily vertical layout
      if (dy > 0) {
        // Target is below
        return { fromPoint: 'bottom', toPoint: 'top' };
      } else {
        // Target is above
        return { fromPoint: 'top', toPoint: 'bottom' };
      }
    }
  };

  // Helper to update all connections involving an object with optimal anchor points
  const updateConnectionAnchors = (objName: string) => {
    const obj = canvasState.objects.find(o => o.name === objName);
    if (!obj) return;

    // Find all connections involving this object
    canvasState.connections.forEach((conn, idx) => {
      const { from, to } = getConnectionEndpoints(conn);
      if (from !== objName && to !== objName) return;

      const fromObj = canvasState.objects.find(o => o.name === from);
      const toObj = canvasState.objects.find(o => o.name === to);
      
      if (fromObj && toObj) {
        const optimalAnchors = findOptimalAnchors(fromObj, toObj);
        
        // Update the connection with optimal anchor points
        dispatch({
          type: 'UPDATE_CONNECTION',
          index: idx,
          updates: {
            fromPoint: optimalAnchors.fromPoint,
            toPoint: optimalAnchors.toPoint
          }
        });
      }
    });
  };

  // Handler for ending a connection drag
  const handleAnchorDragEnd = (x: number, y: number) => {
    if (!isDraggingConnection || !connectionDragStart) return;

    const targetObj = canvasState.objects.find(obj => {
      if (obj.name === connectionDragStart.objName) return false;
      return (
        x >= obj.x &&
        x <= obj.x + obj.width &&
        y >= obj.y &&
        y <= obj.y + obj.height
      );
    });

    if (targetObj) {
      // Create connection between existing objects
      const sourceObj = canvasState.objects.find(o => o.name === connectionDragStart.objName);
      if (!sourceObj) return;
      
      // Use optimal anchors for minimal turns
      const optimalAnchors = findOptimalAnchors(sourceObj, targetObj);
      
      const typeDef = getConnectionTypeDefinition(selectedConnectionType);
      const defaultStyle = typeDef?.defaultStyle;
      const defaultData = getDefaultConnectionData(selectedConnectionType);
      const nextConnectionIndex = canvasState.connections.length;
      
      dispatch({
        type: 'ADD_CONNECTION',
        payload: {
          name: '',
          connectionType: selectedConnectionType,
          connectionData: defaultData,
          from: connectionDragStart.objName,
          to: targetObj.name,
          fromPoint: optimalAnchors.fromPoint,
          toPoint: optimalAnchors.toPoint,
          uidata: {
            borderColor: defaultStyle?.borderColor || '#3B82F6',
            borderThickness: defaultStyle?.borderThickness || 2,
            borderStyle: defaultStyle?.borderStyle || 'solid',
            arrowType: defaultStyle?.arrowType,
            linePattern: forceLinePattern || 'orthogonal',
          },
        }
      });
      setActiveName(null);
      setActiveGroupId(null);
      setActiveConnectionIndex(nextConnectionIndex);
    } else {
      // No target found - duplicate the source object at cursor position
      const sourceObj = canvasState.objects.find(o => o.name === connectionDragStart.objName);
      if (sourceObj) {
        const newName = sourceObj.name + '-' + Math.random().toString(36).substr(2, 5);
        const newObj: CanvasObject = {
          ...sourceObj,
          name: newName,
          x: x - sourceObj.width / 2,
          y: y - sourceObj.height / 2,
          zIndex: canvasState.objects.length + 1,
        };
        
        // Use optimal anchors for minimal turns
        const optimalAnchors = findOptimalAnchors(sourceObj, newObj);
        
        const typeDef = getConnectionTypeDefinition(selectedConnectionType);
        const defaultStyle = typeDef?.defaultStyle;
        const defaultData = getDefaultConnectionData(selectedConnectionType);
        
        dispatch({ type: 'ADD_OBJECT', payload: newObj });
        dispatch({
          type: 'ADD_CONNECTION',
          recordHistory: false,
          payload: {
            name: '',
            connectionType: selectedConnectionType,
            connectionData: defaultData,
            from: connectionDragStart.objName,
            to: newName,
            fromPoint: optimalAnchors.fromPoint,
            toPoint: optimalAnchors.toPoint,
            uidata: {
              borderColor: defaultStyle?.borderColor || '#3B82F6',
              borderThickness: defaultStyle?.borderThickness || 2,
              borderStyle: defaultStyle?.borderStyle || 'solid',
              arrowType: defaultStyle?.arrowType,
              linePattern: forceLinePattern || 'orthogonal',
            },
          }
        });
        setActiveName(newName);
      }
    }

    setIsDraggingConnection(false);
    setConnectionDragStart(null);
    setConnectionDragEnd(null);
    setResetInteraction((v) => v + 1);
  };

  // Handler for when a design group drag starts
  const handleGroupDragStart = (groupId: string, objectNames: string[]) => {
    setActiveGroupId(groupId);
    setActiveName(null); // Deselect any selected object
    setActiveConnectionIndex(null); // Deselect any selected connection
    setGroupDragState({
      groupId,
      objectNames,
      offsetX: 0,
      offsetY: 0,
    });
  };

  // Handler for when a design group is being dragged (real-time)
  const handleGroupDragMove = (groupId: string, deltaX: number, deltaY: number) => {
    setGroupDragState(prev => {
      if (!prev || prev.groupId !== groupId) return prev;
      return {
        ...prev,
        offsetX: deltaX,
        offsetY: deltaY,
      };
    });
  };

  // Handler for when a design group drag ends
  const handleGroupDragEnd = (groupId: string, deltaX: number, deltaY: number, objectNames: string[]) => {
    // Clear the visual drag state first
    setGroupDragState(null);
    
    if (deltaX === 0 && deltaY === 0) return; // No movement, skip
    
    dispatch({
      type: 'DRAG_DESIGN_GROUP',
      id: groupId,
      deltaX,
      deltaY,
      objectNames,
    });

    // Re-optimize connection anchors for moved group members using their post-drag coordinates
    const movedSet = new Set(objectNames);
    const shiftedObjects = canvasState.objects.map((o) =>
      movedSet.has(o.name) ? { ...o, x: o.x + deltaX, y: o.y + deltaY } : o,
    );
    canvasState.connections.forEach((conn, idx) => {
      const { from, to } = getConnectionEndpoints(conn);
      if (!movedSet.has(from) && !movedSet.has(to)) return;
      const fromObj = shiftedObjects.find((o) => o.name === from);
      const toObj = shiftedObjects.find((o) => o.name === to);
      if (!fromObj || !toObj) return;
      const optimalAnchors = findOptimalAnchors(fromObj, toObj);
      if (conn.fromPoint !== optimalAnchors.fromPoint || conn.toPoint !== optimalAnchors.toPoint) {
        dispatch({
          type: 'UPDATE_CONNECTION',
          index: idx,
          updates: {
            fromPoint: optimalAnchors.fromPoint,
            toPoint: optimalAnchors.toPoint,
          },
        });
      }
    });
  };

  // Handler for when a design group is resized
  const handleGroupResize = (groupId: string, newWidth: number, newHeight: number) => {
    const group = canvasState.designGroups.find(g => g.id === groupId);
    if (!group) return;
    
    dispatch({
      type: 'UPDATE_DESIGN_GROUP',
      id: groupId,
      updates: {
        uidata: {
          ...group.uidata,
          width: newWidth,
          height: newHeight,
        },
      },
    });
  };

// Update stage dimensions on container resize (window resize, orientation change, or sidebar toggle)
  React.useEffect(() => {
    if (!canvasReady) return;
    const container = containerRef.current;
    const updateDimensions = () => {
      if (containerRef.current) {
        const width = containerRef.current.offsetWidth;
        const height = containerRef.current.offsetHeight;
        // Guard against 0 dimensions which cause Konva drawImage errors
        if (width > 0 && height > 0) {
          setStageDimensions((prev) =>
            prev.width === width && prev.height === height ? prev : { width, height },
          );
        }
      }
    };
    
    // Delay to allow DOM layout to settle after panel toggle (wait for CSS transition)
    const timeoutId = setTimeout(updateDimensions, 350);
    updateDimensions();
    window.addEventListener('resize', updateDimensions);
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && container) {
      resizeObserver = new ResizeObserver(() => updateDimensions());
      resizeObserver.observe(container);
    }
    return () => {
      window.removeEventListener('resize', updateDimensions);
      resizeObserver?.disconnect();
      clearTimeout(timeoutId);
    };
  }, [mobilePanelExpanded, canvasReady]);

  // Get distance between two touch points
  const getDistance = (p1: { x: number; y: number }, p2: { x: number; y: number }) => {
    return Math.sqrt(Math.pow(p2.x - p1.x, 2) + Math.pow(p2.y - p1.y, 2));
  };

  // Get center point between two touch points
  const getCenter = (p1: { x: number; y: number }, p2: { x: number; y: number }) => {
    return { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  };

  // Zoom around a specific viewport point (anchorX, anchorY) so that world point stays fixed on screen
  const zoomAroundPoint = useCallback(
    (nextScale: number, anchorX: number, anchorY: number) => {
      const stage = stageRef.current;
      const oldScale = stage ? stage.scaleX() : scale;
      const clampedScale = Math.max(SCALE_MIN, Math.min(SCALE_MAX, nextScale));
      if (Math.abs(clampedScale - oldScale) < 1e-6) return;

      const currentX = stage ? stage.x() : canvasState.x;
      const currentY = stage ? stage.y() : canvasState.y;
      const worldX = (anchorX - currentX) / oldScale;
      const worldY = (anchorY - currentY) / oldScale;

      const newPos = {
        x: anchorX - worldX * clampedScale,
        y: anchorY - worldY * clampedScale,
      };

      if (stage) {
        stage.scale({ x: clampedScale, y: clampedScale });
        stage.position(newPos);
      }
      setScale(clampedScale);
      dispatch({ type: 'UPDATE_STAGE', payload: newPos });
    },
    [scale, canvasState.x, canvasState.y],
  );

  // Handle wheel zoom (for desktop)
  const handleWheel = (e: any) => {
    e.evt.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;

    const pointer = stage.getPointerPosition();
    if (!pointer) return;

    const oldScale = stage.scaleX();
    const direction = e.evt.deltaY > 0 ? -1 : 1;
    zoomAroundPoint(oldScale + direction * SCALE_STEP, pointer.x, pointer.y);
  };

  // Handle pinch zoom touch start
  const handlePinchTouchStart = (e: any) => {
    const touch1 = e.evt.touches[0];
    const touch2 = e.evt.touches[1];

    if (touch1 && touch2) {
      // Stop any active 1-finger stage drag so pinch doesn't fight Konva drag
      stageRef.current?.stopDrag();
      const p1 = { x: touch1.clientX, y: touch1.clientY };
      const p2 = { x: touch2.clientX, y: touch2.clientY };
      lastCenter.current = getCenter(p1, p2);
      lastDist.current = getDistance(p1, p2);
    }
  };

  // Handle pinch zoom touch move
  const handlePinchTouchMove = (e: any) => {
    const touch1 = e.evt.touches[0];
    const touch2 = e.evt.touches[1];

    if (touch1 && touch2 && lastCenter.current && lastDist.current > 0) {
      e.evt.preventDefault();
      const stage = stageRef.current;
      if (!stage) return;

      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;

      const p1 = { x: touch1.clientX, y: touch1.clientY };
      const p2 = { x: touch2.clientX, y: touch2.clientY };
      const newCenter = getCenter(p1, p2);
      const newDist = getDistance(p1, p2);

      const oldScale = stage.scaleX();
      const scaleFactor = newDist / lastDist.current;
      const newScale = Math.max(SCALE_MIN, Math.min(SCALE_MAX, oldScale * scaleFactor));

      // World point under the previous pinch midpoint stays pinned under the new pinch midpoint
      const pointTo = {
        x: (lastCenter.current.x - rect.left - stage.x()) / oldScale,
        y: (lastCenter.current.y - rect.top - stage.y()) / oldScale,
      };

      const newPos = {
        x: newCenter.x - rect.left - pointTo.x * newScale,
        y: newCenter.y - rect.top - pointTo.y * newScale,
      };

      stage.scale({ x: newScale, y: newScale });
      stage.position(newPos);
      setScale(newScale);
      dispatch({ type: 'UPDATE_STAGE', payload: newPos });

      lastCenter.current = newCenter;
      lastDist.current = newDist;
    }
  };

  // Handle pinch zoom touch end
  const handlePinchTouchEnd = () => {
    lastCenter.current = null;
    lastDist.current = 0;
  };

  const getDesktopLeftInset = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth < 768 || desktopPanelCollapsed) {
      return 0;
    }
    return desktopPanelWidth;
  }, [desktopPanelCollapsed, desktopPanelWidth]);

  // Zoom control functions (always zoom around current visible viewport center so center stays centered)
  const zoomIn = () => {
    const stage = stageRef.current;
    const oldScale = stage ? stage.scaleX() : scale;
    const leftInset = getDesktopLeftInset();
    const totalW = stage ? stage.width() : stageDimensions.width;
    const cx = leftInset + (totalW - leftInset) / 2;
    const cy = (stage ? stage.height() : stageDimensions.height) / 2;
    zoomAroundPoint(oldScale + SCALE_STEP * 2, cx, cy);
  };

  const zoomOut = () => {
    const stage = stageRef.current;
    const oldScale = stage ? stage.scaleX() : scale;
    const leftInset = getDesktopLeftInset();
    const totalW = stage ? stage.width() : stageDimensions.width;
    const cx = leftInset + (totalW - leftInset) / 2;
    const cy = (stage ? stage.height() : stageDimensions.height) / 2;
    zoomAroundPoint(oldScale - SCALE_STEP * 2, cx, cy);
  };

  const fitToViewport = useCallback(() => {
    const items = canvasState.objects;
    const groups = canvasState.designGroups || [];
    if (!items.length && !groups.length) {
      setScale(1);
      dispatch({ type: 'UPDATE_STAGE', payload: { x: 0, y: 0 } });
      return;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const obj of items) {
      if (!Number.isFinite(obj.x) || !Number.isFinite(obj.y)) continue;
      const w = Number.isFinite(obj.width) ? obj.width : 100;
      const h = Number.isFinite(obj.height) ? obj.height : 100;
      minX = Math.min(minX, obj.x);
      minY = Math.min(minY, obj.y);
      maxX = Math.max(maxX, obj.x + w);
      maxY = Math.max(maxY, obj.y + h);
    }
    for (const g of groups as Array<{ x?: number; y?: number; width?: number; height?: number; uidata?: { x?: number; y?: number; width?: number; height?: number } }>) {
      const gx = g.x ?? g.uidata?.x;
      const gy = g.y ?? g.uidata?.y;
      if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue;
      const gw = Number.isFinite(g.width ?? g.uidata?.width) ? (g.width ?? g.uidata?.width)! : 200;
      const gh = Number.isFinite(g.height ?? g.uidata?.height) ? (g.height ?? g.uidata?.height)! : 160;
      minX = Math.min(minX, gx!);
      minY = Math.min(minY, gy! - 30);
      maxX = Math.max(maxX, gx! + gw);
      maxY = Math.max(maxY, gy! + gh);
    }
    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      setScale(1);
      dispatch({ type: 'UPDATE_STAGE', payload: { x: 0, y: 0 } });
      return;
    }
    const stageW = containerRef.current?.offsetWidth || stageDimensions.width;
    const stageH = containerRef.current?.offsetHeight || stageDimensions.height;
    if (stageW <= 100 || stageH <= 100) return;
    const contentWidth = Math.max(1, maxX - minX);
    const contentHeight = Math.max(1, maxY - minY);
    const leftInset = getDesktopLeftInset();
    const chatSidebarEl =
      typeof document !== 'undefined'
        ? (document.querySelector('[data-testid="chat-sidebar-container"]') as HTMLElement | null)
        : null;
    const rightInset =
      chatSidebarEl && stageW >= 768 && chatSidebarEl.offsetWidth > 40
        ? chatSidebarEl.offsetWidth + 16
        : 0;
    const padX = 56;
    const topPad = 84;
    const bottomPad = 96;
    const availW = Math.max(200, stageW - leftInset - rightInset - padX * 2);
    const availH = Math.max(200, stageH - topPad - bottomPad);
    const fitScale = Math.max(
      SCALE_MIN,
      Math.min(1, Math.min(availW / contentWidth, availH / contentHeight)),
    );
    const nextScale = fitScale;
    const centeredX =
      leftInset + (stageW - leftInset - rightInset - contentWidth * nextScale) / 2 - minX * nextScale;
    const centeredY = topPad + (availH - contentHeight * nextScale) / 2 - minY * nextScale;
    const nextX = Math.max(leftInset + 32 - minX * nextScale, centeredX);
    const nextY = Math.max(topPad - minY * nextScale, centeredY);
    setScale(nextScale);
    dispatch({ type: 'UPDATE_STAGE', payload: { x: nextX, y: nextY } });
  }, [canvasState.objects, canvasState.designGroups, stageDimensions.width, stageDimensions.height, getDesktopLeftInset]);

  const fitToViewportRef = useRef(fitToViewport);
  fitToViewportRef.current = fitToViewport;

  const didAutoFitRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      !loading &&
      !authLoading &&
      loadedCacheKey === localCacheKey &&
      canvasState.objects.length > 0 &&
      stageDimensions.width > 100 &&
      didAutoFitRef.current !== localCacheKey
    ) {
      didAutoFitRef.current = localCacheKey;
      fitToViewport();
    }
  }, [loading, authLoading, loadedCacheKey, localCacheKey, canvasState.objects.length, stageDimensions.width, fitToViewport]);

  const resetZoom = () => {
    fitToViewport();
  };

  // Apply / Undo 1-component-at-a-time co-build patch proposals dispatched from ChatSidebar
  const coBuildUndoSnapshotsRef = useRef<
    Map<string, { objects: CanvasObject[]; connections: Connection[] }>
  >(new Map());
  const applyCoBuildPatchRef = useRef<(patch: CanvasPatchProposal, patchId?: string) => void>(() => {});
  applyCoBuildPatchRef.current = (patch: CanvasPatchProposal, patchId?: string) => {
    const previousObjectCount = canvasState.objects.length;
    if (patchId) {
      coBuildUndoSnapshotsRef.current.set(patchId, {
        objects: canvasState.objects.map((o) => ({ ...o })),
        connections: canvasState.connections.map((c) => ({ ...c })),
      });
      if (coBuildUndoSnapshotsRef.current.size > 20) {
        const oldestKey = coBuildUndoSnapshotsRef.current.keys().next().value;
        if (oldestKey) coBuildUndoSnapshotsRef.current.delete(oldestKey);
      }
    }
    const removeNodeSet = new Set(
      (patch.removeNodes || []).map((n) => n.trim().toLowerCase()).filter(Boolean),
    );
    const vacatedPositions: Array<{ x: number; y: number }> = [];
    let removedNodeCount = 0;
    let removedEdgeCount = 0;

    let nextObjects: CanvasObject[] = [];
    const removedExactNames = new Set<string>();
    for (const obj of canvasState.objects) {
      const matchesRemoval =
        removeNodeSet.has(obj.name.toLowerCase()) ||
        (obj.displayName && removeNodeSet.has(obj.displayName.toLowerCase()));
      if (matchesRemoval) {
        removedExactNames.add(obj.name);
        vacatedPositions.push({ x: obj.x, y: obj.y });
        removedNodeCount += 1;
      } else {
        nextObjects.push(obj);
      }
    }

    const removeConnSpecs = patch.removeConnections || [];
    let nextConnections: Connection[] = [];
    for (const conn of canvasState.connections) {
      const ep = getConnectionEndpoints(conn);
      const touchesRemovedNode = removedExactNames.has(ep.from) || removedExactNames.has(ep.to);
      const matchesExplicitRemove = removeConnSpecs.some(
        (rc) =>
          rc.from.toLowerCase() === ep.from.toLowerCase() &&
          rc.to.toLowerCase() === ep.to.toLowerCase(),
      );
      if (touchesRemovedNode || matchesExplicitRemove) {
        removedEdgeCount += 1;
      } else {
        nextConnections.push(conn);
      }
    }

    const existingByName = new Map(nextObjects.map((o) => [o.name, o]));
    let addedNodeCount = 0;
    let addedEdgeCount = 0;
    let lastAddedName: string | null = null;
    const addedNodeRects: Array<{ x: number; y: number; width: number; height: number }> = [];

    const allPlannedEdges = [
      ...nextConnections.map((c) => getConnectionEndpoints(c)),
      ...patch.addConnections.map((c) => ({ from: c.from, to: c.to })),
    ];

    let maxZ = nextObjects.reduce((m, o) => Math.max(m, o.zIndex || 0), 0);

    for (const nodeSpec of patch.addNodes) {
      const existing = existingByName.get(nodeSpec.name);
      const mechanisms = [
        ...(nodeSpec.costNote ? [`Cost: ${nodeSpec.costNote}`] : []),
        ...(nodeSpec.latencyNote ? [`Latency: ${nodeSpec.latencyNote}`] : []),
      ];
      const nextContext: Record<string, unknown> = {
        ...(existing?.context && typeof existing.context === 'object' ? existing.context : {}),
        ...(nodeSpec.purpose ? { purpose: nodeSpec.purpose } : {}),
        ...(nodeSpec.pros ? { pros: nodeSpec.pros } : {}),
        ...(nodeSpec.cons ? { cons: nodeSpec.cons } : {}),
        ...(mechanisms.length > 0 ? { mechanisms } : {}),
      };

      if (existing) {
        const idx = nextObjects.findIndex((o) => o.name === existing.name);
        if (idx >= 0) {
          nextObjects[idx] = {
            ...existing,
            displayName: nodeSpec.displayName || existing.displayName,
            context: nextContext,
          };
          existingByName.set(existing.name, nextObjects[idx]);
          lastAddedName = existing.name;
        }
        continue;
      }

      // If this patch is swapping out a removed node, reuse its vacated spot when collision-free
      const vacated = vacatedPositions.shift();
      const pos = vacated ?? computeSmartNodePlacement(nextObjects, nodeSpec.name, allPlannedEdges, 120, 80);
      const newObj: CanvasObject = {
        name: nodeSpec.name,
        displayName: nodeSpec.displayName || nodeSpec.name,
        content: nodeSpec.displayName || nodeSpec.name,
        type: nodeSpec.type,
        x: pos.x,
        y: pos.y,
        width: 120,
        height: 80,
        zIndex: ++maxZ,
        context: nextContext,
      };
      nextObjects.push(newObj);
      existingByName.set(newObj.name, newObj);
      addedNodeRects.push({
        x: newObj.x,
        y: newObj.y,
        width: newObj.width,
        height: newObj.height,
      });
      addedNodeCount += 1;
      lastAddedName = newObj.name;
    }

    const resolveNode = (ref: string): CanvasObject | undefined => {
      const exact = existingByName.get(ref);
      if (exact) return exact;
      const lower = ref.trim().toLowerCase();
      return nextObjects.find(
        (o) =>
          o.name.toLowerCase() === lower ||
          (o.displayName && o.displayName.trim().toLowerCase() === lower),
      );
    };

    for (const edgeSpec of patch.addConnections) {
      const src = resolveNode(edgeSpec.from);
      const dst = resolveNode(edgeSpec.to);
      if (!src || !dst || src.name === dst.name) continue;
      const alreadyExists = nextConnections.some((c) => {
        const ep = getConnectionEndpoints(c);
        return ep.from === src.name && ep.to === dst.name && (c.name || '') === edgeSpec.label;
      });
      if (alreadyExists) continue;

      const connType = edgeSpec.connectionType as unknown as ConnectionType;
      const typeDef = getConnectionTypeDefinition(connType);
      const defaultStyle = typeDef?.defaultStyle;
      const defaultData = getDefaultConnectionData(connType);
      const anchors = findOptimalAnchors(src, dst);

      nextConnections.push({
        name: edgeSpec.label || `${src.displayName || src.name} → ${dst.displayName || dst.name}`,
        connectionType: connType,
        connectionData: defaultData,
        from: src.name,
        to: dst.name,
        fromPoint: anchors.fromPoint,
        toPoint: anchors.toPoint,
        uidata: {
          borderColor: defaultStyle?.borderColor || '#4ECDC4',
          borderThickness: defaultStyle?.borderThickness || 2,
          borderStyle: defaultStyle?.borderStyle || 'solid',
          arrowType: defaultStyle?.arrowType,
          linePattern: forceLinePattern || 'orthogonal',
        },
      });
      addedEdgeCount += 1;
    }

    dispatch({
      type: 'SET_STATE',
      recordHistory: true,
      payload: {
        objects: nextObjects,
        connections: nextConnections,
      },
    });
    setDataProvenance('dirty');
    if (lastAddedName) {
      setActiveName(lastAddedName);
    } else if (activeName && removedExactNames.has(activeName)) {
      setActiveName(null);
    }
    recordCanvasDebugEvent({
      source: 'canvas',
      phase: 'cobuild-apply',
      status: 'ok',
      detail: `+${addedNodeCount}/-${removedNodeCount} nodes, +${addedEdgeCount}/-${removedEdgeCount} edges (${patch.summary})`,
    });
    toast.success(
      addedNodeCount > 0 || addedEdgeCount > 0 || removedNodeCount > 0 || removedEdgeCount > 0
        ? `Applied: ${patch.summary}`
        : `Updated existing node details: ${patch.summary}`,
    );

    const stageW = containerRef.current?.offsetWidth || stageDimensions.width;
    const stageH = containerRef.current?.offsetHeight || stageDimensions.height;
    const leftInset = getDesktopLeftInset();
    const chatSidebarEl =
      typeof document !== 'undefined'
        ? (document.querySelector('[data-testid="chat-sidebar-container"]') as HTMLElement | null)
        : null;
    const rightInset =
      chatSidebarEl && stageW >= 768 && chatSidebarEl.offsetWidth > 40
        ? chatSidebarEl.offsetWidth + 16
        : 0;

    const cameraAdjustment = computePostPatchViewportAdjustment({
      previousObjectCount,
      addedNodes: addedNodeRects,
      stage: { x: canvasState.x, y: canvasState.y, scale },
      viewport: {
        width: stageW,
        height: stageH,
        leftInset,
        rightInset,
        topInset: 16,
        bottomInset: 56,
      },
    });

    if (cameraAdjustment.action === 'fit') {
      didAutoFitRef.current = localCacheKey;
      setTimeout(() => {
        fitToViewportRef.current();
      }, 80);
    } else if (cameraAdjustment.action === 'pan') {
      didAutoFitRef.current = localCacheKey;
      dispatch({
        type: 'UPDATE_STAGE',
        payload: { x: cameraAdjustment.x, y: cameraAdjustment.y },
      });
    }
  };

  const undoCoBuildPatchRef = useRef<(patchId: string) => void>(() => {});
  undoCoBuildPatchRef.current = (patchId: string) => {
    const snapshot = coBuildUndoSnapshotsRef.current.get(patchId);
    if (!snapshot) return;
    coBuildUndoSnapshotsRef.current.delete(patchId);
    dispatch({
      type: 'SET_STATE',
      recordHistory: true,
      payload: {
        objects: snapshot.objects,
        connections: snapshot.connections,
      },
    });
    setDataProvenance(snapshot.objects.length > 0 ? 'dirty' : 'new');
    setActiveName(null);
    recordCanvasDebugEvent({
      source: 'canvas',
      phase: 'cobuild-undo',
      status: 'ok',
      detail: `Restored ${snapshot.objects.length} nodes · ${snapshot.connections.length} edges`,
    });
    toast.info('Reverted canvas step');
  };

  useEffect(() => {
    const handleApply = (event: Event) => {
      const raw = (
        event as CustomEvent<
          CanvasPatchProposal | { patch: CanvasPatchProposal; patchId?: string }
        >
      ).detail;
      if (!raw) return;
      const patch = 'patch' in raw ? raw.patch : raw;
      const patchId = 'patch' in raw ? raw.patchId : undefined;
      if (
        !patch ||
        (!patch.addNodes?.length &&
          !patch.addConnections?.length &&
          !patch.removeNodes?.length &&
          !patch.removeConnections?.length)
      ) {
        return;
      }
      applyCoBuildPatchRef.current(patch, patchId);
    };
    const handleUndo = (event: Event) => {
      const patchId = (event as CustomEvent<{ patchId?: string }>).detail?.patchId;
      if (!patchId) return;
      undoCoBuildPatchRef.current(patchId);
    };
    const handleStartFreshCanvas = () => {
      if (!designId || designId === 'new') {
        clearDesignCache(localCacheKey);
        coBuildUndoSnapshotsRef.current.clear();
        dispatch({ type: 'RESET' });
        setScale(1);
        setActiveName(null);
        setActiveGroupId(null);
        setActiveConnectionIndex(null);
        setInspectedNodeName(null);
        setActiveFlowId(null);
        setKilledNodeName(null);
        setDataProvenance('new');
        didAutoFitRef.current = null;
        onTitleChange?.('');
        toast.info('Started a fresh canvas for your new design.');
      }
    };
    window.addEventListener('nighutlabs:apply-canvas-patch', handleApply as EventListener);
    window.addEventListener('nighutlabs:undo-canvas-patch', handleUndo as EventListener);
    window.addEventListener('nighutlabs:start-fresh-canvas', handleStartFreshCanvas);
    return () => {
      window.removeEventListener('nighutlabs:apply-canvas-patch', handleApply as EventListener);
      window.removeEventListener('nighutlabs:undo-canvas-patch', handleUndo as EventListener);
      window.removeEventListener('nighutlabs:start-fresh-canvas', handleStartFreshCanvas);
    };
  }, [designId, localCacheKey, onTitleChange]);

  // Consume any co-build patch handed off from Home / My Designs once the canvas is ready
  useEffect(() => {
    if (!canvasReady || typeof window === 'undefined') return;
    const pending = consumePendingCanvasPatch(window.sessionStorage);
    if (!pending) return;
    applyCoBuildPatchRef.current(pending.patch, pending.patchId);
  }, [canvasReady]);

  if (authLoading || loading || loadedCacheKey !== localCacheKey) {
    return (
      <div className="flex items-center justify-center h-full">
        <span className="text-gray-500">Loading design...</span>
      </div>
    );
  }
  if (loadError) {
    return (
      <div className="flex items-center justify-center h-full">
        <span className="text-red-500">{loadError}</span>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col md:block md:relative md:overflow-hidden">
       {showAuthModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-[3000]">
          <div className="bg-white p-8 rounded-lg shadow-xl w-full max-w-md">
            <h2 className="text-2xl font-bold mb-4 text-center">
              Sign In to Save
            </h2>
            <div className="mb-6 text-center text-gray-700 dark:text-gray-200 text-lg font-medium">
              Continue with
            </div>
            <AuthProviders redirect={typeof window !== 'undefined' ? window.location.pathname + window.location.search : undefined} />
            <button
              onClick={() => setShowAuthModal(false)}
              className="mt-4 w-full text-center py-2 px-4 border border-transparent rounded-md shadow-sm text-sm font-medium text-white bg-red-600 hover:bg-red-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-red-500"
            >
              Close
            </button>
          </div>
        </div>
      )}
      {/* Save / Save Copy button for desktop view */}
      <div className="fixed top-3 right-3 z-[2000] hidden md:flex items-center">
        <button
          data-testid="canvas-save-button"
          onClick={handleSave}
          className={`px-4 py-2 rounded-lg text-white font-bold shadow-lg transition-colors text-sm ${
            isReadOnlyShowcase
              ? 'bg-teal-600 hover:bg-teal-700 active:bg-teal-800'
              : 'bg-blue-600 hover:bg-blue-700 active:bg-blue-800'
          }`}
          disabled={saving}
        >
          {saving ? 'Saving...' : saveSuccess ? 'Saved!' : isReadOnlyShowcase ? 'Save Copy' : 'Save'}
        </button>
      </div>
      {/* Left Panel: Architecture Components (GPU-composited overlay slide on desktop so canvas never repaints; accordion on mobile) */}
      <aside
        data-testid="left-tool-panel"
        style={{ '--left-panel-width': `${desktopPanelWidth}px` } as React.CSSProperties}
        className={`w-full md:w-[var(--left-panel-width)] md:absolute md:inset-y-0 md:left-0 md:z-40 ${mobilePanelExpanded ? 'h-[40%]' : 'h-auto'} md:h-full bg-gray-50/95 dark:bg-neutral-800/95 md:backdrop-blur-md border-r border-gray-200 dark:border-neutral-700 md:shadow-xl flex flex-col ${
          desktopPanelCollapsed
            ? 'md:-translate-x-full md:pointer-events-none'
            : 'md:translate-x-0'
        } ${isResizingLeftPanel ? 'transition-none' : 'md:transition-transform md:duration-200 md:ease-out'}`}
      >
        {/* Desktop Panel Header with Undo/Redo & Collapse Toggle */}
        <div
          aria-hidden={desktopPanelCollapsed}
          className="hidden md:flex items-center justify-between px-3 py-2 border-b border-gray-200 dark:border-neutral-700 bg-gray-100/80 dark:bg-neutral-800/90 shrink-0"
        >
          <span className="text-[11px] font-bold tracking-wider text-gray-500 dark:text-gray-400 whitespace-nowrap pl-1">TOOL PANEL</span>
          <div className="flex items-center gap-0.5">
            {!desktopPanelCollapsed && (
              <>
                <button
                  type="button"
                  data-testid="canvas-undo-button"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  aria-label="Undo"
                  title={canUndo ? `Undo (⌘Z / Ctrl+Z) · ${historyState.past.length} step${historyState.past.length === 1 ? '' : 's'}` : 'Nothing to undo (⌘Z / Ctrl+Z)'}
                  className="p-1 rounded-md text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-neutral-700 disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
                >
                  <Undo2 size={14} />
                </button>
                <button
                  type="button"
                  data-testid="canvas-redo-button"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  aria-label="Redo"
                  title={canRedo ? `Redo (⌘⇧Z / Ctrl+Y) · ${historyState.future.length} step${historyState.future.length === 1 ? '' : 's'}` : 'Nothing to redo (⌘⇧Z / Ctrl+Y)'}
                  className="p-1 rounded-md text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white hover:bg-gray-200/70 dark:hover:bg-neutral-700 disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
                >
                  <Redo2 size={14} />
                </button>
              </>
            )}
            <button
              type="button"
              tabIndex={desktopPanelCollapsed ? -1 : 0}
              data-testid="collapse-tool-panel-button"
              onClick={toggleDesktopPanelCollapsed}
              title="Collapse tool panel"
              aria-label="Collapse tool panel"
              className="p-1 rounded-md text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-100 hover:bg-gray-200/70 dark:hover:bg-neutral-700 transition-colors"
            >
              <PanelLeftClose size={15} />
            </button>
          </div>
        </div>
        {/* Mobile Toolbar: panel toggle + Undo/Redo + Save */}
        <div className="md:hidden flex items-center justify-between gap-2 w-full px-3 py-2 border-b border-gray-200 dark:border-neutral-700 bg-gray-100 dark:bg-neutral-700">
          <button
            type="button"
            onClick={() => setMobilePanelExpanded(!mobilePanelExpanded)}
            aria-expanded={mobilePanelExpanded}
            className="flex items-center gap-1.5 py-1 text-xs font-bold text-gray-500 dark:text-gray-400"
          >
            <span>TOOL PANEL</span>
            {mobilePanelExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="canvas-undo-button-mobile"
              onClick={handleUndo}
              disabled={!canUndo}
              aria-label="Undo"
              title="Undo"
              className="p-1.5 rounded-lg bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-600 text-gray-700 dark:text-gray-200 disabled:opacity-40 transition-colors"
            >
              <Undo2 size={14} />
            </button>
            <button
              type="button"
              data-testid="canvas-redo-button-mobile"
              onClick={handleRedo}
              disabled={!canRedo}
              aria-label="Redo"
              title="Redo"
              className="p-1.5 rounded-lg bg-white dark:bg-neutral-800 border border-gray-200 dark:border-neutral-600 text-gray-700 dark:text-gray-200 disabled:opacity-40 transition-colors"
            >
              <Redo2 size={14} />
            </button>
            <button
              type="button"
              data-testid="canvas-save-button-mobile"
              onClick={handleSave}
              disabled={saving}
              aria-label={isReadOnlyShowcase ? 'Save Copy to Your Account' : 'Save Design'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white shadow-sm transition-colors disabled:opacity-70 ${
                isReadOnlyShowcase
                  ? 'bg-teal-600 hover:bg-teal-700 active:bg-teal-800'
                  : 'bg-blue-600 hover:bg-blue-700 active:bg-blue-800'
              }`}
            >
              {saving ? (
                <svg className="animate-spin w-3.5 h-3.5" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" stroke="white" strokeWidth="4" fill="none" opacity="0.3"/><path d="M12 2a10 10 0 0 1 10 10" stroke="white" strokeWidth="4" fill="none"/></svg>
              ) : (
                <Save size={14} />
              )}
              <span>{saving ? 'Saving…' : saveSuccess ? 'Saved' : isReadOnlyShowcase ? 'Save Copy' : 'Save'}</span>
            </button>
          </div>
        </div>
        
        {/* Collapsible Content */}
        <div
          aria-hidden={desktopPanelCollapsed || undefined}
          className={`${mobilePanelExpanded ? 'flex' : 'hidden'} md:flex flex-col gap-6 p-4 pb-10 overflow-y-auto custom-scrollbar flex-1`}
        >
        {/* DESIGN GROUPS Section */}
        <div>
          <h4 className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-2">
            <Layers size={14} /> DESIGN GROUPS
          </h4>
          <div className="space-y-2">
            <button 
              onClick={addDesignGroup}
              className="w-full flex items-center justify-center gap-2 p-3 bg-white dark:bg-neutral-700 border-2 border-dashed border-gray-300 dark:border-neutral-500 rounded-lg hover:bg-green-50 dark:hover:bg-green-900/20 hover:border-green-400 dark:hover:border-green-500 transition-all text-gray-700 dark:text-gray-200"
            >
              <Plus size={16} className="text-green-500" />
              <span className="text-xs font-semibold">Add Design Group</span>
            </button>
            {canvasState.designGroups.length > 0 && (
              <div className="mt-2 p-2 bg-gray-50 dark:bg-neutral-700/50 rounded-lg border border-gray-200 dark:border-neutral-600">
                <button
                  onClick={() => setDesignGroupsExpanded(!designGroupsExpanded)}
                  className="w-full flex items-center justify-between text-[9px] text-gray-500 dark:text-gray-400 mb-0 hover:text-gray-700 dark:hover:text-gray-300 transition-colors"
                >
                  <span>
                    Existing {canvasState.designGroups.length} group{canvasState.designGroups.length !== 1 ? 's' : ''} on canvas
                  </span>
                  {designGroupsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
                {designGroupsExpanded && (
                  <div className="space-y-1 max-h-32 overflow-y-auto mt-2">
                    {canvasState.designGroups.map((group) => (
                      <div 
                        key={group.id}
                        onClick={() => setActiveGroupId(group.id)}
                        className={`flex items-center gap-2 p-1.5 rounded cursor-pointer transition-all ${
                          activeGroupId === group.id 
                            ? 'bg-blue-100 dark:bg-blue-900/30 border border-blue-300 dark:border-blue-700' 
                            : 'hover:bg-gray-100 dark:hover:bg-neutral-600'
                        }`}
                      >
                        <div 
                          className="w-3 h-3 rounded-sm border-2" 
                          style={{ 
                            borderColor: group.uidata?.borderColor || '#4CAF50',
                            borderStyle: 'dashed'
                          }} 
                        />
                        <span className="text-[10px] font-medium text-gray-700 dark:text-gray-300 truncate">
                          {group.displayName || group.name}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        
        <div>
          <h4 className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-2">
            <Server size={14} /> ARCHITECTURE ITEMS
          </h4>
          <div className="grid grid-cols-[repeat(auto-fill,76px)] gap-2">
            {(
              [
                ['api-gateway', 'API GATEWAY', 'hover:bg-red-50 dark:hover:bg-red-900/20 hover:border-red-400 relative group'],
                ['microservice', 'SERVICE', 'hover:bg-teal-50 dark:hover:bg-teal-900/20 hover:border-teal-400'],
                ['database', 'DATABASE', 'hover:bg-blue-50 dark:hover:bg-blue-900/20 hover:border-blue-400'],
                ['cache', 'CACHE', 'hover:bg-yellow-50 dark:hover:bg-yellow-900/20 hover:border-yellow-400'],
                ['message-queue', 'QUEUE', 'hover:bg-green-50 dark:hover:bg-green-900/20 hover:border-green-400'],
                ['load-balancer', 'LB', 'hover:bg-purple-50 dark:hover:bg-purple-900/20 hover:border-purple-400'],
                ['storage', 'STORAGE', 'hover:bg-pink-50 dark:hover:bg-pink-900/20 hover:border-pink-400'],
                ['cdn', 'CDN', 'hover:bg-red-50 dark:hover:bg-red-900/20 hover:border-red-400'],
                ['lambda', 'LAMBDA', 'hover:bg-orange-50 dark:hover:bg-orange-900/20 hover:border-orange-400'],
                ['container', 'CONTAINER', 'hover:bg-blue-50 dark:hover:bg-blue-900/20 hover:border-blue-400'],
                ['kubernetes', 'K8S', 'hover:bg-blue-50 dark:hover:bg-blue-900/20 hover:border-blue-400'],
                ['cloud', 'CLOUD', 'hover:bg-teal-50 dark:hover:bg-teal-900/20 hover:border-teal-400'],
                ['server', 'SERVER', 'hover:bg-gray-50 dark:hover:bg-gray-600'],
                ['user', 'USER', 'hover:bg-gray-50 dark:hover:bg-gray-600'],
                ['mobile-app', 'MOBILE', 'hover:bg-teal-50 dark:hover:bg-teal-900/20 hover:border-teal-400'],
                ['web-app', 'WEB APP', 'hover:bg-blue-50 dark:hover:bg-blue-900/20 hover:border-blue-400'],
                ['firewall', 'FIREWALL', 'hover:bg-red-50 dark:hover:bg-red-900/20 hover:border-red-400'],
                ['monitor', 'MONITOR', 'hover:bg-orange-50 dark:hover:bg-orange-900/20 hover:border-orange-400'],
                ['text-box', 'TEXT', 'hover:bg-gray-50 dark:hover:bg-gray-900/20 hover:border-gray-400'],
              ] as const
            ).map(([type, label, hoverCls]) => (
              <button
                key={type}
                onClick={() => addObject(type)}
                className={`w-[76px] h-[68px] flex flex-col items-center justify-center p-2 bg-white dark:bg-neutral-700 border border-gray-200 dark:border-neutral-600 rounded-lg transition-colors text-gray-900 dark:text-gray-100 ${hoverCls}`}
              >
                <svg viewBox="0 0 24 24" className="w-6 h-6 mb-1 shrink-0" fill="none" stroke={ARCHITECTURE_COMPONENTS[type].color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={ARCHITECTURE_COMPONENTS[type].iconPath} />
                </svg>
                <span className="text-[8px] font-semibold text-center leading-tight">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <h4 className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-2">
            <Server size={14} /> AI &amp; INFERENCE
          </h4>
          <div className="grid grid-cols-[repeat(auto-fill,76px)] gap-2">
            {(
              [
                ['llm', 'LLM'],
                ['slm', 'SLM'],
                ['vllm', 'vLLM'],
                ['llmd', 'llm-d'],
                ['kv-cache', 'KV CACHE'],
                ['vector-db', 'VECTOR DB'],
                ['model-router', 'ROUTER'],
                ['agent-orchestrator', 'AGENT'],
                ['guardrail', 'GUARDRAIL'],
                ['embedding-model', 'EMBED'],
              ] as const
            ).map(([type, label]) => (
              <button
                key={type}
                onClick={() => addObject(type)}
                className="w-[76px] h-[68px] flex flex-col items-center justify-center p-2 bg-white dark:bg-neutral-700 border border-gray-200 dark:border-neutral-600 rounded-lg hover:bg-purple-50 dark:hover:bg-purple-900/20 hover:border-purple-400 transition-colors text-gray-900 dark:text-gray-100"
              >
                <svg viewBox="0 0 24 24" className="w-6 h-6 mb-1 shrink-0" fill="none" stroke={ARCHITECTURE_COMPONENTS[type].color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={ARCHITECTURE_COMPONENTS[type].iconPath} />
                </svg>
                <span className="text-[8px] font-semibold text-center leading-tight">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <h4 className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-2">
            <Shield size={14} /> SECURITY &amp; INFRA
          </h4>
          <div className="grid grid-cols-[repeat(auto-fill,76px)] gap-2">
            {(
              [
                ['proxmox-host', 'PROXMOX'],
                ['k8s-namespace', 'NAMESPACE'],
                ['security-group', 'SEC GROUP'],
                ['identity-provider', 'OIDC / IAM'],
                ['rbac-policy', 'RBAC'],
                ['secrets-vault', 'VAULT'],
                ['cert-manager', 'TLS CERTS'],
                ['ingress-controller', 'INGRESS'],
                ['storage-class', 'PVC / DISK'],
                ['service-mesh', 'mTLS MESH'],
              ] as const
            ).map(([type, label]) => (
              <button
                key={type}
                onClick={() => addObject(type)}
                className="w-[76px] h-[68px] flex flex-col items-center justify-center p-2 bg-white dark:bg-neutral-700 border border-gray-200 dark:border-neutral-600 rounded-lg hover:bg-emerald-50 dark:hover:bg-emerald-900/20 hover:border-emerald-400 transition-colors text-gray-900 dark:text-gray-100"
              >
                <svg viewBox="0 0 24 24" className="w-6 h-6 mb-1 shrink-0" fill="none" stroke={ARCHITECTURE_COMPONENTS[type].color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d={ARCHITECTURE_COMPONENTS[type].iconPath} />
                </svg>
                <span className="text-[8px] font-semibold text-center leading-tight">{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div>
          <h4 className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-3 flex items-center gap-2">
            <Network size={14} /> CONNECTION TYPES
          </h4>
          <div className="space-y-2">
            {(() => {
              const coreTypes: ConnectionType[] = [
                ConnectionType.SYNCHRONOUS_CALL,
                ConnectionType.ASYNCHRONOUS_CALL,
                ConnectionType.EVENT_FLOW,
                ConnectionType.BIDIRECTIONAL,
              ];
              const coreDefs = coreTypes
                .map((t) => getConnectionTypeDefinition(t))
                .filter((d): d is NonNullable<typeof d> => Boolean(d));
              return (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    {coreDefs.map((typeDef) => (
                      <button
                        key={typeDef.type}
                        onClick={() => setSelectedConnectionType(typeDef.type)}
                        className={`h-[44px] flex items-center justify-center gap-1.5 px-2 rounded-lg border transition-colors ${
                          selectedConnectionType === typeDef.type
                            ? 'bg-blue-100 dark:bg-blue-900/40 border-blue-500 dark:border-blue-500 text-blue-700 dark:text-blue-300'
                            : 'bg-white dark:bg-neutral-700 border-gray-200 dark:border-neutral-600 hover:bg-gray-50 dark:hover:bg-neutral-600 text-gray-700 dark:text-gray-200'
                        }`}
                        title={typeDef.description}
                      >
                        <span
                          className="text-sm font-mono shrink-0"
                          style={{ color: typeDef.defaultStyle.borderColor }}
                        >
                          {typeDef.icon}
                        </span>
                        <span className="text-[10px] font-semibold truncate">
                          {typeDef.label.replace(' Call', '')}
                        </span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAllConnectionTypes((prev) => !prev)}
                    className="w-full py-2 px-3 bg-white dark:bg-neutral-700/80 border border-gray-300 dark:border-neutral-500 rounded-lg text-[11px] font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-600 flex items-center justify-between transition-colors"
                  >
                    <span>{showAllConnectionTypes ? 'Hide UML connection types' : 'More UML connection types'}</span>
                    {showAllConnectionTypes ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                  {showAllConnectionTypes && (
                    <div className="space-y-2 pt-1">
                      {Object.entries(getConnectionTypesByCategory()).map(([category, types]) => (
                        <div key={category} className="space-y-1">
                          <div className="text-[9px] font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider px-1">
                            {category}
                          </div>
                          <div className="grid grid-cols-[repeat(auto-fill,76px)] gap-1.5">
                            {types.map((typeDef) => (
                              <button
                                key={typeDef.type}
                                onClick={() => setSelectedConnectionType(typeDef.type)}
                                className={`w-[76px] h-[52px] flex flex-col items-center justify-center py-1.5 px-1 rounded border transition-colors ${
                                  selectedConnectionType === typeDef.type
                                    ? 'bg-blue-100 dark:bg-blue-900/40 border-blue-500 dark:border-blue-600 text-blue-700 dark:text-blue-400'
                                    : 'bg-white dark:bg-neutral-700 border-gray-200 dark:border-neutral-600 hover:bg-gray-50 dark:hover:bg-neutral-600 text-gray-700 dark:text-gray-300'
                                }`}
                                title={typeDef.description}
                              >
                                <span
                                  className="text-base font-mono"
                                  style={{ color: typeDef.defaultStyle.borderColor }}
                                >
                                  {typeDef.icon}
                                </span>
                                <span className="text-[7px] font-semibold text-center leading-tight truncate w-full">
                                  {typeDef.label.toUpperCase()}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>

        {showDebugPanel && (
          <LazyCanvasDebugPanel
            designId={designId || canvasState.id || null}
            designName={canvasState.name || 'Untitled Design'}
            isReadOnlyShowcase={Boolean(isReadOnlyShowcase)}
            dataProvenance={dataProvenance}
            objects={canvasState.objects}
            connections={canvasState.connections}
            designGroups={canvasState.designGroups}
            flows={flows}
            activeFlowId={activeFlowId}
            activeNodeName={activeName}
            lineRoutingMode={forceLinePattern ?? 'per-edge'}
            labelMode={labelMode}
            camera={{
              width: stageDimensions.width || 0,
              height: stageDimensions.height || 0,
              x: canvasState.x,
              y: canvasState.y,
              scale,
            }}
            patchJson={patchJson}
            patchError={patchError}
            onPatchJsonChange={(value) => {
              setPatchJson(value);
              setPatchError('');
            }}
            onApplyPatchJson={() => {
              try {
                const obj = JSON.parse(patchJson);
                if (obj.items && Array.isArray(obj.items)) {
                  const { objects, connections, designGroups } = transformFromBackendSchema(obj);
                  dispatch({ type: 'SET_STATE', recordHistory: true, payload: { objects, connections, designGroups } });
                  setDataProvenance('dirty');
                  setPatchError('');
                  recordCanvasDebugEvent({ source: 'canvas', phase: 'patch-applied', status: 'ok', detail: `${objects.length} nodes` });
                } else if (obj.objects && Array.isArray(obj.objects) && obj.connections && Array.isArray(obj.connections)) {
                  const designGroups = obj.designGroups || [];
                  dispatch({ type: 'SET_STATE', recordHistory: true, payload: { objects: obj.objects, connections: obj.connections, designGroups } });
                  setDataProvenance('dirty');
                  setPatchError('');
                  recordCanvasDebugEvent({ source: 'canvas', phase: 'patch-applied', status: 'ok', detail: `${obj.objects.length} nodes` });
                } else {
                  setPatchError('JSON must have "items" (new schema) or "objects" and "connections" (old schema) arrays.');
                }
              } catch (e: any) {
                setPatchError('Invalid JSON: ' + (e.message || e));
              }
            }}
            onSelectFlow={(flowId) => {
              if (!flowId) {
                setActiveFlowId(null);
                recordCanvasDebugEvent({ source: 'canvas', phase: 'flow-select', detail: 'all' });
                return { activeFlowId: null, matched: true };
              }
              const matched = flows.some((f) => f.id === flowId);
              if (matched) {
                setActiveFlowId(flowId);
                recordCanvasDebugEvent({ source: 'canvas', phase: 'flow-select', detail: flowId });
              }
              return { activeFlowId: matched ? flowId : activeFlowId, matched };
            }}
            onInspectNode={(nodeName) => {
              if (!nodeName) {
                setActiveName(null);
                setInspectedNodeName(null);
                return { inspectedNodeName: null, matched: true };
              }
              const matched = canvasState.objects.some((o) => o.name === nodeName);
              if (matched) {
                setActiveName(nodeName);
                setReviewDrawerTab(null);
                setFlowDraft(null);
                setInspectedNodeName(nodeName);
                recordCanvasDebugEvent({ source: 'canvas', phase: 'inspect-node', detail: nodeName });
              }
              return { inspectedNodeName: matched ? nodeName : inspectedNodeName, matched };
            }}
            onFitView={resetZoom}
          />
        )}
        </div>
        {/* Desktop Drag-Resize Divider (attached to right edge of overlay aside so resizing never repaints Konva) */}
        {!desktopPanelCollapsed && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize tool panel"
            aria-valuemin={LEFT_PANEL_MIN}
            aria-valuemax={LEFT_PANEL_MAX}
            aria-valuenow={desktopPanelWidth}
            data-testid="left-panel-resize-handle"
            title="Drag to resize tool panel (double-click to reset)"
            onMouseDown={handleLeftPanelResizeStart}
            onDoubleClick={resetDesktopPanelWidth}
            className={`hidden md:flex items-center justify-center absolute top-0 right-0 bottom-0 w-2 translate-x-1/2 z-50 cursor-col-resize group select-none transition-colors ${
              isResizingLeftPanel
                ? 'bg-teal-500/45'
                : 'bg-transparent hover:bg-teal-500/30'
            }`}
          >
            <div className="w-[2px] h-10 rounded-full bg-gray-300 dark:bg-neutral-600 group-hover:bg-teal-400 transition-colors" />
          </div>
        )}
      </aside>

      {/* Right: Full-Bleed Canvas (stays 100% viewport width on desktop for zero-lag 60fps panel slide) */}
      <section 
        ref={containerRef}
        style={
          {
            '--canvas-left-inset': `${desktopPanelCollapsed ? 0 : desktopPanelWidth}px`,
          } as React.CSSProperties
        }
        className="w-full flex-1 min-w-0 md:w-full md:h-full relative bg-[radial-gradient(#e5e7eb_1px,transparent_1px)] dark:bg-[radial-gradient(#475569_1px,transparent_1px)] [background-size:20px_20px] overflow-hidden"
      >
        {/* Desktop Collapsed Top-Left Controls: Expand Tools + Undo/Redo */}
        {desktopPanelCollapsed && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="hidden md:inline-flex items-center gap-1 absolute top-3 left-3 z-30 p-1 rounded-xl bg-white/90 dark:bg-neutral-900/90 backdrop-blur-md border border-gray-200 dark:border-neutral-700 shadow-lg"
          >
            <button
              type="button"
              data-testid="expand-tool-panel-button"
              onClick={toggleDesktopPanelCollapsed}
              title="Expand tool panel"
              aria-label="Expand tool panel"
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors"
            >
              <PanelLeftOpen size={15} />
              <span>Tools</span>
            </button>
            <span className="h-4 w-px bg-gray-200 dark:bg-neutral-700" aria-hidden="true" />
            <button
              type="button"
              data-testid="canvas-undo-button"
              onClick={handleUndo}
              disabled={!canUndo}
              aria-label="Undo"
              title={canUndo ? `Undo (⌘Z / Ctrl+Z) · ${historyState.past.length} step${historyState.past.length === 1 ? '' : 's'}` : 'Nothing to undo (⌘Z / Ctrl+Z)'}
              className="p-1.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-800 disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
            >
              <Undo2 size={15} />
            </button>
            <button
              type="button"
              data-testid="canvas-redo-button"
              onClick={handleRedo}
              disabled={!canRedo}
              aria-label="Redo"
              title={canRedo ? `Redo (⌘⇧Z / Ctrl+Y) · ${historyState.future.length} step${historyState.future.length === 1 ? '' : 's'}` : 'Nothing to redo (⌘⇧Z / Ctrl+Y)'}
              className="p-1.5 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-800 disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
            >
              <Redo2 size={15} />
            </button>
          </div>
        )}
        <div className="absolute bottom-4 left-4 md:bottom-auto md:left-auto md:top-4 md:right-4 flex gap-2 z-[1001]">
           {(activeName || activeGroupId) && (
              <button 
                onClick={(e) => { 
                  e.stopPropagation(); 
                  if (activeName) {
                    removeObject(activeName);
                  } else if (activeGroupId) {
                    removeDesignGroup(activeGroupId);
                  }
                }}
                className="p-2 bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-400 rounded-full hover:bg-red-200 dark:hover:bg-red-900/60 transition-colors shadow-lg"
              >
                <Trash2 size={20} />
              </button>
           )}
        </div>
        
        {/* Top-Center Floating Canvas Intelligence Bar */}
        {canvasState.objects.length > 0 && (
          <div
            data-testid="canvas-intelligence-bar"
            className={`absolute top-3 z-30 flex flex-wrap items-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-white/90 dark:bg-neutral-900/90 backdrop-blur-md border border-gray-200 dark:border-neutral-700 shadow-lg text-[11px] w-max ${
              isResizingLeftPanel ? 'transition-none' : 'transition-[left,max-width] duration-200 ease-out'
            } ${
              anyRightDrawerOpen
                ? desktopPanelCollapsed
                  ? 'left-1/2 -translate-x-1/2 max-w-[calc(100%-24px)] justify-center md:left-44 md:translate-x-0 md:max-w-[calc(100%-696px)] md:justify-start'
                  : 'left-1/2 -translate-x-1/2 max-w-[calc(100%-24px)] justify-center md:left-[calc(var(--canvas-left-inset)+16px)] md:translate-x-0 md:max-w-[calc(100%-var(--canvas-left-inset)-536px)] md:justify-start'
                : 'left-1/2 -translate-x-1/2 max-w-[calc(100%-24px)] md:left-[calc(50%+var(--canvas-left-inset)/2)] md:max-w-[calc(100%-var(--canvas-left-inset)-96px)] justify-center'
            }`}
          >
            {/* Interactive Flow Walkthrough Selector + Manual Flow Builder */}
            <div className="flex items-center gap-1 pr-1.5 border-r border-gray-200 dark:border-neutral-700">
              <Workflow size={13} className="text-teal-600 dark:text-teal-400 shrink-0" />
              <select
                aria-label="Highlight critical flow"
                value={activeFlowId || ''}
                onChange={(e) => {
                  setActiveFlowId(e.target.value || null);
                  if (e.target.value) setKilledNodeName(null);
                }}
                className="bg-transparent text-gray-800 dark:text-gray-100 font-medium focus:outline-none max-w-[155px] truncate cursor-pointer"
              >
                <option value="" className="bg-white dark:bg-neutral-900">
                  {flows.length > 0 ? `All Flows (${flows.length})` : 'No Flows'}
                </option>
                {flows.map((f) => (
                  <option key={f.id} value={f.id} className="bg-white dark:bg-neutral-900">
                    {f.name}
                  </option>
                ))}
              </select>
              {activeFlow && !activeFlow.synthetic && (
                <button
                  type="button"
                  onClick={() => {
                    setC4View('components');
                    setKilledNodeName(null);
                    setInspectedNodeName(null);
                    setReviewDrawerTab(null);
                    setEditingFlowName(activeFlow.name);
                    setFlowDraft({
                      name: activeFlow.name,
                      nodeNames: [...activeFlow.nodeNames],
                      invariant: activeFlow.invariant || '',
                      enforcement: activeFlow.enforcement || '',
                      recovery: activeFlow.recovery || '',
                    });
                  }}
                  title={`Edit flow "${activeFlow.name}"`}
                  aria-label="Edit selected flow"
                  className="p-1 rounded-md text-teal-600 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/50 transition-colors"
                >
                  <Pencil size={11} />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setC4View('components');
                  setKilledNodeName(null);
                  setInspectedNodeName(null);
                  setReviewDrawerTab(null);
                  setEditingFlowName(null);
                  setFlowDraft({
                    name: '',
                    nodeNames: activeName ? [activeName] : [],
                    invariant: '',
                    enforcement: '',
                    recovery: '',
                  });
                }}
                title="Create a custom architecture flow"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-teal-600 hover:bg-teal-700 text-white font-semibold transition-colors"
              >
                <Plus size={11} />
                <span>Flow</span>
              </button>
            </div>

            {/* C4 Abstraction Zoom Toggle */}
            {(canvasState.designGroups?.length || 0) > 0 && (
              <button
                type="button"
                onClick={() => setC4View((v) => (v === 'components' ? 'groups' : 'components'))}
                title="Toggle C4 group overview vs component detail"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium transition-colors ${
                  c4View === 'groups'
                    ? 'bg-indigo-600 text-white'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800'
                }`}
              >
                <Boxes size={13} />
                <span>{c4View === 'groups' ? 'C4 Groups' : 'Components'}</span>
              </button>
            )}

            {/* Orthogonal Bus Routing Toggle */}
            <button
              type="button"
              onClick={() =>
                setForceLinePattern((p) => (p === 'orthogonal' ? 'curved' : p === 'curved' ? null : 'orthogonal'))
              }
              title="Switch edge routing style (Auto / Orthogonal Bus / Curved)"
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium transition-colors ${
                forceLinePattern
                  ? 'bg-sky-600 text-white'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800'
              }`}
            >
              <GitBranch size={13} />
              <span>{forceLinePattern === 'orthogonal' ? 'Ortho Bus' : forceLinePattern === 'curved' ? 'Curved' : 'Routing'}</span>
            </button>

            {/* Connection Labels Visibility Toggle */}
            <button
              type="button"
              data-testid="connection-label-mode-toggle"
              onClick={() => setLabelMode((m) => (m === 'all' ? 'focus' : 'all'))}
              title={
                labelMode === 'all'
                  ? 'Connection labels: Always visible (click for Hover & Flow only)'
                  : 'Connection labels: Hover & active flow only (click to show all)'
              }
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium transition-colors ${
                labelMode === 'focus'
                  ? 'bg-amber-600 text-white'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800'
              }`}
            >
              <TagIcon size={13} />
              <span>{labelMode === 'focus' ? 'Hover Labels' : 'Labels'}</span>
            </button>

            {/* ADRs */}
            <button
              type="button"
              onClick={() => {
                setInspectedNodeName(null);
                setFlowDraft(null);
                setEditingFlowName(null);
                setReviewDrawerTab((t) => (t === 'adrs' ? null : 'adrs'));
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors"
              title="View auto-derived Architecture Decision Records"
            >
              <Scale size={13} />
              <span>ADRs</span>
            </button>

            {/* Export RFC / Mermaid / Terraform */}
            <button
              type="button"
              onClick={() => {
                setInspectedNodeName(null);
                setFlowDraft(null);
                setEditingFlowName(null);
                setReviewDrawerTab((t) => (t === 'export' ? null : 'export'));
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors"
              title="Export Mermaid, Markdown RFC, Terraform, or Kubernetes YAML"
            >
              <FileCode2 size={13} />
              <span>Export</span>
            </button>
          </div>
        )}

        {/* Active Flow Walkthrough OR Chaos Outage Simulation Banner */}
        {(activeFlow || outageSim || flowDraft) && (
          <div
            data-testid="canvas-overlay-banner"
            className={`absolute bottom-4 z-30 rounded-xl border px-3.5 py-2.5 shadow-xl backdrop-blur-md text-xs ${
              isResizingLeftPanel ? 'transition-none' : 'transition-[left,max-width] duration-200 ease-out'
            } ${
              anyRightDrawerOpen
                ? 'left-1/2 -translate-x-1/2 max-w-[640px] w-[90%] md:left-[calc(var(--canvas-left-inset)+16px)] md:translate-x-0 md:w-auto md:max-w-[calc(100%-var(--canvas-left-inset)-540px)]'
                : 'left-1/2 -translate-x-1/2 max-w-[640px] w-[90%] md:left-[calc(50%+var(--canvas-left-inset)/2)]'
            } ${
              outageSim
                ? 'bg-red-950/90 border-red-700 text-red-50'
                : 'bg-neutral-900/92 border-teal-700 text-gray-100'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                {flowDraft ? (
                  <>
                    <div className="flex items-center gap-1.5 font-bold text-teal-300">
                      <Workflow size={14} className="shrink-0" />
                      <span>
                        Flow Recording Mode: {flowDraft.name.trim() || 'New Flow'} ({flowDraft.nodeNames.length} node{flowDraft.nodeNames.length === 1 ? '' : 's'} selected)
                      </span>
                    </div>
                    <p className="text-[11px] text-gray-200 leading-snug">
                      Click components on the canvas in request order to add/remove them. Connected arrows highlight and number automatically.
                    </p>
                  </>
                ) : outageSim ? (
                  <>
                    <div className="flex items-center gap-1.5 font-bold text-red-200">
                      <ZapOff size={14} className="shrink-0" />
                      <span>
                        Chaos Outage: {outageSim.killedDisplayName} — {outageSim.impactedCount} impacted · {outageSim.degradedCount} degraded
                      </span>
                    </div>
                    {outageSim.recoveryNotes.length > 0 ? (
                      <p className="text-[11px] text-red-100/90 leading-snug">
                        <span className="font-semibold">Documented recovery:</span>{' '}
                        {outageSim.recoveryNotes[0].recovery}
                      </p>
                    ) : (
                      <p className="text-[11px] text-red-100/80 leading-snug">
                        Red dashed edges indicate synchronous failure propagation; amber nodes are buffered or degraded.
                      </p>
                    )}
                  </>
                ) : activeFlow ? (
                  <>
                    <div className="flex items-center gap-1.5 font-bold text-teal-300">
                      <Workflow size={14} className="shrink-0" />
                      <span>
                        Flow: {activeFlow.name} ({activeFlow.connectionIndices.length} hops · {activeFlow.nodeNames.length} nodes)
                      </span>
                    </div>
                    {activeFlow.invariant && (
                      <p className="text-[11px] text-gray-200 leading-snug">
                        <span className="font-semibold text-teal-300">Invariant:</span> {activeFlow.invariant}
                      </p>
                    )}
                    {activeFlow.recovery && (
                      <p className="text-[11px] text-gray-300 leading-snug">
                        <span className="font-semibold text-amber-300">Recovery:</span> {activeFlow.recovery}
                      </p>
                    )}
                  </>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveFlowId(null);
                  setKilledNodeName(null);
                  setFlowDraft(null);
                  setEditingFlowName(null);
                }}
                aria-label="Clear active overlay"
                className="p-1 rounded-lg hover:bg-white/10 shrink-0"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}

        {/* Zoom controls */}
        <div className="absolute bottom-4 right-4 flex flex-col gap-1 z-[1001]">
          <button
            onClick={zoomIn}
            className="p-2 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shadow-lg border border-gray-200 dark:border-gray-600"
            title="Zoom In"
          >
            <ZoomIn size={18} />
          </button>
          <button
            onClick={zoomOut}
            className="p-2 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shadow-lg border border-gray-200 dark:border-gray-600"
            title="Zoom Out"
          >
            <ZoomOut size={18} />
          </button>
          <button
            onClick={resetZoom}
            className="p-2 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors shadow-lg border border-gray-200 dark:border-gray-600"
            title="Reset Zoom"
          >
            <RotateCcw size={18} />
          </button>
          <div className="text-xs text-center text-gray-500 dark:text-gray-400 mt-1 font-mono">
            {Math.round(scale * 100)}%
          </div>
        </div>

        <Stage
          ref={stageRef}
          width={stageDimensions.width || 1}
          height={stageDimensions.height || 1}
          draggable={true}
          x={canvasState.x}
          y={canvasState.y}
          scaleX={scale}
          scaleY={scale}
          onWheel={handleWheel}
          onDragStart={(e) => {
            // Skip expensive hit-graph redraws while panning the Stage
            if (e.target === e.target.getStage()) {
              layerRef.current?.listening(false);
            }
          }}
          onDragEnd={(e) => {
            // Only update canvas position when the Stage itself was dragged (ignore bubbling child drags)
            if (e.target !== e.target.getStage()) return;
            layerRef.current?.listening(true);
            layerRef.current?.drawHit();
            if (!isDraggingObject) {
              dispatch({
                type: 'UPDATE_STAGE',
                payload: { x: e.target.x(), y: e.target.y() },
              });
            }
          }}
          onMouseDown={(e) => {
            // Don't deselect if dragging connection
            if (isDraggingConnection) return;
            
            // Deselect when clicking on empty canvas
            const clickedOnEmpty = e.target === e.target.getStage();
            if (clickedOnEmpty) {
              setActiveName(null);
              setActiveGroupId(null);
              setActiveConnectionIndex(null);
              setEditingConnectionIndex(null);
              setConnectionEditWorldPos(null);
              setEditingTextName(null);
              setTextInputPosition(null);
            }
          }}
          onMouseMove={(e) => {
            if (isDraggingConnection) {
              const stage = e.target.getStage();
              const pos = stage?.getPointerPosition();
              if (pos && stage) {
                handleConnectionDrag((pos.x - stage.x()) / scale, (pos.y - stage.y()) / scale);
              }
            }
          }}
          onMouseUp={(e) => {
            if (isDraggingConnection) {
              const stage = e.target.getStage();
              const pos = stage?.getPointerPosition();
              if (pos && stage) {
                handleAnchorDragEnd((pos.x - stage.x()) / scale, (pos.y - stage.y()) / scale);
              }
            }
          }}
          onTouchStart={(e) => {
            // Handle pinch zoom with 2 fingers
            if (e.evt.touches.length === 2) {
              handlePinchTouchStart(e);
              return;
            }
            
            // Don't deselect if dragging connection
            if (isDraggingConnection) return;
            
            const clickedOnEmpty = e.target === e.target.getStage();
            if (clickedOnEmpty) {
              setActiveName(null);
              setActiveGroupId(null);
              setActiveConnectionIndex(null);
              setEditingConnectionIndex(null);
              setConnectionEditWorldPos(null);
              setEditingTextName(null);
              setTextInputPosition(null);
            }
          }}
          onTouchMove={(e) => {
            // Handle pinch zoom with 2 fingers
            if (e.evt.touches.length === 2) {
              handlePinchTouchMove(e);
              return;
            }
            
            if (isDraggingConnection) {
              const stage = e.target.getStage();
              const pos = stage?.getPointerPosition();
              if (pos && stage) {
                handleConnectionDrag((pos.x - stage.x()) / scale, (pos.y - stage.y()) / scale);
              }
            }
          }}
          onTouchEnd={(e) => {
            // Reset pinch tracking
            handlePinchTouchEnd();
            
            if (isDraggingConnection) {
              const stage = e.target.getStage();
              const pos = stage?.getPointerPosition();
              if (pos && stage) {
                handleAnchorDragEnd((pos.x - stage.x()) / scale, (pos.y - stage.y()) / scale);
              }
            }
          }}
        >
          <Layer ref={layerRef}>
            {c4View === 'groups' && (canvasState.designGroups?.length || 0) > 0 ? (() => {
              const groups = canvasState.designGroups || [];
              const groupBounds = groups.map((g, idx) => {
                const gx = g.uidata?.x ?? 120 + idx * 320;
                const gy = g.uidata?.y ?? 160;
                const gw = Math.max(220, g.uidata?.width ?? 240);
                const gh = Math.max(140, g.uidata?.height ?? 160);
                const memberNames = (g.designs || []).map((m: any) => (typeof m === 'string' ? m : m?.name)).filter(Boolean);
                return { g, gx, gy, gw, gh, memberNames };
              });
              const nodeToGroup = new Map<string, number>();
              groupBounds.forEach((gb, idx) => gb.memberNames.forEach((n: string) => nodeToGroup.set(n, idx)));
              const interGroupMap = new Map<string, { fromIdx: number; toIdx: number; count: number }>();
              for (const conn of canvasState.connections) {
                const { from, to } = getConnectionEndpoints(conn);
                const fi = nodeToGroup.get(from);
                const ti = nodeToGroup.get(to);
                if (fi === undefined || ti === undefined || fi === ti) continue;
                const key = `${fi}->${ti}`;
                const prev = interGroupMap.get(key);
                interGroupMap.set(key, { fromIdx: fi, toIdx: ti, count: (prev?.count ?? 0) + 1 });
              }
              return (
                <>
                  {Array.from(interGroupMap.values()).map(({ fromIdx, toIdx, count }) => {
                    const a = groupBounds[fromIdx];
                    const b = groupBounds[toIdx];
                    const ax = a.gx + a.gw / 2;
                    const ay = a.gy + a.gh / 2;
                    const bx = b.gx + b.gw / 2;
                    const by = b.gy + b.gh / 2;
                    return (
                      <KonvaGroup key={`c4-edge-${fromIdx}-${toIdx}`} listening={false}>
                        <KonvaArrow
                          points={[ax, ay, bx, by]}
                          stroke="#14B8A6"
                          fill="#14B8A6"
                          strokeWidth={3}
                          pointerLength={12}
                          pointerWidth={12}
                          opacity={0.75}
                        />
                        <Rect x={(ax + bx) / 2 - 28} y={(ay + by) / 2 - 11} width={56} height={22} fill="#0F172A" stroke="#14B8A6" strokeWidth={1} cornerRadius={6} />
                        <KonvaText x={(ax + bx) / 2 - 28} y={(ay + by) / 2 - 6} width={56} text={`${count} edge${count > 1 ? 's' : ''}`} fontSize={11} fill="#E2E8F0" align="center" />
                      </KonvaGroup>
                    );
                  })}
                  {groupBounds.map(({ g, gx, gy, gw, gh, memberNames }) => (
                    <KonvaGroup
                      key={`c4-group-${g.id}`}
                      x={gx}
                      y={gy}
                      onClick={() => setC4View('components')}
                      onTap={() => setC4View('components')}
                    >
                      <Rect
                        width={gw}
                        height={gh}
                        fill="#0F172A"
                        stroke={g.uidata?.borderColor || '#38BDF8'}
                        strokeWidth={3}
                        cornerRadius={16}
                        shadowBlur={14}
                        shadowColor="#000000"
                        shadowOpacity={0.35}
                      />
                      <KonvaText
                        x={16}
                        y={20}
                        width={gw - 32}
                        text={g.displayName || g.name}
                        fontSize={18}
                        fontStyle="bold"
                        fill="#F8FAFC"
                      />
                      <KonvaText
                        x={16}
                        y={48}
                        width={gw - 32}
                        text={`${memberNames.length} component${memberNames.length === 1 ? '' : 's'} — click to drill in`}
                        fontSize={12}
                        fill="#94A3B8"
                      />
                      <KonvaText
                        x={16}
                        y={74}
                        width={gw - 32}
                        text={memberNames.slice(0, 6).join(' · ') + (memberNames.length > 6 ? ` +${memberNames.length - 6}` : '')}
                        fontSize={11}
                        fill="#CBD5E1"
                        wrap="word"
                      />
                    </KonvaGroup>
                  ))}
                </>
              );
            })() : (
              <>
            {/* Render design groups (behind everything) */}
            <DesignGroupRenderer
              designGroups={canvasState.designGroups || []}
              objects={canvasState.objects}
              onSelect={(groupId) => {
                setActiveGroupId(groupId);
                setActiveName(null);
                setActiveConnectionIndex(null);
              }}
              activeGroupId={activeGroupId}
              onGroupDragStart={handleGroupDragStart}
              onGroupDragMove={handleGroupDragMove}
              onGroupDragEnd={handleGroupDragEnd}
              onGroupResize={handleGroupResize}
              onStartGroupNameEdit={(groupId, position) => {
                setEditingGroupId(groupId);
                setGroupNameInputPosition(position);
                setTimeout(() => {
                  if (groupNameInputRef.current) {
                    groupNameInputRef.current.focus();
                    groupNameInputRef.current.select();
                  }
                }, 0);
              }}
            />
            
            {/* Render connection lines between objects using new ConnectionRenderer */}
            <ConnectionRenderer
              connections={canvasState.connections}
              objects={canvasState.objects}
              designGroups={canvasState.designGroups}
              groupDragState={
                groupDragState ??
                (nodeDragState
                  ? {
                      groupId: '__node__',
                      objectNames: [nodeDragState.objectName],
                      offsetX: nodeDragState.offsetX,
                      offsetY: nodeDragState.offsetY,
                    }
                  : null)
              }
              activeConnectionIndex={activeConnectionIndex}
              hoveredConnectionIndex={hoveredConnectionIndex}
              editingConnectionIndex={editingConnectionIndex}
              highlightedIndices={flowEdgeSet}
              stepMap={activeStepMap}
              brokenIndices={brokenEdgeSet}
              mitigatedIndices={mitigatedEdgeSet}
              forceLinePattern={forceLinePattern}
              labelMode={labelMode}
              isDarkMode={isDarkMode}
              onConnectionClick={(index) => {
                setActiveConnectionIndex(index);
                setActiveName(null);
                setActiveGroupId(null);
                if (editingConnectionIndex !== null && editingConnectionIndex !== index) {
                  setEditingConnectionIndex(null);
                  setConnectionEditWorldPos(null);
                }
              }}
              onConnectionDoubleClick={(index, worldPos) => {
                startConnectionInlineEdit(index, worldPos);
              }}
              onConnectionHover={(index) => {
                setHoveredConnectionIndex(index);
              }}
            />
            
            {/* Render dragging connection line */}
            {isDraggingConnection && connectionDragStart && connectionDragEnd && (
              <Line
                points={[
                  connectionDragStart.x,
                  connectionDragStart.y,
                  connectionDragEnd.x,
                  connectionDragEnd.y
                ]}
                stroke="#3B82F6"
                strokeWidth={3}
                dash={[10, 5]}
                opacity={0.8}
              />
            )}
            
            {/* Render all objects */}
            {canvasState.objects.map((obj) => {
              // Calculate group drag offset for this object if it's being dragged as part of a group
              const objGroupDragOffset = groupDragState && groupDragState.objectNames.includes(obj.name)
                ? { x: groupDragState.offsetX, y: groupDragState.offsetY }
                : null;
              
              return (
              <DraggableObject 
                key={obj.name} 
                obj={obj} 
                active={activeName === obj.name}
                isGrayedOut={isOverlappedByHigher(obj.name, obj)}
                dimmed={Boolean(flowNodeSet && !flowNodeSet.has(obj.name))}
                outageStatus={outageSim?.statuses[obj.name]}
                isDarkMode={isDarkMode}
                onSelect={() => {
                  if (flowDraft && isArchNode(obj)) {
                    setFlowDraft((prev) => {
                      if (!prev) return prev;
                      const exists = prev.nodeNames.includes(obj.name);
                      return {
                        ...prev,
                        nodeNames: exists
                          ? prev.nodeNames.filter((n) => n !== obj.name)
                          : [...prev.nodeNames, obj.name],
                      };
                    });
                    return;
                  }
                  // Close any open text editing when selecting a different object
                  if (activeName !== obj.name) {
                    setEditingTextName(null);
                    setTextInputPosition(null);
                  }
                  setActiveName(obj.name);
                  if (inspectedNodeName) {
                    setInspectedNodeName(
                      obj.type in ARCHITECTURE_COMPONENTS ? obj.name : null,
                    );
                  }
                  setActiveGroupId(null);
                  setActiveConnectionIndex(null);
                }}
                onUpdate={(updates) => updateObject(obj.name, updates)}
                onStartTextEdit={(position) => {
                  setEditingTextName(obj.name);
                  setTextInputPosition(position);
                  setTimeout(() => {
                    if (textInputRef.current) {
                      textInputRef.current.focus();
                      textInputRef.current.select();
                    }
                  }, 0);
                }}
                onAnchorDragStart={(anchorPosition, x, y) => {
                  handleAnchorDragStart(obj.name, anchorPosition, x, y);
                }}
                onDragStartObject={() => { 
                  setIsDraggingObject(true);
                  setNodeDragState({ objectName: obj.name, offsetX: 0, offsetY: 0 });
                  const cx = obj.x + (obj.width || 112) / 2;
                  const cy = obj.y + (obj.height || 92) / 2;
                  const ownerGroup = canvasState.designGroups.find((g) => {
                    const gx = g.uidata?.x ?? 0;
                    const gy = g.uidata?.y ?? 0;
                    const gw = g.uidata?.width ?? 200;
                    const gh = g.uidata?.height ?? 150;
                    return cx >= gx && cx <= gx + gw && cy >= gy && cy <= gy + gh;
                  });
                  draggedNodeGroupIdRef.current = ownerGroup?.id ?? null;
                }}
                onDragMoveObject={(offsetX, offsetY) => {
                  setNodeDragState({ objectName: obj.name, offsetX, offsetY });
                }}
                onDragEndObject={() => { 
                  setIsDraggingObject(false);
                  setNodeDragState(null);
                  // Update connection anchor points for optimal routing
                  updateConnectionAnchors(obj.name);
                  setTimeout(() => {
                    draggedNodeGroupIdRef.current = null;
                  }, 50);
                }}
                resetInteraction={resetInteraction}
                groupDragOffset={objGroupDragOffset}
                stageScale={scale}
                onOpenInspector={() => {
                  setActiveName(obj.name);
                  setReviewDrawerTab(null);
                  setFlowDraft(null);
                  setEditingFlowName(null);
                  setInspectedNodeName(obj.name);
                }}
              />
            );
            })}
              </>
            )}
          </Layer>
        </Stage>

        {/* Text editing overlay - completely outside Konva */}
        {editingTextName && textInputPosition && typeof document !== 'undefined' && (() => {
          const editingObj = canvasState.objects.find(o => o.name === editingTextName);
          // Allow editing for text, text-box, and all architectural component types
          const architecturalTypes = [
            'api-gateway', 'microservice', 'database', 'cache', 'message-queue', 
            'load-balancer', 'storage', 'cdn', 'lambda', 'container', 'kubernetes', 
            'cloud', 'server', 'user', 'mobile-app', 'web-app', 'firewall', 'monitor',
            'llm', 'slm', 'vllm', 'llmd', 'kv-cache', 'vector-db',
            'agent-orchestrator', 'guardrail', 'model-router', 'embedding-model'
          ];
          const isEditableType = editingObj && (
            editingObj.type === 'text' || 
            editingObj.type === 'text-box' || 
            architecturalTypes.includes(editingObj.type)
          );
          if (!editingObj || !isEditableType) return null;
          
          // Determine the current display text - use content if available, otherwise displayName or name
          const currentText = editingObj.content || editingObj.displayName || editingObj.name || '';
          
          return (
            <textarea
              ref={textInputRef}
              value={currentText}
              onChange={(e) => {
                // Update both content and displayName when editing
                updateObject(editingTextName!, { 
                  content: e.target.value,
                  displayName: e.target.value
                });
              }}
              onBlur={() => {
                setEditingTextName(null);
                setTextInputPosition(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setEditingTextName(null);
                  setTextInputPosition(null);
                }
              }}
              style={{
                position: 'fixed',
                left: `${textInputPosition.x}px`,
                top: `${textInputPosition.y}px`,
                width: `${editingObj.width}px`,
                height: `${editingObj.height}px`,
                fontSize: `${editingObj.fontSize || 14}px`,
                fontStyle: editingObj.fontStyle || 'normal',
                color: '#1f2937',
                backgroundColor: '#f9fafb',
                padding: '8px',
                border: '2px solid #3B82F6',
                outline: 'none',
                resize: 'none',
                zIndex: 10000,
                fontFamily: 'inherit',
              }}
            />
          );
        })()}

        {/* Floating Connection Editor Bar (shown when an edge is selected) */}
        {activeConnectionIndex !== null && canvasState.connections[activeConnectionIndex] && (() => {
          const activeConn = canvasState.connections[activeConnectionIndex];
          const currentType = (activeConn.connectionType as ConnectionType) || ConnectionType.DEFAULT;
          const currentPattern = (forceLinePattern || activeConn.uidata?.linePattern || 'orthogonal') as
            | 'curved'
            | 'orthogonal'
            | 'stepped'
            | 'straight';
          const hasBottomBanner = Boolean(activeFlow || outageSim || flowDraft);

          return (
            <div
              data-testid="connection-editor-bar"
              onMouseDown={(e) => e.stopPropagation()}
              className={`absolute left-1/2 -translate-x-1/2 md:left-[calc(50%+var(--canvas-left-inset)/2)] z-40 flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md border border-gray-200 dark:border-neutral-700 shadow-2xl text-xs w-max max-w-[calc(100%-24px)] md:max-w-[calc(100%-var(--canvas-left-inset)-112px)] ${
                hasBottomBanner ? 'bottom-[86px]' : 'bottom-4'
              }`}
            >
              {/* Inline Label Text Input */}
              <div className="relative flex items-center">
                <Pencil size={12} className="absolute left-2.5 text-teal-600 dark:text-teal-400 pointer-events-none" />
                <input
                  type="text"
                  data-testid="connection-label-input"
                  value={activeConn.name || ''}
                  placeholder="Add connection label..."
                  aria-label="Connection label"
                  onChange={(e) =>
                    updateConnectionByIndex(activeConnectionIndex, { name: e.target.value })
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') {
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  className="pl-7 pr-6 py-1.5 w-44 sm:w-56 rounded-lg bg-gray-100 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-neutral-500 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
                {activeConn.name && (
                  <button
                    type="button"
                    aria-label="Clear connection label"
                    title="Clear label"
                    onClick={() => updateConnectionByIndex(activeConnectionIndex, { name: '' })}
                    className="absolute right-1.5 p-0.5 rounded text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              {/* Line Pattern Switcher */}
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-gray-100 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700">
                {(
                  [
                    ['curved', 'Curved'],
                    ['orthogonal', 'Ortho'],
                    ['stepped', 'Stepped'],
                    ['straight', 'Straight'],
                  ] as const
                ).map(([pattern, label]) => (
                  <button
                    key={pattern}
                    type="button"
                    data-testid={`connection-pattern-${pattern}`}
                    onClick={() => {
                      if (forceLinePattern) setForceLinePattern(null);
                      updateConnectionByIndex(activeConnectionIndex, {
                        uidata: {
                          ...activeConn.uidata,
                          linePattern: pattern,
                        },
                      });
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      currentPattern === pattern
                        ? 'bg-teal-600 text-white shadow-sm'
                        : 'text-gray-600 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-neutral-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Connection Type Selector */}
              <select
                data-testid="connection-type-select"
                aria-label="Connection type"
                value={currentType}
                onChange={(e) => {
                  const nextType = e.target.value as ConnectionType;
                  const typeDef = getConnectionTypeDefinition(nextType);
                  const style = typeDef?.defaultStyle;
                  updateConnectionByIndex(activeConnectionIndex, {
                    connectionType: nextType,
                    uidata: {
                      ...activeConn.uidata,
                      borderColor: style?.borderColor || activeConn.uidata?.borderColor,
                      borderThickness: style?.borderThickness || activeConn.uidata?.borderThickness,
                      borderStyle: style?.borderStyle || activeConn.uidata?.borderStyle,
                      arrowType: style?.arrowType || activeConn.uidata?.arrowType,
                    },
                  });
                }}
                className="px-2 py-1.5 rounded-lg bg-gray-100 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 text-gray-800 dark:text-gray-100 text-[11px] font-medium focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer max-w-[140px]"
              >
                {Object.entries(getConnectionTypesByCategory()).map(([category, types]) => (
                  <optgroup key={category} label={category}>
                    {types.map((t) => (
                      <option key={t.type} value={t.type}>
                        {t.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>

              {/* Reverse Direction */}
              <button
                type="button"
                data-testid="connection-reverse-button"
                onClick={() => reverseConnectionDirection(activeConnectionIndex)}
                title="Reverse connection direction"
                aria-label="Reverse connection direction"
                className="p-1.5 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800 hover:text-teal-600 dark:hover:text-teal-400 transition-colors"
              >
                <ArrowLeftRight size={14} />
              </button>

              {/* Delete Connection */}
              <button
                type="button"
                data-testid="connection-delete-button"
                onClick={() => {
                  const idxToDelete = activeConnectionIndex;
                  setEditingConnectionIndex(null);
                  setConnectionEditWorldPos(null);
                  removeConnection(idxToDelete);
                }}
                title="Delete connection"
                aria-label="Delete connection"
                className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/40 transition-colors"
              >
                <Trash2 size={14} />
              </button>

              {/* Close */}
              <button
                type="button"
                onClick={() => {
                  setActiveConnectionIndex(null);
                  setEditingConnectionIndex(null);
                  setConnectionEditWorldPos(null);
                }}
                title="Close connection editor"
                aria-label="Close connection editor"
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors"
              >
                <X size={14} />
              </button>
            </div>
          );
        })()}

        {/* Inline On-Canvas Connection Label Editor (triggered via double-click on any edge or label) */}
        {editingConnectionIndex !== null &&
          connectionEditWorldPos &&
          canvasState.connections[editingConnectionIndex] &&
          typeof document !== 'undefined' &&
          (() => {
            const editingConn = canvasState.connections[editingConnectionIndex];
            const stageRect = stageRef.current?.container().getBoundingClientRect();
            const rawLeft = (stageRect?.left || 0) + canvasState.x + connectionEditWorldPos.x * scale;
            const rawTop = (stageRect?.top || 0) + canvasState.y + connectionEditWorldPos.y * scale;
            const minLeft = (stageRect?.left || 0) + 120;
            const maxLeft = (stageRect?.right || window.innerWidth) - 120;
            const minTop = (stageRect?.top || 0) + 32;
            const maxTop = (stageRect?.bottom || window.innerHeight) - 32;
            const clampedLeft = Math.min(maxLeft, Math.max(minLeft, rawLeft));
            const clampedTop = Math.min(maxTop, Math.max(minTop, rawTop));

            return (
              <input
                ref={connectionInlineInputRef}
                data-testid="connection-inline-editor"
                type="text"
                value={editingConn.name || ''}
                placeholder="Connection label..."
                aria-label="Edit connection label inline"
                onChange={(e) =>
                  updateConnectionByIndex(editingConnectionIndex, { name: e.target.value })
                }
                onBlur={() => {
                  setEditingConnectionIndex(null);
                  setConnectionEditWorldPos(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setEditingConnectionIndex(null);
                    setConnectionEditWorldPos(null);
                  } else if (e.key === 'Escape') {
                    updateConnectionByIndex(editingConnectionIndex, {
                      name: connectionEditOriginalName,
                    });
                    setEditingConnectionIndex(null);
                    setConnectionEditWorldPos(null);
                  }
                }}
                style={{
                  position: 'fixed',
                  left: `${clampedLeft}px`,
                  top: `${clampedTop}px`,
                  transform: 'translate(-50%, -50%)',
                  zIndex: 10000,
                }}
                className="w-56 px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 text-gray-900 dark:text-gray-100 text-xs font-medium text-center border-2 border-teal-500 shadow-2xl outline-none"
              />
            );
          })()}

        {/* Group name editing overlay */}
        {editingGroupId && groupNameInputPosition && typeof document !== 'undefined' && (() => {
          const editingGroup = canvasState.designGroups.find(g => g.id === editingGroupId);
          if (!editingGroup) return null;
          
          // Use displayName if available, otherwise fall back to name
          const currentDisplayName = editingGroup.displayName || editingGroup.name || '';
          
          return (
            <input
              ref={groupNameInputRef}
              type="text"
              value={currentDisplayName}
              onChange={(e) => {
                // Update the group's displayName
                dispatch({
                  type: 'UPDATE_DESIGN_GROUP',
                  id: editingGroupId!,
                  coalesceKey: `group-name:${editingGroupId}`,
                  updates: { displayName: e.target.value }
                });
              }}
              onBlur={() => {
                setEditingGroupId(null);
                setGroupNameInputPosition(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') {
                  setEditingGroupId(null);
                  setGroupNameInputPosition(null);
                }
              }}
              style={{
                position: 'fixed',
                left: `${groupNameInputPosition.x}px`,
                top: `${groupNameInputPosition.y}px`,
                minWidth: '120px',
                height: '20px',
                fontSize: '12px',
                fontWeight: 'bold',
                color: 'white',
                backgroundColor: editingGroup.uidata?.borderColor || '#4CAF50',
                padding: '0 8px',
                border: '2px solid #3B82F6',
                borderRadius: '4px',
                outline: 'none',
                zIndex: 10000,
                fontFamily: 'inherit',
              }}
            />
          );
        })()}
        {/* Right-side Node Inspector Flyout */}
        {inspectedNodeName && (() => {
          const inspectedObj = canvasState.objects.find((o) => o.name === inspectedNodeName);
          if (!inspectedObj) return null;
          return (
            <NodeInspectorDrawer
              node={inspectedObj}
              connections={canvasState.connections}
              isOutageSimulated={killedNodeName === inspectedObj.name}
              onToggleOutage={(nodeName) => {
                setActiveFlowId(null);
                setKilledNodeName((prev) => (prev === nodeName ? null : nodeName));
              }}
              onClose={() => setInspectedNodeName(null)}
              onSelectNode={(neighborName) => {
                setActiveName(neighborName);
                setInspectedNodeName(neighborName);
                setActiveGroupId(null);
                setActiveConnectionIndex(null);
              }}
              onUpdateRuntimeSpec={(nodeName: string, nextSpec: NodeRuntimeSpec) => {
                const targetObj = canvasState.objects.find((o) => o.name === nodeName);
                if (!targetObj) return;
                const existingContext =
                  targetObj.context && typeof targetObj.context === 'object'
                    ? targetObj.context
                    : {};
                updateObject(nodeName, {
                  context: {
                    ...existingContext,
                    runtimeSpec: nextSpec,
                  },
                });
              }}
              onAskAI={(prompt: string, selectedNodeName?: string) => {
                setInspectedNodeName(null);
                window.dispatchEvent(
                  new CustomEvent('nighutlabs:ask-ai', {
                    detail: { prompt, selectedNodeName: selectedNodeName || inspectedObj.name },
                  }),
                );
              }}
            />
          );
        })()}
        {/* Right-side Architecture Review Workbench Drawer (ADRs, Export) */}
        {reviewDrawerTab && (
          <ArchitectureReviewDrawer
            designName={canvasState.name}
            designContext={canvasState.context}
            objects={canvasState.objects}
            connections={canvasState.connections}
            designGroups={canvasState.designGroups || []}
            adrs={adrs}
            initialTab={reviewDrawerTab}
            onClose={() => setReviewDrawerTab(null)}
            onFocusNode={(nodeName) => {
              setC4View('components');
              setActiveName(nodeName);
              setReviewDrawerTab(null);
              setInspectedNodeName(nodeName);
            }}
            onAskAI={(prompt, selectedNodeName) => {
              setReviewDrawerTab(null);
              window.dispatchEvent(
                new CustomEvent('nighutlabs:ask-ai', {
                  detail: { prompt, selectedNodeName },
                }),
              );
            }}
            onSaveADR={(input) => {
              const nextContext = upsertCustomADR(canvasState.context, input);
              dispatch({ type: 'SET_STATE', recordHistory: true, payload: { context: nextContext } });
              toast.success(
                isReadOnlyShowcase
                  ? `Saved ADR "${input.title.trim()}" locally in your browser.`
                  : `Saved ADR "${input.title.trim()}". Click Save to persist.`,
              );
            }}
            onDeleteADR={(adr) => {
              const nextContext = deleteADR(canvasState.context, adr);
              dispatch({ type: 'SET_STATE', recordHistory: true, payload: { context: nextContext } });
              toast.success(
                isReadOnlyShowcase
                  ? `Removed ${adr.id} locally in your browser.`
                  : `Removed ${adr.id}. Click Save to persist.`,
              );
            }}
          />
        )}
        {/* Right-side Manual Flow Builder Drawer */}
        {flowDraft && (
          <FlowEditorDrawer
            draft={flowDraft}
            editingFlowName={editingFlowName}
            objects={canvasState.objects}
            connections={canvasState.connections}
            onChange={setFlowDraft}
            onConnectNodes={(fromName, toName) => {
              const sourceObj = canvasState.objects.find((o) => o.name === fromName);
              const targetObj = canvasState.objects.find((o) => o.name === toName);
              if (!sourceObj || !targetObj) return;
              const optimalAnchors = findOptimalAnchors(sourceObj, targetObj);
              const typeDef = getConnectionTypeDefinition(selectedConnectionType);
              const defaultStyle = typeDef?.defaultStyle;
              const defaultData = getDefaultConnectionData(selectedConnectionType);
              dispatch({
                type: 'ADD_CONNECTION',
                payload: {
                  name: `${sourceObj.displayName || fromName} → ${targetObj.displayName || toName}`,
                  connectionType: selectedConnectionType,
                  connectionData: defaultData,
                  from: fromName,
                  to: toName,
                  fromPoint: optimalAnchors.fromPoint,
                  toPoint: optimalAnchors.toPoint,
                  uidata: {
                    borderColor: defaultStyle?.borderColor || '#14B8A6',
                    borderThickness: defaultStyle?.borderThickness || 2,
                    borderStyle: defaultStyle?.borderStyle || 'solid',
                    arrowType: defaultStyle?.arrowType || 'filled',
                    linePattern: forceLinePattern || 'orthogonal',
                  },
                },
              });
              toast.success(`Connected ${sourceObj.displayName || fromName} → ${targetObj.displayName || toName}`);
            }}
            onSave={() => {
              const updatedObjects = upsertCanvasFlow(
                canvasState.objects,
                flowDraft,
                editingFlowName,
              );
              dispatch({ type: 'SET_STATE', recordHistory: true, payload: { objects: updatedObjects } });
              const savedName = flowDraft.name.trim();
              const nextFlows = extractCanvasFlows(updatedObjects, canvasState.connections, canvasState.context);
              const created = nextFlows.find(
                (f) => f.name.toLowerCase() === savedName.toLowerCase(),
              );
              setFlowDraft(null);
              setEditingFlowName(null);
              if (created) setActiveFlowId(created.id);
              toast.success(
                isReadOnlyShowcase
                  ? `Flow "${savedName}" updated locally in your browser.`
                  : `Flow "${savedName}" updated. Click Save to persist.`,
              );
            }}
            onDelete={
              editingFlowName
                ? () => {
                    const updatedObjects = deleteCanvasFlow(
                      canvasState.objects,
                      editingFlowName,
                    );
                    dispatch({ type: 'SET_STATE', recordHistory: true, payload: { objects: updatedObjects } });
                    toast.success(
                      isReadOnlyShowcase
                        ? `Removed flow "${editingFlowName}" locally in your browser.`
                        : `Removed flow "${editingFlowName}". Click Save to persist.`,
                    );
                    setActiveFlowId(null);
                    setFlowDraft(null);
                    setEditingFlowName(null);
                  }
                : undefined
            }
            onClose={() => {
              setFlowDraft(null);
              setEditingFlowName(null);
            }}
          />
        )}
      </section>
    </div>
  );
};

export default CanvasTool;
