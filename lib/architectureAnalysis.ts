import type { AssetType, CanvasObject, Connection, DesignGroup } from '../types';
import {
  extractNodeDetails,
  generateKubernetesManifest,
  generateTerraformSpec,
  type IacProvider,
} from './nodeInspector';

export type ArchitecturePillar = 'Reliability' | 'Security' | 'Performance' | 'Cost';
export type LintSeverity = 'error' | 'warning' | 'info';

export interface ArchitectureFlow {
  id: string;
  name: string;
  nodeNames: string[];
  connectionIndices: number[];
  stepMap: Record<number, number>;
  invariant?: string;
  enforcement?: string;
  recovery?: string;
  synthetic?: boolean;
}

export interface ArchitectureLintFinding {
  id: string;
  severity: LintSeverity;
  pillar: ArchitecturePillar;
  title: string;
  detail: string;
  nodeNames: string[];
  suggestion: string;
}

export interface ArchitectureHealthReport {
  score: number;
  findings: ArchitectureLintFinding[];
  nodeSeverities: Record<string, LintSeverity>;
}

export type PricingProfileId = 'cloud-on-demand' | 'reserved-1yr' | 'spot-preemptible' | 'homelab';

export interface PricingProfile {
  id: PricingProfileId;
  label: string;
  description: string;
  computeMultiplier: number;
  storageRatePerGi: number;
}

export const PRICING_PROFILES: readonly PricingProfile[] = [
  {
    id: 'cloud-on-demand',
    label: 'Cloud On-Demand',
    description: 'Blended AWS/GCP/Azure on-demand rates (~$30/vCPU, $4/GiB, $1,150/GPU)',
    computeMultiplier: 1.0,
    storageRatePerGi: 0.12,
  },
  {
    id: 'reserved-1yr',
    label: '1-Yr Reserved (-35%)',
    description: '1-year Savings Plan / Reserved Instance commitment',
    computeMultiplier: 0.65,
    storageRatePerGi: 0.12,
  },
  {
    id: 'spot-preemptible',
    label: 'Spot / Preemptible (-65%)',
    description: 'Interruptible compute/GPU capacity with fallback pools',
    computeMultiplier: 0.35,
    storageRatePerGi: 0.12,
  },
  {
    id: 'homelab',
    label: 'Homelab / Self-Hosted',
    description: 'Amortized power & local hardware overhead only',
    computeMultiplier: 0.08,
    storageRatePerGi: 0.02,
  },
];

export interface PricingUnitRates {
  vcpuMonthlyUsd: number;
  memoryGiMonthlyUsd: number;
  gpuMonthlyUsd: number;
  storageGiMonthlyUsd: number;
}

export interface PricingCatalog {
  currency: 'USD';
  source: string;
  updatedAt: string;
  unitRates: PricingUnitRates;
  profiles: readonly PricingProfile[];
}

export const DEFAULT_PRICING_CATALOG: PricingCatalog = {
  currency: 'USD',
  source: 'fallback-default',
  updatedAt: '2026-12-24',
  unitRates: {
    vcpuMonthlyUsd: 30,
    memoryGiMonthlyUsd: 4,
    gpuMonthlyUsd: 1150,
    storageGiMonthlyUsd: 0.12,
  },
  profiles: PRICING_PROFILES,
};

export function resolvePricingProfile(
  raw: unknown,
  catalog: PricingCatalog = DEFAULT_PRICING_CATALOG,
): PricingProfile {
  const list = catalog.profiles.length > 0 ? catalog.profiles : PRICING_PROFILES;
  return list.find((p) => p.id === raw) ?? list[0];
}

export interface NodeCostEstimate {
  nodeName: string;
  displayName: string;
  type: AssetType;
  replicas: number;
  vcpu: number;
  memoryGi: number;
  gpu: number;
  storageGi: number;
  monthlyUsd: number;
  isCustomCost: boolean;
}

export interface ArchitectureCostEstimate {
  pricingProfile: PricingProfileId;
  monthlyUsd: number;
  totalReplicas: number;
  totalVcpu: number;
  totalMemoryGi: number;
  totalGpus: number;
  totalStorageGi: number;
  byNode: NodeCostEstimate[];
}

export type OutageNodeStatus = 'killed' | 'impacted' | 'degraded' | 'healthy';

export interface OutageSimulationResult {
  killedNodeName: string;
  killedDisplayName: string;
  statuses: Record<string, OutageNodeStatus>;
  brokenConnectionIndices: number[];
  mitigatedConnectionIndices: number[];
  impactedCount: number;
  degradedCount: number;
  recoveryNotes: Array<{ nodeName: string; flowName: string; recovery: string }>;
}

export type AdrStatus = 'Proposed' | 'Accepted' | 'Deprecated';

export interface ArchitectureADR {
  id: string;
  title: string;
  nodeName?: string;
  nodeDisplayName?: string;
  nodeType?: AssetType;
  status: AdrStatus;
  decision: string;
  rationale: string;
  alternatives: string;
  revisitTrigger: string;
  swapPrompt: string;
  isCustom?: boolean;
}

export interface CustomADRInput {
  id?: string;
  title: string;
  nodeName?: string;
  status: AdrStatus;
  decision: string;
  rationale: string;
  alternatives: string;
  revisitTrigger: string;
}

const NON_ARCH_TYPES = new Set<AssetType>([
  'text',
  'text-box',
  'image',
  'svg',
  'color',
  'line',
  'arrow',
  'circle',
  'rectangle',
  'triangle',
]);

