'use client';

import React, { useMemo } from 'react';
import {
  X,
  Workflow,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Link2,
  Check,
  MousePointerClick,
} from 'lucide-react';
import type { CanvasObject, Connection } from '../types';
import {
  getConnectionEndpoints,
  isArchNode,
  type ManualFlowDraft,
} from '../lib/architectureAnalysis';

interface FlowEditorDrawerProps {
  draft: ManualFlowDraft;
  editingFlowName: string | null;
  objects: CanvasObject[];
  connections: Connection[];
  onChange: (next: ManualFlowDraft) => void;
  onConnectNodes: (fromName: string, toName: string) => void;
  onSave: () => void;
  onDelete?: () => void;
  onClose: () => void;
}

const FlowEditorDrawer: React.FC<FlowEditorDrawerProps> = ({
  draft,
  editingFlowName,
  objects,
  connections,
  onChange,
  onConnectNodes,
  onSave,
  onDelete,
  onClose,
}) => {
  const archNodes = useMemo(() => objects.filter(isArchNode), [objects]);
  const nodeByName = useMemo(
    () => new Map(archNodes.map((n) => [n.name, n])),
    [archNodes],
  );

  const edgeSet = useMemo(() => {
    const set = new Set<string>();
    for (const c of connections) {
      const { from, to } = getConnectionEndpoints(c);
      if (from && to) set.add(`${from}->${to}`);
    }
    return set;
  }, [connections]);

  const toggleNode = (name: string) => {
    const exists = draft.nodeNames.includes(name);
    onChange({
      ...draft,
      nodeNames: exists
        ? draft.nodeNames.filter((n) => n !== name)
        : [...draft.nodeNames, name],
    });
  };

  const moveNode = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.nodeNames.length) return;
    const copy = [...draft.nodeNames];
    [copy[index], copy[target]] = [copy[target], copy[index]];
    onChange({ ...draft, nodeNames: copy });
  };

  const canSave = draft.name.trim().length > 0 && draft.nodeNames.length >= 2;

  return (
    <aside
      aria-label="Manual Flow Builder"
      data-testid="flow-editor-drawer"
      className="fixed top-16 inset-x-3 bottom-3 z-[2050] md:left-auto md:right-16 md:bottom-4 md:z-50 md:w-[440px] md:max-w-[calc(100vw-5rem)] flex flex-col rounded-2xl border border-teal-300 dark:border-teal-800 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md shadow-2xl overflow-hidden text-gray-900 dark:text-gray-100"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-200 dark:border-neutral-800 flex items-center justify-between gap-2 bg-teal-50/60 dark:bg-teal-950/30">
        <div className="flex items-center gap-2 min-w-0">
          <Workflow size={16} className="text-teal-600 dark:text-teal-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-bold truncate">
              {editingFlowName ? `Edit Flow: ${editingFlowName}` : 'Create Architecture Flow'}
            </h3>
            <p className="text-[11px] text-teal-700 dark:text-teal-300 flex items-center gap-1">
              <MousePointerClick size={11} />
              <span>Click nodes on canvas in order or toggle below</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close flow builder"
          className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-neutral-800"
        >
          <X size={16} />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {/* Flow Name */}
        <label className="block space-y-1">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            Flow Name *
          </span>
          <input
            type="text"
            value={draft.name}
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
            placeholder="e.g. Checkout Payment Path, RAG Retrieval Flow"
            className="w-full px-3 py-2 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </label>

        {/* Ordered Hops + Auto-Connect */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
              Flow Sequence ({draft.nodeNames.length} nodes)
            </span>
            {draft.nodeNames.length > 0 && (
              <button
                type="button"
                onClick={() => onChange({ ...draft, nodeNames: [] })}
                className="text-[11px] text-red-500 hover:underline"
              >
                Clear steps
              </button>
            )}
          </div>

          {draft.nodeNames.length === 0 ? (
            <div className="rounded-xl border border-dashed border-teal-300 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/20 p-3 text-center text-[11px] text-gray-600 dark:text-gray-400">
              Click any 2+ nodes directly on the canvas (in request order) or select them from the list below.
            </div>
          ) : (
            <div className="space-y-1.5">
              {draft.nodeNames.map((name, idx) => {
                const node = nodeByName.get(name);
                const nextName = draft.nodeNames[idx + 1];
                const hasEdgeToNext = nextName
                  ? edgeSet.has(`${name}->${nextName}`) || edgeSet.has(`${nextName}->${name}`)
                  : true;
                return (
                  <React.Fragment key={`${name}-${idx}`}>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-800/50 px-2.5 py-1.5">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-teal-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <span className="font-semibold truncate">
                          {node?.displayName || name}
                        </span>
                        {node?.type && (
                          <span className="text-[10px] text-gray-500 dark:text-gray-400 shrink-0">
                            ({node.type})
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => moveNode(idx, -1)}
                          disabled={idx === 0}
                          aria-label="Move up"
                          className="p-1 rounded hover:bg-gray-200 dark:hover:bg-neutral-700 disabled:opacity-30"
                        >
                          <ArrowUp size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveNode(idx, 1)}
                          disabled={idx === draft.nodeNames.length - 1}
                          aria-label="Move down"
                          className="p-1 rounded hover:bg-gray-200 dark:hover:bg-neutral-700 disabled:opacity-30"
                        >
                          <ArrowDown size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleNode(name)}
                          aria-label={`Remove ${name}`}
                          className="p-1 rounded text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    </div>
                    {nextName && !hasEdgeToNext && (
                      <div className="pl-7 flex items-center justify-between gap-2 text-[11px] text-amber-700 dark:text-amber-300">
                        <span>No arrow between {node?.displayName || name} → {nodeByName.get(nextName)?.displayName || nextName}</span>
                        <button
                          type="button"
                          onClick={() => onConnectNodes(name, nextName)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-medium shrink-0"
                        >
                          <Link2 size={11} />
                          <span>Connect</span>
                        </button>
                      </div>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        {/* All Canvas Nodes Picker */}
        <div className="space-y-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            Add / Toggle Canvas Components
          </span>
          <div className="max-h-36 overflow-y-auto rounded-xl border border-gray-200 dark:border-neutral-800 p-2 flex flex-wrap gap-1.5">
            {archNodes.map((node) => {
              const selected = draft.nodeNames.includes(node.name);
              return (
                <button
                  key={node.name}
                  type="button"
                  onClick={() => toggleNode(node.name)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border transition-colors ${
                    selected
                      ? 'bg-teal-600 text-white border-teal-600 font-medium'
                      : 'border-gray-200 dark:border-neutral-700 text-gray-700 dark:text-gray-300 hover:border-teal-400'
                  }`}
                >
                  {selected ? <Check size={11} /> : <Plus size={11} />}
                  <span>{node.displayName || node.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Engineering Contract Fields */}
        <div className="space-y-2.5 pt-2 border-t border-gray-200 dark:border-neutral-800">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
            Flow Contract (Optional — used in Walkthrough, RFC &amp; AI Chat)
          </span>
          <label className="block space-y-1">
            <span className="text-[11px] text-gray-600 dark:text-gray-400">Invariant</span>
            <input
              type="text"
              value={draft.invariant || ''}
              onChange={(e) => onChange({ ...draft, invariant: e.target.value })}
              placeholder="e.g. Every write commits atomically with an outbox row"
              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-gray-600 dark:text-gray-400">Enforcement</span>
            <input
              type="text"
              value={draft.enforcement || ''}
              onChange={(e) => onChange({ ...draft, enforcement: e.target.value })}
              placeholder="e.g. JWT auth + idempotency key checked at service boundary"
              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-gray-600 dark:text-gray-400">Failure Recovery</span>
            <input
              type="text"
              value={draft.recovery || ''}
              onChange={(e) => onChange({ ...draft, recovery: e.target.value })}
              placeholder="e.g. Retry with jitter; route poison events to DeadLetterQueue"
              className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </label>
        </div>
      </div>

      {/* Footer */}
      <div className="px-4 py-3 border-t border-gray-200 dark:border-neutral-800 flex items-center justify-between gap-2 bg-gray-50/70 dark:bg-neutral-950/60">
        {editingFlowName && onDelete ? (
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
          >
            <Trash2 size={13} />
            <span>Delete</span>
          </button>
        ) : (
          <span className="text-[11px] text-gray-500 dark:text-gray-400">
            Click Save on canvas to persist
          </span>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 text-xs font-medium hover:bg-gray-100 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSave}
            disabled={!canSave}
            className="px-3.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {editingFlowName ? 'Update Flow' : 'Save Flow'}
          </button>
        </div>
      </div>
    </aside>
  );
};

export default FlowEditorDrawer;
