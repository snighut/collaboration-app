'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Info,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowLeft,
  Copy,
  Check,
  Download,
  Code2,
  Sparkles,
  Scale,
  Cpu,
  ZapOff,
} from 'lucide-react';
import type { CanvasObject, Connection } from '../types';
import { ARCHITECTURE_COMPONENTS } from '../constants';
import {
  extractNodeDetails,
  generateKubernetesManifest,
  generateTerraformSpec,
  sanitizeK8sName,
  type IacProvider,
  type NodeRuntimeSpec,
} from '../lib/nodeInspector';

interface NodeInspectorDrawerProps {
  node: CanvasObject;
  connections: Connection[];
  onClose: () => void;
  onSelectNode: (name: string) => void;
  onUpdateRuntimeSpec: (nodeName: string, nextSpec: NodeRuntimeSpec) => void;
  readOnly?: boolean;
  onAskAI: (prompt: string, selectedNodeName?: string) => void;
  isOutageSimulated?: boolean;
  onToggleOutage?: (nodeName: string) => void;
}

type InspectorTab = 'overview' | 'iac' | 'ai';
type SpecFormat = 'terraform' | 'kubernetes';

const PROVIDERS: Array<{ id: IacProvider; label: string }> = [
  { id: 'kubernetes', label: 'Kubernetes' },
  { id: 'aws', label: 'AWS' },
  { id: 'azure', label: 'Azure' },
  { id: 'gcp', label: 'GCP' },
];