const CLIENT_TYPES = new Set<AssetType>(['user', 'web-app', 'mobile-app']);
const GATEWAY_TYPES = new Set<AssetType>(['api-gateway', 'load-balancer', 'firewall', 'cdn']);
const STORE_TYPES = new Set<AssetType>(['database', 'vector-db', 'storage', 'cache', 'kv-cache']);
const AI_TYPES = new Set<AssetType>([
  'llm',
  'slm',
  'vllm',
  'llmd',
  'kv-cache',
  'vector-db',
  'agent-orchestrator',
  'guardrail',
  'model-router',
  'embedding-model',
]);
const RESILIENCE_BUFFER_TYPES = new Set<AssetType>([
  'cache',
  'kv-cache',
  'cdn',
  'message-queue',
  'slm',
]);

export function getConnectionEndpoints(conn: Connection): { from: string; to: string } {
  const from = typeof conn.from === 'string' ? conn.from : conn.from?.name || '';
  const to = typeof conn.to === 'string' ? conn.to : conn.to?.name || '';
  return { from, to };
}

export function isArchNode(obj: CanvasObject): boolean {
  return !NON_ARCH_TYPES.has(obj.type);
}

/**
 * Extracts interactive flows from persisted `flowContracts` on canvas items,
 * or synthesizes clean walkthrough paths from graph topology if none are stored.
 */
export function extractCanvasFlows(
  objects: CanvasObject[],
  connections: Connection[],
): ArchitectureFlow[] {
  const archNodes = objects.filter(isArchNode);
  if (archNodes.length === 0) return [];

  const nodeByName = new Map(archNodes.map((n) => [n.name, n]));
  const flowMap = new Map<
    string,
    {
      name: string;
      nodes: Set<string>;
      invariant?: string;
      enforcement?: string;
      recovery?: string;
    }
  >();

  for (const obj of archNodes) {
    const details = extractNodeDetails(obj, connections);
    for (const contract of details.flowContracts) {
      const key = contract.name.trim().toLowerCase();
      if (!key) continue;
      let entry = flowMap.get(key);
      if (!entry) {
        entry = { name: contract.name.trim(), nodes: new Set<string>() };
        flowMap.set(key, entry);
      }
      entry.nodes.add(obj.name);
      if (!entry.invariant && contract.invariant) entry.invariant = contract.invariant;
      if (!entry.enforcement && contract.enforcement) entry.enforcement = contract.enforcement;
      if (!entry.recovery && contract.recovery) entry.recovery = contract.recovery;
    }
  }

  const orderEdgesByTopology = (
    participatingNodes: Set<string>,
    candidateIndices: number[],
  ): { orderedIndices: number[]; stepMap: Record<number, number> } => {
    const inDegree = new Map<string, number>();
    for (const name of participatingNodes) inDegree.set(name, 0);
    for (const idx of candidateIndices) {
      const { to } = getConnectionEndpoints(connections[idx]);
      if (participatingNodes.has(to)) {
        inDegree.set(to, (inDegree.get(to) ?? 0) + 1);
      }
    }
    const roots = Array.from(participatingNodes)
      .filter((n) => (inDegree.get(n) ?? 0) === 0)
      .sort((a, b) => (nodeByName.get(a)?.x ?? 0) - (nodeByName.get(b)?.x ?? 0));
    const startNodes =
      roots.length > 0
        ? roots
        : Array.from(participatingNodes).sort(
            (a, b) => (nodeByName.get(a)?.x ?? 0) - (nodeByName.get(b)?.x ?? 0),
          );

    const visitedEdges = new Set<number>();
    const orderedIndices: number[] = [];
    const queue = [...startNodes];
    const visitedNodes = new Set<string>(startNodes);

    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const idx of candidateIndices) {
        if (visitedEdges.has(idx)) continue;
        const { from, to } = getConnectionEndpoints(connections[idx]);
        if (from === current && participatingNodes.has(to)) {
          visitedEdges.add(idx);
          orderedIndices.push(idx);
          if (!visitedNodes.has(to)) {
            visitedNodes.add(to);
            queue.push(to);
          }
        }
      }
    }
    for (const idx of candidateIndices) {
      if (!visitedEdges.has(idx)) orderedIndices.push(idx);
    }

    const stepMap: Record<number, number> = {};
    orderedIndices.forEach((edgeIdx, i) => {
      stepMap[edgeIdx] = i + 1;
    });
    return { orderedIndices, stepMap };
  };

  const flows: ArchitectureFlow[] = [];
  let seq = 0;

  for (const [, entry] of flowMap.entries()) {
    const connIndices: number[] = [];
    connections.forEach((conn, idx) => {
      const { from, to } = getConnectionEndpoints(conn);
      if (entry.nodes.has(from) && entry.nodes.has(to)) {
        connIndices.push(idx);
      }
    });
    // If a flow contract lives on a single focal node, include its 1-hop neighbors so walkthrough is meaningful
    if (connIndices.length === 0 && entry.nodes.size > 0) {
      connections.forEach((conn, idx) => {
        const { from, to } = getConnectionEndpoints(conn);
        if (entry.nodes.has(from) || entry.nodes.has(to)) {
          connIndices.push(idx);
          if (nodeByName.has(from)) entry.nodes.add(from);
          if (nodeByName.has(to)) entry.nodes.add(to);
        }
      });
    }
    const { orderedIndices, stepMap } = orderEdgesByTopology(entry.nodes, connIndices);
    flows.push({
      id: `flow-${++seq}`,
      name: entry.name,
      nodeNames: Array.from(entry.nodes),
      connectionIndices: orderedIndices,
      stepMap,
      invariant: entry.invariant,
      enforcement: entry.enforcement,
      recovery: entry.recovery,
    });
  }

  // Fallback synthetic flows for manually built / legacy designs with no flowContracts
  if (flows.length === 0 && connections.length > 0) {
    const entryNodes = archNodes.filter(
      (n) => CLIENT_TYPES.has(n.type) || GATEWAY_TYPES.has(n.type),
    );
    const asyncNodes = archNodes.filter(
      (n) => n.type === 'message-queue' || /worker|relay|dlq|queue/i.test(n.name),
    );

    const buildReachableFlow = (
      id: string,
      name: string,
      seeds: CanvasObject[],
      maxDepth: number,
    ): ArchitectureFlow | null => {
      if (seeds.length === 0) return null;
      const visited = new Set<string>(seeds.map((s) => s.name));
      const edgeSet = new Set<number>();
      let frontier = seeds.map((s) => s.name);
      for (let d = 0; d < maxDepth && frontier.length > 0; d++) {
        const next: string[] = [];
        for (const u of frontier) {
          connections.forEach((conn, idx) => {
            const { from, to } = getConnectionEndpoints(conn);
            if (from === u && nodeByName.has(to)) {
              edgeSet.add(idx);
              if (!visited.has(to)) {
                visited.add(to);
                next.push(to);
              }
            }
          });
        }
        frontier = next;
      }
      if (edgeSet.size === 0) return null;
      const { orderedIndices, stepMap } = orderEdgesByTopology(visited, Array.from(edgeSet));
      return {
        id,
        name,
        nodeNames: Array.from(visited),
        connectionIndices: orderedIndices,
        stepMap,
        synthetic: true,
      };
    };

    const primary = buildReachableFlow('flow-sync', 'Primary Request Path', entryNodes, 4);
    if (primary) flows.push(primary);
    const asyncFlow = buildReachableFlow('flow-async', 'Async & Background Pipeline', asyncNodes, 3);
    if (asyncFlow) flows.push(asyncFlow);
  }

  return flows;
}

