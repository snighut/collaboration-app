'use client';

import React, { useMemo, useState } from 'react';
import {
  X,
  ShieldCheck,
  AlertTriangle,
  AlertCircle,
  Info,
  Scale,
  DollarSign,
  FileCode2,
  Copy,
  Check,
  Download,
  Sparkles,
  Cpu,
  Plus,
  Pencil,
  Trash2,
  RotateCcw,
} from 'lucide-react';
import type { CanvasObject, Connection, DesignGroup } from '../types';
import type { IacProvider } from '../lib/nodeInspector';
import {
  DEFAULT_PRICING_CATALOG,
  exportToInfrastructureBundle,
  exportToMarkdownRFC,
  exportToMermaid,
  isArchNode,
  type AdrStatus,
  type ArchitectureADR,
  type ArchitectureCostEstimate,
  type ArchitectureHealthReport,
  type CustomADRInput,
  type PricingCatalog,
  type PricingProfileId,
} from '../lib/architectureAnalysis';

export type ReviewDrawerTab = 'health' | 'adrs' | 'cost' | 'export';

interface ArchitectureReviewDrawerProps {
  designName: string;
  designContext?: Record<string, unknown>;
  objects: CanvasObject[];
  connections: Connection[];
  designGroups: DesignGroup[];
  health: ArchitectureHealthReport;
  cost: ArchitectureCostEstimate;
  adrs: ArchitectureADR[];
  pricingProfile: PricingProfileId;
  pricingCatalog?: PricingCatalog;
  initialTab: ReviewDrawerTab;
  readOnly?: boolean;
  onClose: () => void;
  onFocusNode: (nodeName: string) => void;
  onAskAI: (prompt: string, selectedNodeName?: string) => void;
  onSaveADR: (input: CustomADRInput) => void;
  onDeleteADR: (adr: ArchitectureADR) => void;
  onChangePricingProfile: (profile: PricingProfileId) => void;
  onUpdateNodeCostOverride: (nodeName: string, overrideUsd: number | null) => void;
}

type ExportKind = 'mermaid' | 'rfc' | 'terraform' | 'kubernetes';

const PROVIDERS: Array<{ id: IacProvider; label: string }> = [
  { id: 'kubernetes', label: 'K8s' },
  { id: 'aws', label: 'AWS' },
  { id: 'azure', label: 'Azure' },
  { id: 'gcp', label: 'GCP' },
];

const ADR_STATUSES: readonly AdrStatus[] = ['Accepted', 'Proposed', 'Deprecated'];

const EMPTY_ADR_DRAFT: CustomADRInput = {
  title: '',
  nodeName: '',
  status: 'Accepted',
  decision: '',
  rationale: '',
  alternatives: '',
  revisitTrigger: '',
};