const NodeInspectorDrawer: React.FC<NodeInspectorDrawerProps> = ({
  node,
  connections,
  onClose,
  onSelectNode,
  onUpdateRuntimeSpec,
  readOnly = false,
  onAskAI,
  isOutageSimulated = false,
  onToggleOutage,
}) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('overview');
  const [specFormat, setSpecFormat] = useState<SpecFormat>('terraform');
  const [provider, setProvider] = useState<IacProvider>('kubernetes');
  const [copied, setCopied] = useState(false);

  const details = useMemo(() => extractNodeDetails(node, connections), [node, connections]);
  const componentDef = ARCHITECTURE_COMPONENTS[node.type as keyof typeof ARCHITECTURE_COMPONENTS];
  const accentColor = node.borderColor || componentDef?.color || '#3B82F6';

  useEffect(() => {
    setCopied(false);
  }, [node.name]);

  const generatedSpec = useMemo(() => {
    if (specFormat === 'kubernetes') {
      return generateKubernetesManifest(details, 'preview');
    }
    return generateTerraformSpec(details, provider);
  }, [details, specFormat, provider]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(generatedSpec);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const handleDownload = () => {
    const ext = specFormat === 'kubernetes' ? 'yaml' : 'tf';
    const filename = `${sanitizeK8sName(details.name)}-${specFormat === 'kubernetes' ? 'k8s' : provider}.${ext}`;
    const blob = new Blob([generatedSpec], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const updateSpecField = <K extends keyof NodeRuntimeSpec>(field: K, value: NodeRuntimeSpec[K]) => {
    if (readOnly) return;
    onUpdateRuntimeSpec(node.name, {
      ...details.runtimeSpec,
      [field]: value,
    });
  };

  const neighborSummary = [
    details.inbound.length ? `Inbound: ${details.inbound.map((n) => `${n.name} (${n.label})`).join(', ')}` : 'Inbound: none',
    details.outbound.length ? `Outbound: ${details.outbound.map((n) => `${n.name} (${n.label})`).join(', ')}` : 'Outbound: none',
  ].join('. ');

  const aiPrompts = [
    {
      title: 'Stress-test failure modes & blast radius',
      description: 'Analyze cascading failures, retry storms, and recovery gaps around this node.',
      prompt: `Analyze failure modes, single points of failure, and blast radius for "${details.displayName}" (type: ${details.type}, purpose: ${details.purpose}). ${neighborSummary}. Suggest concrete mitigations.`,
    },
    {
      title: 'Deep-dive trade-offs & alternatives',
      description: 'Compare cost, latency, and operational complexity against competing technologies.',
      prompt: `Compare architectural pros, cons, latency/cost trade-offs, and alternatives for "${details.displayName}" (${details.type}, purpose: ${details.purpose}). ${neighborSummary}. Current alternatives noted: ${details.alternatives}.`,
    },
    {
      title: 'Harden Terraform & Kubernetes security',
      description: 'Review NetworkPolicy, KMS encryption, IAM least privilege, and autoscaling.',
      prompt: `Review and harden the Kubernetes and ${provider.toUpperCase()} Terraform deployment spec for "${details.displayName}" (${details.type}, replicas=${details.runtimeSpec.replicas}, cpu=${details.runtimeSpec.cpu}, memory=${details.runtimeSpec.memory}, gpu=${details.runtimeSpec.gpu}). ${neighborSummary}.`,
    },
    {
      title: 'Define SLOs, metrics & alerting',
      description: 'Specify golden signals, queue/GPU saturation alarms, and runbook checks.',
      prompt: `Define production SLOs, Prometheus metrics, and alert thresholds for "${details.displayName}" (${details.type}, purpose: ${details.purpose}).`,
    },
    {
      title: 'Patch this node & neighbors (subgraph refinement)',
      description: 'Propose targeted architectural upgrades around this component without redesigning the whole system.',
      prompt: `Propose a targeted subgraph patch focused only on "${details.displayName}" (${details.type}) and its immediate neighbors (${neighborSummary}): add high-availability failover, caching/buffering, or security hardening while preserving the rest of the loaded design.`,
    },
  ];

  return (
    <aside
      aria-label={`Node details for ${details.displayName}`}
      data-testid="node-inspector-drawer"
      className="fixed top-16 inset-x-3 bottom-3 z-[2050] md:left-auto md:right-16 md:bottom-4 md:z-50 md:w-[440px] md:max-w-[calc(100vw-5rem)] flex flex-col rounded-2xl border border-gray-200 dark:border-neutral-700 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md shadow-2xl overflow-hidden text-gray-900 dark:text-gray-100"
    >
      {/* Header */}
      <div className="px-4 py-3.5 border-b border-gray-200 dark:border-neutral-800 flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
            style={{ borderColor: accentColor, backgroundColor: `${accentColor}1A` }}
          >
            {componentDef ? (
              <svg
                viewBox="0 0 24 24"
                className="w-5 h-5"
                fill="none"
                stroke={accentColor}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={componentDef.iconPath} />
              </svg>
            ) : (
              <Info size={18} style={{ color: accentColor }} />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-bold truncate" title={details.displayName}>
              {details.displayName}
            </h3>
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              <span
                className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full"
                style={{ backgroundColor: `${accentColor}22`, color: accentColor }}
              >
                {details.type}
              </span>
              {details.role !== details.type && (
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-gray-100 dark:bg-neutral-800 text-gray-600 dark:text-gray-300">
                  {details.role}
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {onToggleOutage && (
            <button
              type="button"
              onClick={() => onToggleOutage(node.name)}
              title={isOutageSimulated ? 'Stop outage simulation' : 'Simulate outage blast radius'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                isOutageSimulated
                  ? 'bg-red-600 text-white border-red-600 hover:bg-red-700'
                  : 'border-red-300/70 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40'
              }`}
            >
              <ZapOff size={13} />
              <span>{isOutageSimulated ? 'Restore' : 'Kill Node'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close node inspector"
            className="p-1.5 rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-neutral-800 transition-colors"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-3 pt-2 pb-0 border-b border-gray-200 dark:border-neutral-800 flex gap-1 bg-gray-50/70 dark:bg-neutral-950/40">
        {(
          [
            { id: 'overview', label: 'Trade-offs', icon: Scale },
            { id: 'iac', label: 'Terraform / K8s', icon: Code2 },
            { id: 'ai', label: 'Ask AI', icon: Sparkles },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const isSelected = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition-colors ${
                isSelected
                  ? 'border-blue-500 text-blue-600 dark:text-blue-400 bg-white dark:bg-neutral-900'
                  : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'
              }`}
            >
              <Icon size={13} />
              {label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
        {activeTab === 'overview' && (
          <>
            {/* Purpose */}
            <section className="rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50/80 dark:bg-neutral-800/40 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-1">
                Purpose
              </div>
              <p className="text-xs leading-relaxed text-gray-800 dark:text-gray-200">
                {details.purpose}
              </p>
              {details.mechanisms.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {details.mechanisms.map((mech, idx) => (
                    <span
                      key={idx}
                      className="text-[11px] px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60"
                    >
                      {mech}
                    </span>
                  ))}
                </div>
              )}
            </section>

            {/* Pros & Cons */}
            <div className="grid grid-cols-1 gap-3">
              <section className="rounded-xl border border-emerald-200/70 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/25 p-3">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1.5">
                  <CheckCircle2 size={13} /> Pros &amp; Strengths
                </div>
                <ul className="space-y-1.5">
                  {details.pros.map((pro, idx) => (
                    <li key={idx} className="flex items-start gap-1.5 text-gray-800 dark:text-gray-200 leading-snug">
                      <span className="text-emerald-500 mt-0.5">•</span>
                      <span>{pro}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section className="rounded-xl border border-amber-200/70 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/25 p-3">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 mb-1.5">
                  <AlertTriangle size={13} /> Cons, Risks &amp; Limitations
                </div>
                <ul className="space-y-1.5">
                  {details.cons.map((con, idx) => (
                    <li key={idx} className="flex items-start gap-1.5 text-gray-800 dark:text-gray-200 leading-snug">
                      <span className="text-amber-500 mt-0.5">•</span>
                      <span>{con}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            {/* Alternatives & Scaling */}
            <section className="rounded-xl border border-gray-200 dark:border-neutral-800 p-3 space-y-2.5">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-0.5">
                  Alternatives &amp; Trade-offs
                </div>
                <p className="text-gray-700 dark:text-gray-300 leading-relaxed">
                  {details.alternatives}
                </p>
              </div>
              <div className="pt-2 border-t border-gray-200/80 dark:border-neutral-800">
                <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400 mb-0.5">
                  Scaling Strategy
                </div>
                <p className="text-gray-700 dark:text-gray-300 leading-relaxed">
                  {details.scalingPlan}
                </p>
              </div>
            </section>

            {/* Flow Contracts */}
            {details.flowContracts.length > 0 && (
              <section className="rounded-xl border border-purple-200/70 dark:border-purple-900/60 bg-purple-50/40 dark:bg-purple-950/20 p-3 space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-400">
                  Owned Flow Contracts ({details.flowContracts.length})
                </div>
                {details.flowContracts.map((flow, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg bg-white/80 dark:bg-neutral-900/80 border border-purple-200/60 dark:border-purple-900/50 p-2.5 space-y-1"
                  >
                    <div className="font-semibold text-gray-900 dark:text-gray-100">{flow.name}</div>
                    {flow.invariant && (
                      <p className="text-[11px] text-gray-700 dark:text-gray-300">
                        <span className="font-semibold">Invariant:</span> {flow.invariant}
                      </p>
                    )}
                    {flow.enforcement && (
                      <p className="text-[11px] text-gray-700 dark:text-gray-300">
                        <span className="font-semibold">Enforcement:</span> {flow.enforcement}
                      </p>
                    )}
                    {flow.recovery && (
                      <p className="text-[11px] text-gray-700 dark:text-gray-300">
                        <span className="font-semibold">Recovery:</span> {flow.recovery}
                      </p>
                    )}
                  </div>
                ))}
              </section>
            )}

            {/* Connected Neighbors */}
            <section className="rounded-xl border border-gray-200 dark:border-neutral-800 p-3 space-y-2.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                Topology Connections ({details.inbound.length} in · {details.outbound.length} out)
              </div>
              {details.inbound.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-gray-500 dark:text-gray-400 flex items-center gap-1">
                    <ArrowLeft size={11} /> Inbound Callers
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {details.inbound.map((peer, idx) => (
                      <button
                        key={`${peer.name}-${idx}`}
                        type="button"
                        onClick={() => onSelectNode(peer.name)}
                        className="text-left text-[11px] px-2 py-1 rounded-md bg-gray-100 dark:bg-neutral-800 hover:bg-blue-100 dark:hover:bg-blue-900/40 border border-gray-200 dark:border-neutral-700 transition-colors"
                        title={peer.label}
                      >
                        <span className="font-semibold text-blue-600 dark:text-blue-400">{peer.name}</span>
                        <span className="text-gray-500 dark:text-gray-400"> · {peer.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {details.outbound.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold text-gray-500 dark:text-gray-400 flex items-center gap-1">
                    <ArrowRight size={11} /> Outbound Dependencies
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {details.outbound.map((peer, idx) => (
                      <button
                        key={`${peer.name}-${idx}`}
                        type="button"
                        onClick={() => onSelectNode(peer.name)}
                        className="text-left text-[11px] px-2 py-1 rounded-md bg-gray-100 dark:bg-neutral-800 hover:bg-blue-100 dark:hover:bg-blue-900/40 border border-gray-200 dark:border-neutral-700 transition-colors"
                        title={peer.label}
                      >
                        <span className="font-semibold text-teal-600 dark:text-teal-400">{peer.name}</span>
                        <span className="text-gray-500 dark:text-gray-400"> · {peer.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {details.inbound.length === 0 && details.outbound.length === 0 && (
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  No connections wired to this node yet.
                </p>
              )}
            </section>
          </>
        )}

        {activeTab === 'iac' && (
          <>
            {/* Format + Provider Controls */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex rounded-lg border border-gray-200 dark:border-neutral-700 p-0.5 bg-gray-100 dark:bg-neutral-800">
                <button
                  type="button"
                  onClick={() => setSpecFormat('terraform')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                    specFormat === 'terraform'
                      ? 'bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-gray-600 dark:text-gray-300'
                  }`}
                >
                  Terraform / OpenTofu
                </button>
                <button
                  type="button"
                  onClick={() => setSpecFormat('kubernetes')}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                    specFormat === 'kubernetes'
                      ? 'bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-gray-600 dark:text-gray-300'
                  }`}
                >
                  Kubernetes YAML
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-gray-50 dark:hover:bg-neutral-700 transition-colors"
                >
                  {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border border-gray-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-gray-50 dark:hover:bg-neutral-700 transition-colors"
                >
                  <Download size={12} />
                  Save
                </button>
              </div>
            </div>

            {specFormat === 'terraform' && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {PROVIDERS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setProvider(p.id)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-full border transition-colors ${
                      provider === p.id
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'border-gray-200 dark:border-neutral-700 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            )}

            {/* Runtime Knobs */}
            <section className="rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50/80 dark:bg-neutral-800/40 p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-gray-400">
                <Cpu size={12} /> {readOnly ? 'Runtime Spec' : 'Runtime Spec (persisted on save)'}
              </div>
              <fieldset disabled={readOnly} className="grid grid-cols-3 gap-2 disabled:opacity-75">
                <label className="block">
                  <span className="text-[10px] text-gray-500 dark:text-gray-400">Replicas</span>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={details.runtimeSpec.replicas}
                    onChange={(e) => updateSpecField('replicas', Math.max(1, Number(e.target.value) || 1))}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded-md border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-gray-500 dark:text-gray-400">CPU</span>
                  <input
                    type="text"
                    value={details.runtimeSpec.cpu}
                    onChange={(e) => updateSpecField('cpu', e.target.value)}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded-md border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-gray-500 dark:text-gray-400">Memory</span>
                  <input
                    type="text"
                    value={details.runtimeSpec.memory}
                    onChange={(e) => updateSpecField('memory', e.target.value)}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded-md border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-gray-500 dark:text-gray-400">GPUs</span>
                  <input
                    type="number"
                    min={0}
                    max={16}
                    value={details.runtimeSpec.gpu}
                    onChange={(e) => updateSpecField('gpu', Math.max(0, Number(e.target.value) || 0))}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded-md border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-gray-500 dark:text-gray-400">Port</span>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={details.runtimeSpec.port}
                    onChange={(e) => updateSpecField('port', Math.max(1, Number(e.target.value) || 8080))}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded-md border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] text-gray-500 dark:text-gray-400">Storage (Gi)</span>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={details.runtimeSpec.storageGi}
                    onChange={(e) => updateSpecField('storageGi', Math.max(0, Number(e.target.value) || 0))}
                    className="mt-0.5 w-full px-2 py-1 text-xs rounded-md border border-gray-300 dark:border-neutral-700 bg-white dark:bg-neutral-900"
                  />
                </label>
              </fieldset>
            </section>

            {/* Generated IaC Code Block */}
            <pre
              data-testid="node-iac-code"
              className="p-3 rounded-xl bg-neutral-950 text-emerald-300 border border-neutral-800 text-[11px] leading-relaxed overflow-x-auto font-mono whitespace-pre"
            >
              {generatedSpec}
            </pre>
          </>
        )}

        {activeTab === 'ai' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-relaxed">
              Launch a scoped architectural review for <strong className="text-gray-900 dark:text-gray-100">{details.displayName}</strong> directly in the AI Assistant:
            </p>
            {aiPrompts.map((item, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onAskAI(item.prompt, node.name)}
                className="w-full text-left p-3 rounded-xl border border-gray-200 dark:border-neutral-800 bg-gray-50/70 dark:bg-neutral-800/40 hover:border-blue-400 dark:hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-all"
              >
                <div className="font-semibold text-gray-900 dark:text-gray-100 flex items-center justify-between gap-2">
                  <span>{item.title}</span>
                  <Sparkles size={13} className="text-blue-500 shrink-0" />
                </div>
                <p className="text-[11px] text-gray-600 dark:text-gray-400 mt-1 leading-snug">
                  {item.description}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};

export default NodeInspectorDrawer;