/**
 * Deterministic Well-Architected Linter running live on canvas edits.
 */
export function lintArchitecture(
  objects: CanvasObject[],
  connections: Connection[],
): ArchitectureHealthReport {
  const archNodes = objects.filter(isArchNode);
  const findings: ArchitectureLintFinding[] = [];
  if (archNodes.length === 0) {
    return { score: 100, findings: [], nodeSeverities: {} };
  }

  const nodeByName = new Map(archNodes.map((n) => [n.name, n]));
  const inboundCount = new Map<string, number>();
  const outboundCount = new Map<string, number>();
  for (const n of archNodes) {
    inboundCount.set(n.name, 0);
    outboundCount.set(n.name, 0);
  }

  for (const conn of connections) {
    const { from, to } = getConnectionEndpoints(conn);
    if (nodeByName.has(from)) outboundCount.set(from, (outboundCount.get(from) ?? 0) + 1);
    if (nodeByName.has(to)) inboundCount.set(to, (inboundCount.get(to) ?? 0) + 1);

    const fromObj = nodeByName.get(from);
    const toObj = nodeByName.get(to);
    if (!fromObj || !toObj) continue;

    // Rule 1: Client directly calling private store or LLM engine
    if (CLIENT_TYPES.has(fromObj.type) && (STORE_TYPES.has(toObj.type) || toObj.type === 'llm' || toObj.type === 'vllm')) {
      findings.push({
        id: `sec-client-direct-${from}-${to}`,
        severity: 'error',
        pillar: 'Security',
        title: 'Client bypasses ingress gateway',
        detail: `${fromObj.displayName || fromObj.name} connects directly to ${toObj.displayName || toObj.name} without an API Gateway, Firewall, or Guardrail.`,
        nodeNames: [fromObj.name, toObj.name],
        suggestion: 'Route client traffic through an API Gateway / WAF and application service tier.',
      });
    }

    // Rule 2: Gateway writing directly to database
    if (fromObj.type === 'api-gateway' && toObj.type === 'database') {
      findings.push({
        id: `perf-gw-db-${from}-${to}`,
        severity: 'warning',
        pillar: 'Security',
        title: 'API Gateway directly coupled to database',
        detail: `${fromObj.displayName || fromObj.name} accesses ${toObj.displayName || toObj.name} directly without an application service boundary.`,
        nodeNames: [fromObj.name, toObj.name],
        suggestion: 'Insert a dedicated microservice or domain handler between the gateway and database.',
      });
    }
  }

  // Rule 3: Single-replica stateful / critical SPOF
  for (const obj of archNodes) {
    const details = extractNodeDetails(obj, connections);
    const inDeg = inboundCount.get(obj.name) ?? 0;
    const outDeg = outboundCount.get(obj.name) ?? 0;

    if (
      (obj.type === 'database' || obj.type === 'vector-db' || obj.type === 'message-queue' || obj.type === 'vllm' || obj.type === 'llm') &&
      details.runtimeSpec.replicas <= 1
    ) {
      findings.push({
        id: `rel-spof-${obj.name}`,
        severity: 'warning',
        pillar: 'Reliability',
        title: `Single-replica SPOF (${details.displayName})`,
        detail: `${details.displayName} is configured with replicas=1; a single node restart or AZ outage interrupts traffic.`,
        nodeNames: [obj.name],
        suggestion: 'Increase replicas to >= 2 with multi-AZ spread or standby failover in the Node Inspector.',
      });
    }

    // Rule 4: Orphan node on multi-node canvas
    if (archNodes.length >= 2 && inDeg === 0 && outDeg === 0 && obj.type !== 'monitor') {
      findings.push({
        id: `rel-orphan-${obj.name}`,
        severity: 'warning',
        pillar: 'Reliability',
        title: `Disconnected component (${details.displayName})`,
        detail: `${details.displayName} has no inbound or outbound connections.`,
        nodeNames: [obj.name],
        suggestion: 'Connect it to its upstream caller / downstream dependency or remove it.',
      });
    }
  }

  // Rule 5: AI workloads without a Guardrail
  const aiWorkloads = archNodes.filter(
    (n) => n.type === 'llm' || n.type === 'vllm' || n.type === 'slm' || n.type === 'agent-orchestrator',
  );
  const hasGuardrail = archNodes.some(
    (n) => n.type === 'guardrail' || /guardrail|dlp|policy/i.test(n.name),
  );
  if (aiWorkloads.length > 0 && !hasGuardrail) {
    findings.push({
      id: 'sec-missing-ai-guardrail',
      severity: 'warning',
      pillar: 'Security',
      title: 'Missing AI Guardrail / PII & Prompt-Injection filter',
      detail: 'AI inference/agent nodes are present without an inline Guardrail boundary.',
      nodeNames: aiWorkloads.map((n) => n.name),
      suggestion: 'Add a Guardrail node between ingress/router and model inference for prompt-injection & DLP checks.',
    });
  }

  // Rule 6: Message Queue without Dead-Letter Queue
  const queues = archNodes.filter((n) => n.type === 'message-queue');
  const hasDlq = archNodes.some((n) => /dlq|dead.?letter/i.test(`${n.name} ${n.displayName || ''}`));
  if (queues.length > 0 && !hasDlq) {
    findings.push({
      id: 'rel-missing-dlq',
      severity: 'info',
      pillar: 'Reliability',
      title: 'No explicit Dead-Letter Queue (DLQ)',
      detail: 'Asynchronous messaging is present without a dedicated Dead-Letter Queue for poison messages.',
      nodeNames: queues.map((q) => q.name),
      suggestion: 'Add a DeadLetterQueue node off consumer workers for bounded retries and manual replay.',
    });
  }

  // Rule 7: Missing Observability on larger topologies
  const hasMonitor = archNodes.some(
    (n) => n.type === 'monitor' || /monitor|observab|telemetry|prometheus|grafana/i.test(`${n.name} ${n.displayName || ''}`),
  );
  if (archNodes.length >= 5 && !hasMonitor) {
    findings.push({
      id: 'rel-missing-monitor',
      severity: 'info',
      pillar: 'Reliability',
      title: 'Missing Observability / Monitoring tier',
      detail: `Architecture has ${archNodes.length} components but no dedicated telemetry/alerting Monitor node.`,
      nodeNames: [],
      suggestion: 'Add a Monitor node to track golden signals (latency, saturation, error rates, queue lag).',
    });
  }

  // Deduplicate by id
  const uniqueFindings = Array.from(new Map(findings.map((f) => [f.id, f])).values());

  const penalty = uniqueFindings.reduce(
    (sum, f) => sum + (f.severity === 'error' ? 14 : f.severity === 'warning' ? 6 : 2),
    0,
  );
  const score = Math.max(0, Math.min(100, 100 - penalty));

  const rank: Record<LintSeverity, number> = { error: 3, warning: 2, info: 1 };
  const nodeSeverities: Record<string, LintSeverity> = {};
  for (const f of uniqueFindings) {
    for (const nodeName of f.nodeNames) {
      const prev = nodeSeverities[nodeName];
      if (!prev || rank[f.severity] > rank[prev]) {
        nodeSeverities[nodeName] = f.severity;
      }
    }
  }

  return { score, findings: uniqueFindings, nodeSeverities };
}