const ArchitectureReviewDrawer: React.FC<ArchitectureReviewDrawerProps> = ({
  designName,
  designContext,
  objects,
  connections,
  designGroups,
  health,
  cost,
  adrs,
  pricingProfile,
  pricingCatalog = DEFAULT_PRICING_CATALOG,
  initialTab,
  readOnly = false,
  onClose,
  onFocusNode,
  onAskAI,
  onSaveADR,
  onDeleteADR,
  onChangePricingProfile,
  onUpdateNodeCostOverride,
}) => {
  const [activeTab, setActiveTab] = useState<ReviewDrawerTab>(initialTab);
  const [exportKind, setExportKind] = useState<ExportKind>('mermaid');
  const [provider, setProvider] = useState<IacProvider>('aws');
  const [copied, setCopied] = useState(false);

  // Manual ADR add/edit form state
  const [adrForm, setAdrForm] = useState<CustomADRInput | null>(null);

  // Per-node custom cost inline editor state
  const [editingCostNode, setEditingCostNode] = useState<string | null>(null);
  const [costDraftValue, setCostDraftValue] = useState<string>('');

  React.useEffect(() => {
    setActiveTab(initialTab);
    setCopied(false);
  }, [initialTab]);

  const archNodes = useMemo(() => objects.filter(isArchNode), [objects]);

  const exportText = useMemo(() => {
    switch (exportKind) {
      case 'mermaid':
        return exportToMermaid(objects, connections, designGroups);
      case 'rfc':
        return exportToMarkdownRFC(designName, objects, connections, designGroups, designContext, pricingCatalog);
      case 'terraform':
        return exportToInfrastructureBundle(objects, connections, 'terraform', provider);
      case 'kubernetes':
        return exportToInfrastructureBundle(objects, connections, 'kubernetes');
    }
  }, [exportKind, provider, designName, designContext, objects, connections, designGroups]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const handleDownload = () => {
    const slug = (designName || 'architecture')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'architecture';
    const extMap: Record<ExportKind, string> = {
      mermaid: `${slug}.mmd`,
      rfc: `${slug}-rfc.md`,
      terraform: `${slug}-${provider}.tf`,
      kubernetes: `${slug}-k8s.yaml`,
    };
    const blob = new Blob([exportText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = extMap[exportKind];
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const scoreTone =
    health.score >= 85
      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800'
      : health.score >= 65
        ? 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800'
        : 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800';

  const statusTone = (status: AdrStatus) => {
    if (status === 'Proposed') return 'bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300';
    if (status === 'Deprecated') return 'bg-gray-200 dark:bg-neutral-800 text-gray-600 dark:text-gray-400';
    return 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300';
  };

  const catalogProfiles = pricingCatalog.profiles.length > 0 ? pricingCatalog.profiles : DEFAULT_PRICING_CATALOG.profiles;
  const activePricing = catalogProfiles.find((p) => p.id === pricingProfile) ?? catalogProfiles[0];

  return (
    <aside
      aria-label="Architecture Review Workbench"
      data-testid="architecture-review-drawer"
      className="fixed top-16 right-16 bottom-4 z-50 w-[460px] max-w-[92vw] flex flex-col rounded-2xl border border-gray-200 dark:border-neutral-700 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md shadow-2xl overflow-hidden text-gray-900 dark:text-gray-100"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-gray-200 dark:border-neutral-800 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold truncate">Architecture Review</h3>
          <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
            {designName || 'Current Canvas'}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close architecture review"
          className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors"
        >
          <X size={16} />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 border-b border-gray-200 dark:border-neutral-800 bg-gray-50 dark:bg-neutral-950/60 p-1 gap-1 text-[11px] font-medium">
        <button
          type="button"
          onClick={() => setActiveTab('health')}
          className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg transition-colors ${
            activeTab === 'health'
              ? 'bg-white dark:bg-neutral-800 text-teal-600 dark:text-teal-400 shadow-sm'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
          }`}
        >
          <ShieldCheck size={13} />
          <span>Health</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('adrs')}
          className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg transition-colors ${
            activeTab === 'adrs'
              ? 'bg-white dark:bg-neutral-800 text-teal-600 dark:text-teal-400 shadow-sm'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
          }`}
        >
          <Scale size={13} />
          <span>ADRs ({adrs.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('cost')}
          className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg transition-colors ${
            activeTab === 'cost'
              ? 'bg-white dark:bg-neutral-800 text-teal-600 dark:text-teal-400 shadow-sm'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
          }`}
        >
          <DollarSign size={13} />
          <span>Cost</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('export')}
          className={`flex items-center justify-center gap-1 py-1.5 px-1.5 rounded-lg transition-colors ${
            activeTab === 'export'
              ? 'bg-white dark:bg-neutral-800 text-teal-600 dark:text-teal-400 shadow-sm'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
          }`}
        >
          <FileCode2 size={13} />
          <span>Export</span>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
        {activeTab === 'health' && (
          <>
            <div className={`rounded-xl border p-3 flex items-center justify-between ${scoreTone}`}>
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                  Well-Architected Score
                </div>
                <div className="text-2xl font-bold mt-0.5">{health.score} / 100</div>
              </div>
              <div className="text-right text-[11px]">
                <div>{health.findings.length === 0 ? 'All checks passed' : `${health.findings.length} finding(s)`}</div>
                <div className="opacity-75">Live graph linter</div>
              </div>
            </div>

            {health.findings.length === 0 ? (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 text-center text-emerald-700 dark:text-emerald-300">
                No SPOF, security boundary, DLQ, or observability gaps detected on this canvas.
              </div>
            ) : (
              <div className="space-y-2.5">
                {health.findings.map((finding) => {
                  const Icon =
                    finding.severity === 'error'
                      ? AlertCircle
                      : finding.severity === 'warning'
                        ? AlertTriangle
                        : Info;
                  const badgeTone =
                    finding.severity === 'error'
                      ? 'border-red-200 dark:border-red-900/70 bg-red-50/60 dark:bg-red-950/25 text-red-700 dark:text-red-300'
                      : finding.severity === 'warning'
                        ? 'border-amber-200 dark:border-amber-900/70 bg-amber-50/60 dark:bg-amber-950/25 text-amber-700 dark:text-amber-300'
                        : 'border-sky-200 dark:border-sky-900/70 bg-sky-50/60 dark:bg-sky-950/25 text-sky-700 dark:text-sky-300';
                  return (
                    <div key={finding.id} className={`rounded-xl border p-3 space-y-1.5 ${badgeTone}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <Icon size={14} className="shrink-0" />
                          <span>{finding.title}</span>
                        </div>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 shrink-0">
                          {finding.pillar}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-800 dark:text-gray-200 leading-snug">
                        {finding.detail}
                      </p>
                      <p className="text-[11px] opacity-90">
                        <span className="font-semibold">Fix:</span> {finding.suggestion}
                      </p>
                      {finding.nodeNames.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {finding.nodeNames.slice(0, 4).map((name) => (
                            <button
                              key={name}
                              type="button"
                              onClick={() => onFocusNode(name)}
                              className="text-[10px] px-2 py-0.5 rounded-md bg-white/80 dark:bg-neutral-900/80 border border-current/20 hover:underline"
                            >
                              Focus {name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {activeTab === 'adrs' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] text-gray-600 dark:text-gray-400">
                {readOnly
                  ? 'Architecture Decision Records for this design (read-only).'
                  : 'Create, edit, or delete ADRs (persisted on canvas Save).'}
              </p>
              {!readOnly && !adrForm && (
                <button
                  type="button"
                  onClick={() => setAdrForm({ ...EMPTY_ADR_DRAFT })}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-semibold shrink-0"
                >
                  <Plus size={12} />
                  <span>Add ADR</span>
                </button>
              )}
            </div>

            {!readOnly && adrForm && (
              <div
                data-testid="adr-editor-form"
                className="rounded-xl border border-teal-300 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-950/25 p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-teal-700 dark:text-teal-300">
                    {adrForm.id ? `Edit ${adrForm.id}` : 'New Architecture Decision Record'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAdrForm(null)}
                    aria-label="Cancel ADR form"
                    className="p-0.5 rounded text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                  >
                    <X size={14} />
                  </button>
                </div>

                <input
                  type="text"
                  value={adrForm.title}
                  onChange={(e) => setAdrForm({ ...adrForm, title: e.target.value })}
                  placeholder="Title (e.g. Use PrivateLink for all LLM calls) *"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                />

                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="ADR Status"
                    value={adrForm.status}
                    onChange={(e) => setAdrForm({ ...adrForm, status: e.target.value as AdrStatus })}
                    className="px-2 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                  >
                    {ADR_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Linked Component"
                    value={adrForm.nodeName || ''}
                    onChange={(e) => setAdrForm({ ...adrForm, nodeName: e.target.value })}
                    className="px-2 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                  >
                    <option value="">Architecture-wide (no node)</option>
                    {archNodes.map((n) => (
                      <option key={n.name} value={n.name}>{n.displayName || n.name}</option>
                    ))}
                  </select>
                </div>

                <textarea
                  rows={2}
                  value={adrForm.decision}
                  onChange={(e) => setAdrForm({ ...adrForm, decision: e.target.value })}
                  placeholder="Decision — what did we choose?"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs resize-none"
                />
                <textarea
                  rows={2}
                  value={adrForm.rationale}
                  onChange={(e) => setAdrForm({ ...adrForm, rationale: e.target.value })}
                  placeholder="Rationale — why is this the right fit?"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs resize-none"
                />
                <input
                  type="text"
                  value={adrForm.alternatives}
                  onChange={(e) => setAdrForm({ ...adrForm, alternatives: e.target.value })}
                  placeholder="Alternatives considered"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                />
                <input
                  type="text"
                  value={adrForm.revisitTrigger}
                  onChange={(e) => setAdrForm({ ...adrForm, revisitTrigger: e.target.value })}
                  placeholder="Revisit when (scaling/cost tipping point)"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                />

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setAdrForm(null)}
                    className="px-2.5 py-1 rounded-lg border border-gray-300 dark:border-neutral-700 text-[11px]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!adrForm.title.trim()}
                    onClick={() => {
                      onSaveADR(adrForm);
                      setAdrForm(null);
                    }}
                    className="px-3 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-semibold disabled:opacity-40"
                  >
                    Save ADR
                  </button>
                </div>
              </div>
            )}

            {adrs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-gray-300 dark:border-neutral-700 p-4 text-center text-gray-500 dark:text-gray-400">
                {readOnly
                  ? 'No Architecture Decision Records documented for this design.'
                  : <>No ADRs yet. Click <strong>+ Add ADR</strong> to document an architecture decision.</>}
              </div>
            ) : (
              adrs.map((adr) => (
                <section
                  key={adr.id}
                  className="rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50/70 dark:bg-neutral-800/40 p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      disabled={!adr.nodeName}
                      onClick={() => adr.nodeName && onFocusNode(adr.nodeName)}
                      className="font-semibold text-left text-gray-900 dark:text-gray-100 hover:text-teal-600 dark:hover:text-teal-400 transition-colors disabled:hover:text-inherit"
                    >
                      <span className="text-teal-600 dark:text-teal-400 mr-1.5">{adr.id}</span>
                      {adr.title}
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      {adr.isCustom && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 font-semibold">
                          Custom
                        </span>
                      )}
                      <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-semibold ${statusTone(adr.status)}`}>
                        {adr.status}
                      </span>
                    </div>
                  </div>
                  {adr.decision && (
                    <p className="text-[11px] text-gray-700 dark:text-gray-300 leading-snug">
                      <span className="font-semibold">Decision:</span> {adr.decision}
                    </p>
                  )}
                  {adr.rationale && (
                    <p className="text-[11px] text-gray-700 dark:text-gray-300 leading-snug">
                      <span className="font-semibold">Rationale:</span> {adr.rationale}
                    </p>
                  )}
                  {adr.alternatives && (
                    <p className="text-[11px] text-gray-700 dark:text-gray-300 leading-snug">
                      <span className="font-semibold">Alternatives:</span> {adr.alternatives}
                    </p>
                  )}
                  {adr.revisitTrigger && (
                    <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-snug">
                      <span className="font-semibold">Revisit when:</span> {adr.revisitTrigger}
                    </p>
                  )}
                  <div className="pt-1 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {!readOnly && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setAdrForm({
                                id: adr.isCustom ? adr.id : undefined,
                                title: adr.title,
                                nodeName: adr.nodeName || '',
                                status: adr.status,
                                decision: adr.decision,
                                rationale: adr.rationale,
                                alternatives: adr.alternatives,
                                revisitTrigger: adr.revisitTrigger,
                              })
                            }
                            aria-label={`Edit ${adr.id}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-gray-300 dark:border-neutral-700 text-[11px] text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800"
                          >
                            <Pencil size={11} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteADR(adr)}
                            aria-label={`Delete ${adr.id}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-red-200 dark:border-red-900/60 text-[11px] text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 size={11} />
                            <span>Delete</span>
                          </button>
                        </>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onAskAI(adr.swapPrompt, adr.nodeName);
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-medium px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white transition-colors"
                    >
                      <Sparkles size={12} />
                      <span>Swap / Debate in AI</span>
                    </button>
                  </div>
                </section>
              ))
            )}
          </div>
        )}

        {activeTab === 'cost' && (
          <div className="space-y-3">
            {/* Pricing Profile Switcher */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                  Pricing Profile
                </span>
                <span className="text-[10px] text-gray-500 dark:text-gray-400 font-mono">
                  Rates: {pricingCatalog.source}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {catalogProfiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onChangePricingProfile(p.id)}
                    className={`text-left px-2.5 py-1.5 rounded-lg border text-[11px] transition-colors ${
                      pricingProfile === p.id
                        ? 'bg-teal-600 text-white border-teal-600 font-semibold'
                        : 'border-gray-200 dark:border-neutral-700 text-gray-700 dark:text-gray-300 hover:border-teal-400'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-gray-500 dark:text-gray-400">
                {activePricing.description}
              </p>
            </div>

            <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/50 dark:bg-teal-950/30 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                Monthly Estimate ({activePricing.label})
              </div>
              <div className="text-2xl font-bold text-gray-900 dark:text-white mt-0.5">
                ~${cost.monthlyUsd.toLocaleString()} / mo
              </div>
              <div className="mt-2 grid grid-cols-4 gap-2 text-[11px] text-gray-700 dark:text-gray-300">
                <div className="rounded-lg bg-white/70 dark:bg-neutral-900/70 p-2 text-center">
                  <div className="font-bold">{cost.totalVcpu}</div>
                  <div className="text-[10px] text-gray-500">vCPU</div>
                </div>
                <div className="rounded-lg bg-white/70 dark:bg-neutral-900/70 p-2 text-center">
                  <div className="font-bold">{cost.totalMemoryGi}G</div>
                  <div className="text-[10px] text-gray-500">RAM</div>
                </div>
                <div className="rounded-lg bg-white/70 dark:bg-neutral-900/70 p-2 text-center">
                  <div className="font-bold text-purple-600 dark:text-purple-400">{cost.totalGpus}</div>
                  <div className="text-[10px] text-gray-500">GPUs</div>
                </div>
                <div className="rounded-lg bg-white/70 dark:bg-neutral-900/70 p-2 text-center">
                  <div className="font-bold">{cost.totalStorageGi}G</div>
                  <div className="text-[10px] text-gray-500">SSD</div>
                </div>
              </div>
            </div>

            <p className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
              <Cpu size={13} className="shrink-0" />
              <span>
                {readOnly
                  ? 'Estimated monthly compute & storage breakdown by component.'
                  : 'Override any component\'s monthly `$` below (e.g. SaaS/API token spend) or tune replicas/GPUs in its Inspector.'}
              </span>
            </p>

            <div className="space-y-1.5">
              {cost.byNode.map((item) => {
                const pct = cost.monthlyUsd > 0 ? Math.max(4, Math.round((item.monthlyUsd / cost.monthlyUsd) * 100)) : 0;
                const isEditing = editingCostNode === item.nodeName;
                return (
                  <div
                    key={item.nodeName}
                    className="rounded-xl border border-gray-200 dark:border-neutral-800 hover:border-teal-400 dark:hover:border-teal-600 p-2.5 transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onFocusNode(item.nodeName)}
                        className="font-semibold truncate text-left hover:text-teal-600 dark:hover:text-teal-400"
                      >
                        {item.displayName}
                      </button>

                      {!readOnly && isEditing ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-gray-400">$</span>
                          <input
                            type="number"
                            min={0}
                            value={costDraftValue}
                            onChange={(e) => setCostDraftValue(e.target.value)}
                            className="w-20 px-1.5 py-0.5 rounded border border-teal-500 bg-white dark:bg-neutral-950 font-mono text-xs"
                            aria-label={`Monthly USD override for ${item.displayName}`}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const parsed = Number(costDraftValue);
                              if (Number.isFinite(parsed) && parsed >= 0) {
                                onUpdateNodeCostOverride(item.nodeName, Math.round(parsed));
                              }
                              setEditingCostNode(null);
                            }}
                            className="p-1 rounded bg-teal-600 text-white hover:bg-teal-700"
                            aria-label="Save cost override"
                          >
                            <Check size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCostNode(null)}
                            className="p-1 rounded border border-gray-300 dark:border-neutral-700"
                            aria-label="Cancel cost edit"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.isCustomCost && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-100 dark:bg-purple-950 text-purple-700 dark:text-purple-300 font-semibold">
                              Custom
                            </span>
                          )}
                          <span className="font-mono font-bold text-teal-700 dark:text-teal-300">
                            ${item.monthlyUsd.toLocaleString()}/mo
                          </span>
                          {!readOnly && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCostNode(item.nodeName);
                                  setCostDraftValue(String(item.monthlyUsd));
                                }}
                                title="Set custom monthly cost"
                                aria-label={`Edit monthly cost for ${item.displayName}`}
                                className="p-1 rounded hover:bg-gray-100 dark:hover:bg-neutral-800 text-gray-500"
                              >
                                <Pencil size={11} />
                              </button>
                              {item.isCustomCost && (
                                <button
                                  type="button"
                                  onClick={() => onUpdateNodeCostOverride(item.nodeName, null)}
                                  title="Reset to auto-calculated cost"
                                  aria-label={`Reset cost for ${item.displayName}`}
                                  className="p-1 rounded hover:bg-gray-100 dark:hover:bg-neutral-800 text-gray-500"
                                >
                                  <RotateCcw size={11} />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="text-[10px] text-gray-500 dark:text-gray-400">
                      {item.replicas}× · {item.vcpu} vCPU · {item.memoryGi}Gi RAM
                      {item.gpu > 0 ? ` · ${item.gpu} GPU` : ''}
                      {item.storageGi > 0 ? ` · ${item.storageGi}Gi SSD` : ''}
                    </div>
                    <div className="h-1.5 rounded-full bg-gray-200 dark:bg-neutral-800 overflow-hidden">
                      <div className="h-full rounded-full bg-teal-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'export' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'mermaid', label: 'Mermaid' },
                  { id: 'rfc', label: 'Markdown RFC' },
                  { id: 'terraform', label: 'Terraform Bundle' },
                  { id: 'kubernetes', label: 'Kubernetes YAML' },
                ] as const
              ).map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => {
                    setExportKind(k.id);
                    setCopied(false);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                    exportKind === k.id
                      ? 'bg-teal-600 text-white border-teal-600'
                      : 'border-gray-200 dark:border-neutral-700 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-neutral-800'
                  }`}
                >
                  {k.label}
                </button>
              ))}
            </div>

            {exportKind === 'terraform' && (
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase text-gray-500">Target:</span>
                {PROVIDERS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProvider(p.id)}
                    className={`px-2 py-0.5 rounded-md text-[11px] border ${
                      provider === p.id
                        ? 'bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-transparent font-semibold'
                        : 'border-gray-200 dark:border-neutral-700 text-gray-600 dark:text-gray-400'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-300 dark:border-neutral-700 hover:bg-gray-100 dark:hover:bg-neutral-800 text-[11px] font-medium"
              >
                {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-medium"
              >
                <Download size={12} />
                <span>Download</span>
              </button>
            </div>

            <pre
              data-testid="architecture-export-code"
              className="p-3 rounded-xl bg-neutral-950 text-emerald-300 border border-neutral-800 text-[11px] leading-relaxed overflow-x-auto font-mono whitespace-pre max-h-[58vh]"
            >
              {exportText}
            </pre>
          </div>
        )}
      </div>
    </aside>
  );
};

export default ArchitectureReviewDrawer;