function parseCpuCores(cpu: string): number {
  const trimmed = (cpu || '').trim().toLowerCase();
  if (trimmed.endsWith('m')) {
    const val = Number.parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(val) && val > 0 ? val / 1000 : 0.5;
  }
  const val = Number.parseFloat(trimmed);
  return Number.isFinite(val) && val > 0 ? val : 0.5;
}

function parseMemoryGi(mem: string): number {
  const trimmed = (mem || '').trim().toLowerCase();
  if (trimmed.endsWith('gi') || trimmed.endsWith('g')) {
    const val = Number.parseFloat(trimmed);
    return Number.isFinite(val) && val > 0 ? val : 1;
  }
  if (trimmed.endsWith('mi') || trimmed.endsWith('m')) {
    const val = Number.parseFloat(trimmed);
    return Number.isFinite(val) && val > 0 ? val / 1024 : 0.5;
  }
  const val = Number.parseFloat(trimmed);
  return Number.isFinite(val) && val > 0 ? val : 1;
}

/**
 * Rough-Order-of-Magnitude (ROM) monthly cloud infrastructure cost estimator
 * computed live from each node's `runtimeSpec`.
 * Rates (on-demand cloud blended averages):
 * - vCPU: ~$30 / vCPU / month
 * - RAM: ~$4 / GiB / month
 * - GPU (L40S / A100-class): ~$1,150 / GPU / month
 * - SSD block/NVMe storage: ~$0.12 / GiB / month
 */
export function estimateArchitectureCost(
  objects: CanvasObject[],
  connections: Connection[],
  pricingProfileId: PricingProfileId = 'cloud-on-demand',
  catalog: PricingCatalog = DEFAULT_PRICING_CATALOG,
): ArchitectureCostEstimate {
  const profile = resolvePricingProfile(pricingProfileId, catalog);
  const rates = catalog.unitRates || DEFAULT_PRICING_CATALOG.unitRates;
  const archNodes = objects.filter(isArchNode);
  const byNode: NodeCostEstimate[] = [];
  let totalReplicas = 0;
  let totalVcpu = 0;
  let totalMemoryGi = 0;
  let totalGpus = 0;
  let totalStorageGi = 0;
  let monthlyUsd = 0;

  for (const obj of archNodes) {
    if (CLIENT_TYPES.has(obj.type)) continue;
    const details = extractNodeDetails(obj, connections);
    const spec = details.runtimeSpec;
    const replicas = Math.max(1, spec.replicas || 1);
    const vcpu = parseCpuCores(spec.cpu) * replicas;
    const memoryGi = parseMemoryGi(spec.memory) * replicas;
    const gpu = Math.max(0, spec.gpu || 0) * replicas;
    const storageGi = Math.max(0, spec.storageGi || 0) * replicas;

    const hasOverride =
      typeof spec.monthlyCostOverrideUsd === 'number' &&
      Number.isFinite(spec.monthlyCostOverrideUsd) &&
      spec.monthlyCostOverrideUsd >= 0;
    const computedMonthly = Math.round(
      (vcpu * rates.vcpuMonthlyUsd +
        memoryGi * rates.memoryGiMonthlyUsd +
        gpu * rates.gpuMonthlyUsd) *
        profile.computeMultiplier +
        storageGi * profile.storageRatePerGi,
    );
    const nodeMonthly = hasOverride
      ? Math.round(spec.monthlyCostOverrideUsd!)
      : computedMonthly;

    totalReplicas += replicas;
    totalVcpu += vcpu;
    totalMemoryGi += memoryGi;
    totalGpus += gpu;
    totalStorageGi += storageGi;
    monthlyUsd += nodeMonthly;

    byNode.push({
      nodeName: obj.name,
      displayName: details.displayName,
      type: obj.type,
      replicas,
      vcpu: Number(vcpu.toFixed(2)),
      memoryGi: Number(memoryGi.toFixed(1)),
      gpu,
      storageGi,
      monthlyUsd: nodeMonthly,
      isCustomCost: hasOverride,
    });
  }

  byNode.sort((a, b) => b.monthlyUsd - a.monthlyUsd);

  return {
    pricingProfile: profile.id,
    monthlyUsd,
    totalReplicas,
    totalVcpu: Number(totalVcpu.toFixed(1)),
    totalMemoryGi: Number(totalMemoryGi.toFixed(1)),
    totalGpus,
    totalStorageGi,
    byNode,
  };
}

/**
 * Chaos / Blast-Radius Outage Simulator:
 * Marks the failed node as `killed`, computes upstream callers and downstream
 * dependents affected, distinguishing hard failures (`impacted`) from buffered /
 * fallback-protected paths (`degraded`).
 */
export function simulateNodeOutage(
  killedNodeName: string,
  objects: CanvasObject[],
  connections: Connection[],
): OutageSimulationResult | null {
  const archNodes = objects.filter(isArchNode);
  const nodeByName = new Map(archNodes.map((n) => [n.name, n]));
  const killedObj = nodeByName.get(killedNodeName);
  if (!killedObj) return null;

  const statuses: Record<string, OutageNodeStatus> = {};
  for (const n of archNodes) statuses[n.name] = 'healthy';
  statuses[killedNodeName] = 'killed';

  const brokenConnectionIndices: number[] = [];
  const mitigatedConnectionIndices: number[] = [];

  // Map adjacency
  const incoming = new Map<string, Array<{ from: string; index: number; label: string }>>();
  const outgoing = new Map<string, Array<{ to: string; index: number; label: string }>>();
  for (const n of archNodes) {
    incoming.set(n.name, []);
    outgoing.set(n.name, []);
  }
  connections.forEach((conn, index) => {
    const { from, to } = getConnectionEndpoints(conn);
    if (!nodeByName.has(from) || !nodeByName.has(to)) return;
    const label = conn.name || '';
    outgoing.get(from)!.push({ to, index, label });
    incoming.get(to)!.push({ from, index, label });
  });

  const isBufferedOrAsync = (node: CanvasObject, edgeLabel: string) =>
    RESILIENCE_BUFFER_TYPES.has(node.type) ||
    /async|event|queue|dlq|fallback|cache|outbox|audit|meter|telemetry|metric/i.test(
      `${edgeLabel} ${node.name}`,
    );

  // Propagate upstream (callers depending on killedNode)
  const queue: Array<{ name: string; severity: 'impacted' | 'degraded' }> = [
    { name: killedNodeName, severity: 'impacted' },
  ];
  const visitedUpstream = new Set<string>([killedNodeName]);

  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const edge of incoming.get(curr.name) || []) {
      const caller = nodeByName.get(edge.from);
      if (!caller) continue;
      const mitigated =
        curr.severity === 'degraded' ||
        isBufferedOrAsync(nodeByName.get(curr.name)!, edge.label) ||
        (outgoing.get(edge.from)?.length ?? 0) > 1 &&
          outgoing
            .get(edge.from)!
            .some(
              (alt) =>
                alt.to !== curr.name &&
                RESILIENCE_BUFFER_TYPES.has(nodeByName.get(alt.to)!.type),
            );

      if (mitigated) {
        mitigatedConnectionIndices.push(edge.index);
        if (statuses[edge.from] === 'healthy') statuses[edge.from] = 'degraded';
      } else {
        brokenConnectionIndices.push(edge.index);
        statuses[edge.from] = 'impacted';
      }

      if (!visitedUpstream.has(edge.from)) {
        visitedUpstream.add(edge.from);
        queue.push({ name: edge.from, severity: mitigated ? 'degraded' : 'impacted' });
      }
    }
  }

  // Also flag immediate outbound edges from the killed node as broken
  for (const edge of outgoing.get(killedNodeName) || []) {
    brokenConnectionIndices.push(edge.index);
    const target = nodeByName.get(edge.to);
    if (target && statuses[edge.to] === 'healthy') {
      // Only mark downstream degraded if the killed node was its sole upstream feeder
      const otherFeeders = (incoming.get(edge.to) || []).filter(
        (e) => e.from !== killedNodeName,
      );
      if (otherFeeders.length === 0) {
        statuses[edge.to] = 'degraded';
      }
    }
  }

  const recoveryNotes: Array<{ nodeName: string; flowName: string; recovery: string }> = [];
  for (const n of archNodes) {
    if (statuses[n.name] === 'healthy') continue;
    const details = extractNodeDetails(n, connections);
    for (const fc of details.flowContracts) {
      if (fc.recovery) {
        recoveryNotes.push({
          nodeName: details.displayName,
          flowName: fc.name,
          recovery: fc.recovery,
        });
      }
    }
  }

  const impactedCount = Object.values(statuses).filter((s) => s === 'impacted').length;
  const degradedCount = Object.values(statuses).filter((s) => s === 'degraded').length;

  return {
    killedNodeName,
    killedDisplayName: killedObj.displayName || killedObj.name,
    statuses,
    brokenConnectionIndices: Array.from(new Set(brokenConnectionIndices)),
    mitigatedConnectionIndices: Array.from(new Set(mitigatedConnectionIndices)),
    impactedCount,
    degradedCount,
    recoveryNotes: recoveryNotes.slice(0, 6),
  };
}

/**
 * Extracts Architecture Decision Records (ADRs) by merging user-saved custom ADRs
 * from `designContext.adrs` with auto-derived ADRs for non-overridden, non-dismissed nodes.
 */
export function extractArchitectureADRs(
  objects: CanvasObject[],
  connections: Connection[],
  designContext?: Record<string, unknown>,
): ArchitectureADR[] {
  const archNodes = objects.filter((o) => isArchNode(o) && !CLIENT_TYPES.has(o.type));
  const nodeByName = new Map(archNodes.map((n) => [n.name, n]));

  const rawCustom = Array.isArray(designContext?.adrs)
    ? (designContext.adrs as Array<Record<string, unknown>>)
    : [];
  const dismissedNodes = new Set(
    Array.isArray(designContext?.dismissedAdrNodes)
      ? designContext.dismissedAdrNodes.filter((n): n is string => typeof n === 'string')
      : [],
  );

  const customAdrs: ArchitectureADR[] = [];
  const overriddenNodes = new Set<string>();

  for (const item of rawCustom) {
    if (!item || typeof item !== 'object') continue;
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) continue;
    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim()
        : `ADR-${String(customAdrs.length + 1).padStart(2, '0')}`;
    const nodeName = typeof item.nodeName === 'string' && item.nodeName.trim() ? item.nodeName.trim() : undefined;
    if (nodeName) overriddenNodes.add(nodeName);
    const linked = nodeName ? nodeByName.get(nodeName) : undefined;
    const status: AdrStatus =
      item.status === 'Proposed' || item.status === 'Deprecated' ? item.status : 'Accepted';
    const decision = typeof item.decision === 'string' ? item.decision.trim() : '';
    const rationale = typeof item.rationale === 'string' ? item.rationale.trim() : '';
    const alternatives = typeof item.alternatives === 'string' ? item.alternatives.trim() : '';
    const revisitTrigger = typeof item.revisitTrigger === 'string' ? item.revisitTrigger.trim() : '';

    customAdrs.push({
      id,
      title,
      nodeName,
      nodeDisplayName: linked?.displayName || nodeName,
      nodeType: linked?.type,
      status,
      decision,
      rationale,
      alternatives,
      revisitTrigger,
      isCustom: true,
      swapPrompt: `Review ADR "${title}" in this loaded design (Decision: ${decision || title}; Alternatives: ${alternatives || 'none listed'}). Critique latency, cost, and operational trade-offs and recommend whether to keep or swap it.`,
    });
  }

  // Prioritize AI, data, queue, gateway, and orchestrator nodes first for auto-derived ADRs
  const priority = (t: AssetType) =>
    AI_TYPES.has(t) ? 1 : STORE_TYPES.has(t) ? 2 : t === 'message-queue' ? 3 : GATEWAY_TYPES.has(t) ? 4 : 5;

  const sorted = [...archNodes].sort((a, b) => priority(a.type) - priority(b.type));
  const derivedAdrs: ArchitectureADR[] = [];

  for (const obj of sorted) {
    if (overriddenNodes.has(obj.name) || dismissedNodes.has(obj.name)) continue;
    if (customAdrs.length + derivedAdrs.length >= 8) break;
    const d = extractNodeDetails(obj, connections);
    const id = `ADR-${String(customAdrs.length + derivedAdrs.length + 1).padStart(2, '0')}`;
    derivedAdrs.push({
      id,
      title: `Adopt ${d.displayName} (${d.type})`,
      nodeName: obj.name,
      nodeDisplayName: d.displayName,
      nodeType: obj.type,
      status: 'Accepted',
      decision: d.purpose,
      rationale:
        d.mechanisms.length > 0
          ? `Key mechanisms: ${d.mechanisms.slice(0, 4).join('; ')}.`
          : d.pros.slice(0, 2).join(' '),
      alternatives: d.alternatives,
      revisitTrigger: d.scalingPlan || d.limitations,
      isCustom: false,
      swapPrompt: `Evaluate swapping "${d.displayName}" (${d.type}) in this loaded design with an alternative (${d.alternatives}). Explain the exact trade-offs in latency, cost, and operational complexity, and describe what connections or invariants would change.`,
    });
  }

  return [...customAdrs, ...derivedAdrs];
}

export function upsertCustomADR(
  designContext: Record<string, unknown> | undefined,
  input: CustomADRInput,
): Record<string, unknown> {
  const ctx = designContext && typeof designContext === 'object' ? { ...designContext } : {};
  const existing = Array.isArray(ctx.adrs)
    ? ([...ctx.adrs] as Array<Record<string, unknown>>)
    : [];
  const dismissed = new Set(
    Array.isArray(ctx.dismissedAdrNodes)
      ? ctx.dismissedAdrNodes.filter((n): n is string => typeof n === 'string')
      : [],
  );
  if (input.nodeName) dismissed.delete(input.nodeName);

  const id = input.id?.trim() || `ADR-C${Date.now().toString(36).toUpperCase().slice(-4)}`;
  const record = {
    id,
    title: input.title.trim(),
    ...(input.nodeName?.trim() ? { nodeName: input.nodeName.trim() } : {}),
    status: input.status,
    decision: input.decision.trim(),
    rationale: input.rationale.trim(),
    alternatives: input.alternatives.trim(),
    revisitTrigger: input.revisitTrigger.trim(),
  };

  const idx = existing.findIndex(
    (item) =>
      (typeof item?.id === 'string' && item.id === id) ||
      (input.nodeName && typeof item?.nodeName === 'string' && item.nodeName === input.nodeName),
  );
  if (idx >= 0) existing[idx] = record;
  else existing.unshift(record);

  return {
    ...ctx,
    adrs: existing,
    dismissedAdrNodes: Array.from(dismissed),
  };
}

export function deleteADR(
  designContext: Record<string, unknown> | undefined,
  adr: Pick<ArchitectureADR, 'id' | 'nodeName' | 'isCustom'>,
): Record<string, unknown> {
  const ctx = designContext && typeof designContext === 'object' ? { ...designContext } : {};
  const existing = Array.isArray(ctx.adrs)
    ? (ctx.adrs as Array<Record<string, unknown>>).filter(
        (item) => typeof item?.id !== 'string' || item.id !== adr.id,
      )
    : [];
  const dismissed = new Set(
    Array.isArray(ctx.dismissedAdrNodes)
      ? ctx.dismissedAdrNodes.filter((n): n is string => typeof n === 'string')
      : [],
  );
  if (adr.nodeName) {
    dismissed.add(adr.nodeName);
  }
  return {
    ...ctx,
    adrs: existing,
    dismissedAdrNodes: Array.from(dismissed),
  };
}

function mermaidId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '_');
  return /^[a-zA-Z]/.test(cleaned) ? cleaned : `n_${cleaned || 'node'}`;
}

function escapeMermaidLabel(raw: string): string {
  return raw.replace(/"/g, "'").replace(/\n/g, ' ').trim();
}

/**
 * Exports the current canvas into clean Mermaid flowchart LR syntax with subgraphs.
 */
export function exportToMermaid(
  objects: CanvasObject[],
  connections: Connection[],
  designGroups: DesignGroup[] = [],
): string {
  const archNodes = objects.filter(isArchNode);
  const lines: string[] = ['flowchart LR'];
  const groupedNames = new Set<string>();

  for (const group of designGroups) {
    const memberNames = (group.designs || [])
      .map((m: any) => (typeof m === 'string' ? m : m?.name))
      .filter((name: any): name is string => typeof name === 'string');
    const members = archNodes.filter((n) => memberNames.includes(n.name));
    if (members.length === 0) continue;

    lines.push(`  subgraph ${mermaidId(group.name)}["${escapeMermaidLabel(group.displayName || group.name)}"]`);
    for (const node of members) {
      groupedNames.add(node.name);
      const label = escapeMermaidLabel(`${node.displayName || node.name} (${node.type})`);
      lines.push(`    ${mermaidId(node.name)}["${label}"]`);
    }
    lines.push('  end');
  }

  for (const node of archNodes) {
    if (groupedNames.has(node.name)) continue;
    const label = escapeMermaidLabel(`${node.displayName || node.name} (${node.type})`);
    lines.push(`  ${mermaidId(node.name)}["${label}"]`);
  }

  for (const conn of connections) {
    const { from, to } = getConnectionEndpoints(conn);
    if (!from || !to) continue;
    const label = conn.name ? `|"${escapeMermaidLabel(conn.name)}"|` : '';
    lines.push(`  ${mermaidId(from)} -->${label} ${mermaidId(to)}`);
  }

  return lines.join('\n');
}

/**
 * Exports a presentation-ready Markdown RFC Pack (Executive Summary, Mermaid,
 * Component Inventory, ADRs, Well-Architected Linter Findings, and Cost Estimate).
 */
export function exportToMarkdownRFC(
  designName: string,
  objects: CanvasObject[],
  connections: Connection[],
  designGroups: DesignGroup[] = [],
  designContext?: Record<string, unknown>,
  catalog: PricingCatalog = DEFAULT_PRICING_CATALOG,
): string {
  const archNodes = objects.filter(isArchNode);
  const health = lintArchitecture(objects, connections);
  const pricingProfile = resolvePricingProfile(designContext?.pricingProfile, catalog).id;
  const cost = estimateArchitectureCost(objects, connections, pricingProfile, catalog);
  const adrs = extractArchitectureADRs(objects, connections, designContext);
  const flows = extractCanvasFlows(objects, connections);
  const mermaid = exportToMermaid(objects, connections, designGroups);

  const sections: string[] = [
    `# Architecture RFC: ${designName || 'Untitled System Design'}`,
    '',
    `- **Components:** ${archNodes.length} | **Connections:** ${connections.length} | **Groups:** ${designGroups.length}`,
    `- **Well-Architected Health Score:** ${health.score} / 100 (${health.findings.length} findings)`,
    `- **Estimated Cloud Footprint:** ~$${cost.monthlyUsd.toLocaleString()}/mo (${cost.totalVcpu} vCPU, ${cost.totalMemoryGi} GiB RAM, ${cost.totalGpus} GPU, ${cost.totalStorageGi} GiB SSD)`,
    '',
    '## 1. Architecture Diagram (Mermaid)',
    '',
    '```mermaid',
    mermaid,
    '```',
    '',
    '## 2. Component Inventory',
    '',
    '| Component | Type | Replicas | Resources | Purpose |',
    '|---|---|---|---|---|',
    ...archNodes.map((n) => {
      const d = extractNodeDetails(n, connections);
      const res = `${d.runtimeSpec.cpu} / ${d.runtimeSpec.memory}${d.runtimeSpec.gpu ? ` / ${d.runtimeSpec.gpu} GPU` : ''}`;
      return `| ${d.displayName} | \`${d.type}\` | ${d.runtimeSpec.replicas} | ${res} | ${d.purpose.replace(/\|/g, '\\|')} |`;
    }),
  ];

  if (flows.length > 0) {
    sections.push('', '## 3. Critical Flows & Invariants', '');
    for (const f of flows) {
      sections.push(`### ${f.name}`);
      if (f.invariant) sections.push(`- **Invariant:** ${f.invariant}`);
      if (f.enforcement) sections.push(`- **Enforcement:** ${f.enforcement}`);
      if (f.recovery) sections.push(`- **Recovery:** ${f.recovery}`);
      sections.push(`- **Nodes:** ${f.nodeNames.join(', ')}`, '');
    }
  }

  if (adrs.length > 0) {
    sections.push('', '## 4. Architecture Decision Records (ADRs)', '');
    for (const adr of adrs) {
      sections.push(
        `### ${adr.id}: ${adr.title} (${adr.status})`,
        `- **Decision:** ${adr.decision}`,
        `- **Rationale:** ${adr.rationale}`,
        `- **Alternatives Considered:** ${adr.alternatives}`,
        `- **When to Revisit:** ${adr.revisitTrigger}`,
        '',
      );
    }
  }

  if (health.findings.length > 0) {
    sections.push('', '## 5. Well-Architected Review Findings', '');
    for (const f of health.findings) {
      sections.push(`- **[${f.severity.toUpperCase()} · ${f.pillar}] ${f.title}:** ${f.detail} *Suggestion:* ${f.suggestion}`);
    }
  }

  return sections.join('\n');
}

export interface ManualFlowDraft {
  name: string;
  nodeNames: string[];
  invariant?: string;
  enforcement?: string;
  recovery?: string;
}

/**
 * Pure helper that upserts a user-defined (or edited) flow into `context.flowContracts`
 * across all participating nodes, preserving all other node context fields.
 */
export function upsertCanvasFlow(
  objects: CanvasObject[],
  draft: ManualFlowDraft,
  previousFlowName?: string | null,
): CanvasObject[] {
  const trimmedName = draft.name.trim();
  if (!trimmedName) return objects;

  const targetKey = (previousFlowName || trimmedName).trim().toLowerCase();
  const nextKey = trimmedName.toLowerCase();
  const memberSet = new Set(draft.nodeNames);
  const contractEntry = {
    name: trimmedName,
    invariant: (draft.invariant || '').trim(),
    enforcement: (draft.enforcement || '').trim(),
    recovery: (draft.recovery || '').trim(),
  };

  return objects.map((obj) => {
    const existingCtx =
      obj.context && typeof obj.context === 'object' ? { ...obj.context } : {};
    const rawContracts = Array.isArray((existingCtx as any).flowContracts)
      ? ((existingCtx as any).flowContracts as Array<Record<string, unknown>>)
      : [];

    const filtered = rawContracts.filter((fc) => {
      const fcName = typeof fc?.name === 'string' ? fc.name.trim().toLowerCase() : '';
      return fcName !== targetKey && fcName !== nextKey;
    });

    const isMember = memberSet.has(obj.name);
    if (!isMember && filtered.length === rawContracts.length) {
      return obj;
    }

    const nextContracts = isMember ? [...filtered, contractEntry] : filtered;
    return {
      ...obj,
      context: {
        ...existingCtx,
        flowContracts: nextContracts,
      },
    };
  });
}

/**
 * Pure helper that removes a flow from all nodes' `context.flowContracts`.
 */
export function deleteCanvasFlow(
  objects: CanvasObject[],
  flowName: string,
): CanvasObject[] {
  const targetKey = flowName.trim().toLowerCase();
  if (!targetKey) return objects;
  return objects.map((obj) => {
    if (!obj.context || typeof obj.context !== 'object') return obj;
    const rawContracts = Array.isArray((obj.context as any).flowContracts)
      ? ((obj.context as any).flowContracts as Array<Record<string, unknown>>)
      : null;
    if (!rawContracts) return obj;
    const filtered = rawContracts.filter((fc) => {
      const fcName = typeof fc?.name === 'string' ? fc.name.trim().toLowerCase() : '';
      return fcName !== targetKey;
    });
    if (filtered.length === rawContracts.length) return obj;
    return {
      ...obj,
      context: {
        ...obj.context,
        flowContracts: filtered,
      },
    };
  });
}

/**
 * Exports a combined multi-component Terraform HCL or Kubernetes YAML bundle
 * for every architectural component on canvas.
 */
export function exportToInfrastructureBundle(
  objects: CanvasObject[],
  connections: Connection[],
  format: 'terraform' | 'kubernetes',
  provider: IacProvider = 'kubernetes',
): string {
  const deployable = objects.filter((o) => isArchNode(o) && !CLIENT_TYPES.has(o.type));
  if (deployable.length === 0) {
    return '# No deployable backend components on canvas.';
  }
  return deployable
    .map((node) => {
      const details = extractNodeDetails(node, connections);
      return format === 'terraform'
        ? generateTerraformSpec(details, provider)
        : generateKubernetesManifest(details);
    })
    .join(format === 'kubernetes' ? '\n---\n' : '\n\n');
}
