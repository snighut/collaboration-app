import type { AssetType, CanvasObject, Connection } from '../types';

export type IacProvider = 'kubernetes' | 'aws' | 'azure' | 'gcp';

export interface NodeRuntimeSpec {
  replicas: number;
  cpu: string;
  memory: string;
  gpu: number;
  port: number;
  storageGi: number;
  image: string;
}

export interface NodeFlowContract {
  name: string;
  invariant: string;
  enforcement: string;
  recovery: string;
}

export interface NodeNeighbor {
  name: string;
  label: string;
}

export interface NodeInspectorDetails {
  name: string;
  displayName: string;
  type: AssetType;
  role: string;
  purpose: string;
  mechanisms: string[];
  pros: string[];
  cons: string[];
  limitations: string;
  alternatives: string;
  scalingPlan: string;
  flowContracts: NodeFlowContract[];
  localOperations: string[];
  inbound: NodeNeighbor[];
  outbound: NodeNeighbor[];
  runtimeSpec: NodeRuntimeSpec;
}

const DEFAULT_SPECS: Partial<Record<AssetType, NodeRuntimeSpec>> = {
  'api-gateway': { replicas: 3, cpu: '500m', memory: '512Mi', gpu: 0, port: 8080, storageGi: 0, image: 'envoyproxy/envoy:v1.31-latest' },
  'load-balancer': { replicas: 2, cpu: '500m', memory: '512Mi', gpu: 0, port: 443, storageGi: 0, image: 'nginx:1.27-alpine' },
  'firewall': { replicas: 2, cpu: '500m', memory: '512Mi', gpu: 0, port: 443, storageGi: 0, image: 'owasp/modsecurity-crs:nginx-alpine' },
  'cdn': { replicas: 2, cpu: '250m', memory: '512Mi', gpu: 0, port: 443, storageGi: 0, image: 'varnish:7.5-alpine' },
  'microservice': { replicas: 2, cpu: '500m', memory: '512Mi', gpu: 0, port: 3000, storageGi: 0, image: 'ghcr.io/nighutlabs/service-template:latest' },
  'lambda': { replicas: 2, cpu: '250m', memory: '256Mi', gpu: 0, port: 8080, storageGi: 0, image: 'ghcr.io/nighutlabs/worker-template:latest' },
  'container': { replicas: 2, cpu: '500m', memory: '1Gi', gpu: 0, port: 8080, storageGi: 0, image: 'ghcr.io/nighutlabs/sandbox-runner:latest' },
  'database': { replicas: 2, cpu: '1000m', memory: '2Gi', gpu: 0, port: 5432, storageGi: 100, image: 'postgres:16-alpine' },
  'cache': { replicas: 2, cpu: '500m', memory: '1Gi', gpu: 0, port: 6379, storageGi: 10, image: 'redis:7.4-alpine' },
  'storage': { replicas: 2, cpu: '500m', memory: '1Gi', gpu: 0, port: 9000, storageGi: 500, image: 'minio/minio:latest' },
  'message-queue': { replicas: 3, cpu: '1000m', memory: '2Gi', gpu: 0, port: 9092, storageGi: 100, image: 'redpandadata/redpanda:v24.2.4' },
  'monitor': { replicas: 1, cpu: '500m', memory: '1Gi', gpu: 0, port: 9090, storageGi: 50, image: 'prom/prometheus:v2.54.1' },
  'llm': { replicas: 2, cpu: '4000m', memory: '32Gi', gpu: 2, port: 8000, storageGi: 100, image: 'vllm/vllm-openai:latest' },
  'slm': { replicas: 2, cpu: '2000m', memory: '8Gi', gpu: 1, port: 8000, storageGi: 30, image: 'vllm/vllm-openai:latest' },
  'vllm': { replicas: 2, cpu: '4000m', memory: '24Gi', gpu: 1, port: 8000, storageGi: 80, image: 'vllm/vllm-openai:latest' },
  'llmd': { replicas: 2, cpu: '1000m', memory: '2Gi', gpu: 0, port: 8080, storageGi: 0, image: 'ghcr.io/llm-d/llm-d-inference-scheduler:latest' },
  'kv-cache': { replicas: 2, cpu: '2000m', memory: '16Gi', gpu: 0, port: 6379, storageGi: 100, image: 'redis:7.4-alpine' },
  'vector-db': { replicas: 2, cpu: '1000m', memory: '4Gi', gpu: 0, port: 6333, storageGi: 100, image: 'qdrant/qdrant:v1.12.1' },
  'agent-orchestrator': { replicas: 2, cpu: '500m', memory: '1Gi', gpu: 0, port: 8080, storageGi: 0, image: 'ghcr.io/nighutlabs/agent-orchestrator:latest' },
  'guardrail': { replicas: 2, cpu: '1000m', memory: '2Gi', gpu: 0, port: 8081, storageGi: 0, image: 'ghcr.io/nighutlabs/ai-guardrail:latest' },
  'model-router': { replicas: 3, cpu: '500m', memory: '1Gi', gpu: 0, port: 4000, storageGi: 0, image: 'ghcr.io/berriai/litellm:main-latest' },
  'embedding-model': { replicas: 2, cpu: '2000m', memory: '4Gi', gpu: 1, port: 8001, storageGi: 20, image: 'ghcr.io/huggingface/text-embeddings-inference:latest' },
  'proxmox-host': { replicas: 1, cpu: '16000m', memory: '64Gi', gpu: 1, port: 8006, storageGi: 2000, image: 'proxmox/pve-hypervisor:8.3' },
  'k8s-namespace': { replicas: 1, cpu: '100m', memory: '128Mi', gpu: 0, port: 0, storageGi: 0, image: 'registry.k8s.io/pause:3.10' },
  'security-group': { replicas: 2, cpu: '250m', memory: '256Mi', gpu: 0, port: 443, storageGi: 0, image: 'quay.io/cilium/cilium:v1.16.4' },
  'identity-provider': { replicas: 2, cpu: '500m', memory: '1Gi', gpu: 0, port: 8443, storageGi: 10, image: 'quay.io/keycloak/keycloak:26.0' },
  'rbac-policy': { replicas: 1, cpu: '100m', memory: '128Mi', gpu: 0, port: 6443, storageGi: 0, image: 'openpolicyagent/gatekeeper:v3.17.1' },
  'secrets-vault': { replicas: 2, cpu: '500m', memory: '512Mi', gpu: 0, port: 8200, storageGi: 20, image: 'ghcr.io/external-secrets/external-secrets:v0.10.5' },
  'cert-manager': { replicas: 1, cpu: '200m', memory: '256Mi', gpu: 0, port: 9402, storageGi: 0, image: 'quay.io/jetstack/cert-manager-controller:v1.16.1' },
  'ingress-controller': { replicas: 2, cpu: '500m', memory: '512Mi', gpu: 0, port: 443, storageGi: 0, image: 'traefik:v3.2' },
  'storage-class': { replicas: 3, cpu: '500m', memory: '1Gi', gpu: 0, port: 9500, storageGi: 500, image: 'longhornio/longhorn-manager:v1.7.2' },
  'service-mesh': { replicas: 2, cpu: '300m', memory: '512Mi', gpu: 0, port: 4240, storageGi: 0, image: 'quay.io/cilium/hubble-relay:v1.16.4' },
};

const TYPE_PROS_CONS: Partial<Record<AssetType, { pros: string[]; cons: string[] }>> = {
  'api-gateway': {
    pros: ['Centralizes auth, TLS termination, and per-tenant rate limiting', 'Decouples clients from internal service topology'],
    cons: ['Adds a synchronous network hop on every request', 'Misconfigured rate limits or outages affect all downstream APIs'],
  },
  'guardrail': {
    pros: ['Blocks prompt injection, PII/DLP leaks, and policy violations inline', 'Provides deterministic compliance enforcement independent of model weights'],
    cons: ['Adds 20–150ms tail latency to synchronous inference paths', 'Overly strict classifiers can cause false-positive refusals'],
  },
  'model-router': {
    pros: ['Prevents single-provider lock-in with multi-model fallback and quota isolation', 'Routes simple tasks to low-cost SLMs and complex tasks to frontier LLMs'],
    cons: ['Requires maintaining consistent prompt/tool adapters across providers', 'Soft token buckets can allow brief burst overshoot during concurrent spikes'],
  },
  'llmd': {
    pros: ['Maximizes KV-cache prefix hit rates via prompt-prefix-aware scheduling', 'Balances prefill/decode queues across distributed vLLM pools'],
    cons: ['Sticky prefix affinity can create hot replicas on shared system prompts', 'Adds scheduler control-plane state to monitor and tune'],
  },
  'vllm': {
    pros: ['High GPU throughput via PagedAttention and continuous batching', 'Eliminates KV memory fragmentation under variable prompt lengths'],
    cons: ['Requires GPU nodes with careful VRAM headroom tuning', 'Cold starts and weight loading take tens of seconds on scale-out'],
  },
  'kv-cache': {
    pros: ['Dramatically reduces Time-to-First-Token (TTFT) on repeated long prefixes', 'Offloads hot prompt state from scarce GPU HBM to DRAM/NVMe tiers'],
    cons: ['Derived state must be recomputed on eviction or node failure', 'Cross-tenant prefix sharing must be strictly isolated by tenantId'],
  },
  'vector-db': {
    pros: ['Fast hybrid dense + lexical search with pre-retrieval tenant/ACL filtering', 'Scales semantic grounding independently from relational transactions'],
    cons: ['ACL propagation lag can temporarily expose stale permissions unless re-verified', 'High-dimensional HNSW indexes are memory-intensive'],
  },
  'agent-orchestrator': {
    pros: ['Checkpoints durable multi-step plans with bounded step/token budgets', 'Isolates untrusted tool/code execution behind least-privilege boundaries'],
    cons: ['Multi-step loops compound latency and token cost', 'Requires explicit idempotency keys for external mutating tool calls'],
  },
  'embedding-model': {
    pros: ['Produces consistent dense vectors for both async ingestion and live queries', 'Scales independently from heavy chat/reasoning LLMs'],
    cons: ['Model upgrades require full re-indexing of existing vector collections', 'Batch ingestion spikes can starve live query encoding without separation'],
  },
  'llm': {
    pros: ['Best-in-class reasoning, synthesis, and long-context comprehension', 'Supports streaming token delivery for interactive UX'],
    cons: ['High per-token cost and higher TTFT than compact SLMs', 'Rate limits and regional capacity require multi-region failover'],
  },
  'slm': {
    pros: ['Ultra-low latency and cost for routing, classification, and fast drafting', 'Serves as a graceful degradation target during frontier GPU saturation'],
    cons: ['Limited depth on complex multi-hop reasoning tasks', 'May require fine-tuning or strict prompt constraints for reliability'],
  },
  'database': {
    pros: ['Strong ACID durability and authoritative source of truth', 'Supports transactional outbox commits alongside business records'],
    cons: ['Vertical write ceiling requires partitioning/sharding at high throughput', 'Schema migrations and failover require careful operational discipline'],
  },
  'proxmox-host': {
    pros: ['Full KVM/QEMU hardware virtualization with VLAN bridges and GPU passthrough', 'Zero cloud lock-in for playground and production Talos/k3s clusters'],
    cons: ['Single physical host requires external backups and UPS protection', 'Hardware capacity caps total VM vCPU, RAM, and VRAM allocation'],
  },
  'security-group': {
    pros: ['Enforces default-deny L3/L4/L7 ingress and egress derived directly from canvas arrows', 'Blocks lateral movement across namespaces if a workload is compromised'],
    cons: ['Missing arrows immediately block traffic until explicitly allowlisted', 'Requires CNI with NetworkPolicy enforcement (Cilium or Calico)'],
  },
  'identity-provider': {
    pros: ['Centralizes OIDC/JWT authentication, MFA, and tenant claims at ingress', 'Eliminates custom password handling inside downstream microservices'],
    cons: ['IdP outage impacts new sign-ins unless JWKS keys are cached', 'Requires strict issuer/audience validation on every protected API'],
  },
  'rbac-policy': {
    pros: ['Enforces least-privilege ServiceAccounts, Roles, and Admission policies per pod', 'Prevents compromised workloads from querying cluster secrets or escalating'],
    cons: ['Overly coarse ClusterRoles silently undermine isolation if not audited', 'Requires maintaining per-service RoleBindings as topology evolves'],
  },
  'secrets-vault': {
    pros: ['Eliminates plaintext credentials from GitOps manifests via ExternalSecrets / SOPS', 'Supports audited secret rotation and per-namespace access scoping'],
    cons: ['Vault/KMS unseal and key backup procedures must be rehearsed', 'Sync lag can briefly delay secret rotation across pods'],
  },
  'cert-manager': {
    pros: ['Automates ACME / internal CA certificate issuance and renewal before expiry', 'Eliminates manual TLS certificate outages across Ingress and internal mTLS'],
    cons: ['DNS-01/HTTP-01 solver misconfigurations can stall renewals', 'Private CA root trust must be distributed consistently to cluster workloads'],
  },
  'ingress-controller': {
    pros: ['Terminates TLS and routes external HTTP/gRPC traffic to cluster Services cleanly', 'Integrates cleanly with MetalLB VIPs or zero-inbound Cloudflare Tunnels'],
    cons: ['Single ingress controller misconfiguration can impact all external routes', 'Requires rate-limiting and WAF policies to absorb edge floods'],
  },
  'storage-class': {
    pros: ['Provides dynamic replicated PersistentVolumes for StatefulSets across workers', 'Enables scheduled snapshots and off-cluster S3/R2 disaster recovery'],
    cons: ['Replicated block storage adds network write amplification and latency', 'Requires dedicated fast NVMe disks to prevent noisy-neighbor IO stalls'],
  },
  'service-mesh': {
    pros: ['Encrypts all east-west pod traffic with automatic mTLS identity verification', 'Provides L7 golden signals (RPS, P99 latency, error rate) without app changes'],
    cons: ['Adds small CPU/memory overhead per node or sidecar', 'Debugging mTLS handshake failures requires mesh observability tooling'],
  },
  'cache': {
    pros: ['Sub-millisecond read latency that shields authoritative databases', 'Absorbs hot-key read spikes with bounded TTL eviction'],
    cons: ['Derived state only — cache misses can trigger stampedes without coalescing', 'Requires explicit invalidation or bounded staleness tolerances'],
  },
  'message-queue': {
    pros: ['Decouples producers from slow consumers and smooths traffic bursts', 'Enables durable retries, replay, and dead-letter triage'],
    cons: ['Introduces eventual consistency and duplicate-delivery edge cases', 'Requires idempotent consumers and consumer-lag alerting'],
  },
};

export function sanitizeK8sName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return cleaned || 'component';
}

export function sanitizeTfIdentifier(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned && /^[a-z]/.test(cleaned) ? cleaned : `res_${cleaned || 'node'}`;
}

export function defaultRuntimeSpec(type: AssetType): NodeRuntimeSpec {
  return (
    DEFAULT_SPECS[type] ?? {
      replicas: 2,
      cpu: '500m',
      memory: '512Mi',
      gpu: 0,
      port: 8080,
      storageGi: 0,
      image: 'ghcr.io/nighutlabs/service-template:latest',
    }
  );
}

function readEndpointName(endpoint: Connection['from']): string {
  return typeof endpoint === 'string' ? endpoint : endpoint?.name ?? '';
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

export function extractNodeDetails(
  obj: CanvasObject,
  connections: Connection[] = [],
): NodeInspectorDetails {
  const ctx = (obj.context && typeof obj.context === 'object' ? obj.context : {}) as Record<string, unknown>;
  const defaults = defaultRuntimeSpec(obj.type);
  const rawSpec = (ctx.runtimeSpec && typeof ctx.runtimeSpec === 'object' ? ctx.runtimeSpec : {}) as Partial<NodeRuntimeSpec>;

  const runtimeSpec: NodeRuntimeSpec = {
    replicas: typeof rawSpec.replicas === 'number' && rawSpec.replicas >= 1 ? Math.min(50, Math.round(rawSpec.replicas)) : defaults.replicas,
    cpu: typeof rawSpec.cpu === 'string' && rawSpec.cpu.trim() ? rawSpec.cpu.trim() : defaults.cpu,
    memory: typeof rawSpec.memory === 'string' && rawSpec.memory.trim() ? rawSpec.memory.trim() : defaults.memory,
    gpu: typeof rawSpec.gpu === 'number' && rawSpec.gpu >= 0 ? Math.min(16, Math.round(rawSpec.gpu)) : defaults.gpu,
    port: typeof rawSpec.port === 'number' && rawSpec.port > 0 ? Math.min(65535, Math.round(rawSpec.port)) : defaults.port,
    storageGi: typeof rawSpec.storageGi === 'number' && rawSpec.storageGi >= 0 ? Math.min(10000, Math.round(rawSpec.storageGi)) : defaults.storageGi,
    image: typeof rawSpec.image === 'string' && rawSpec.image.trim() ? rawSpec.image.trim() : defaults.image,
  };

  const mechanisms = readStringArray(ctx.mechanisms);
  const purpose =
    typeof ctx.purpose === 'string' && ctx.purpose.trim()
      ? ctx.purpose.trim()
      : `${obj.displayName || obj.name} handles ${obj.type} responsibilities in this architecture.`;
  const limitations =
    typeof ctx.limitations === 'string' && ctx.limitations.trim()
      ? ctx.limitations.trim()
      : 'Bounded throughput and failure domain; requires horizontal redundancy and health checks.';
  const alternatives =
    typeof ctx.alternatives === 'string' && ctx.alternatives.trim()
      ? ctx.alternatives.trim()
      : `Managed cloud or open-source ${obj.type} alternatives depending on compliance and cost.`;
  const scalingPlan =
    typeof ctx.scalingPlan === 'string' && ctx.scalingPlan.trim()
      ? ctx.scalingPlan.trim()
      : 'Autoscale horizontally based on CPU, queue depth, or p95 latency targets.';

  const typeGuidance = TYPE_PROS_CONS[obj.type];
  const explicitPros = readStringArray(ctx.pros);
  const explicitCons = readStringArray(ctx.cons);

  const pros = Array.from(
    new Set([
      ...explicitPros,
      ...mechanisms
        .filter((m) => !/^(cost|latency):/i.test(m))
        .map((m) => `Implements ${m}`),
      ...(typeGuidance?.pros ?? ['Clean separation of architectural responsibility']),
    ]),
  ).slice(0, 5);

  const cons = Array.from(
    new Set([
      ...explicitCons,
      ...(typeof ctx.limitations === 'string' && ctx.limitations.trim() ? [ctx.limitations.trim()] : []),
      ...(typeGuidance?.cons ?? ['Adds operational and network complexity across service boundaries']),
    ]),
  ).slice(0, 5);

  const flowContracts: NodeFlowContract[] = Array.isArray(ctx.flowContracts)
    ? ctx.flowContracts
        .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object')
        .map((f) => ({
          name: typeof f.name === 'string' ? f.name : 'Critical Flow',
          invariant: typeof f.invariant === 'string' ? f.invariant : '',
          enforcement: typeof f.enforcement === 'string' ? f.enforcement : '',
          recovery: typeof f.recovery === 'string' ? f.recovery : '',
        }))
        .filter((f) => f.name.trim() || f.invariant || f.enforcement || f.recovery)
    : [];

  const localOperations = readStringArray(ctx.localOperations);

  const inbound: NodeNeighbor[] = [];
  const outbound: NodeNeighbor[] = [];
  for (const conn of connections) {
    const fromName = readEndpointName(conn.from);
    const toName = readEndpointName(conn.to);
    const label = conn.name || 'Connection';
    if (toName === obj.name && fromName && fromName !== obj.name) {
      inbound.push({ name: fromName, label });
    }
    if (fromName === obj.name && toName && toName !== obj.name) {
      outbound.push({ name: toName, label });
    }
  }

  return {
    name: obj.name,
    displayName: obj.displayName || obj.content || obj.name,
    type: obj.type,
    role: typeof ctx.role === 'string' && ctx.role.trim() ? ctx.role.trim() : obj.type,
    purpose,
    mechanisms,
    pros,
    cons,
    limitations,
    alternatives,
    scalingPlan,
    flowContracts,
    localOperations,
    inbound,
    outbound,
    runtimeSpec,
  };
}

function isStatefulType(type: AssetType): boolean {
  return ['database', 'cache', 'kv-cache', 'vector-db', 'storage', 'message-queue', 'monitor'].includes(type);
}

export function generateKubernetesManifest(
  details: NodeInspectorDetails,
  namespace = 'preview',
): string {
  const k8sName = sanitizeK8sName(details.name);
  const spec = details.runtimeSpec;
  const stateful = isStatefulType(details.type);
  const kind = stateful ? 'StatefulSet' : 'Deployment';

  const downstreamEnvs = Array.from(new Set(details.outbound.map((o) => o.name))).map((target) => {
    const envKey = `${sanitizeTfIdentifier(target).toUpperCase()}_HOST`;
    return `            - name: ${envKey}\n              value: "${sanitizeK8sName(target)}.${namespace}.svc.cluster.local"`;
  });

  const envBlock = downstreamEnvs.length
    ? `\n          env:\n${downstreamEnvs.join('\n')}`
    : '';

  const gpuLimit = spec.gpu > 0 ? `\n              nvidia.com/gpu: "${spec.gpu}"` : '';

  const volumeBlock =
    stateful && spec.storageGi > 0
      ? `\n          volumeMounts:\n            - name: data\n              mountPath: /var/lib/data\n  volumeClaimTemplates:\n    - metadata:\n        name: data\n      spec:\n        accessModes: ["ReadWriteOnce"]\n        resources:\n          requests:\n            storage: ${spec.storageGi}Gi`
      : '';

  const inboundPeers = Array.from(new Set(details.inbound.map((i) => sanitizeK8sName(i.name))));
  const outboundPeers = Array.from(new Set(details.outbound.map((o) => sanitizeK8sName(o.name))));

  const ingressRules = inboundPeers.length
    ? inboundPeers
        .map(
          (peer) => `    - from:\n        - podSelector:\n            matchLabels:\n              app: ${peer}\n      ports:\n        - port: ${spec.port}`,
        )
        .join('\n')
    : `    - ports:\n        - port: ${spec.port}`;

  const egressRules = outboundPeers.length
    ? outboundPeers
        .map(
          (peer) => `    - to:\n        - podSelector:\n            matchLabels:\n              app: ${peer}`,
        )
        .join('\n')
    : '    - {}';

  const hpaDoc = !stateful
    ? `\n---\napiVersion: autoscaling/v2\nkind: HorizontalPodAutoscaler\nmetadata:\n  name: ${k8sName}\n  namespace: ${namespace}\nspec:\n  scaleTargetRef:\n    apiVersion: apps/v1\n    kind: Deployment\n    name: ${k8sName}\n  minReplicas: ${spec.replicas}\n  maxReplicas: ${Math.max(spec.replicas * 3, 6)}\n  metrics:\n    - type: Resource\n      resource:\n        name: cpu\n        target:\n          type: Utilization\n          averageUtilization: 70`
    : '';

  return `# Generated from Canvas Node: ${details.displayName} (${details.type})
apiVersion: apps/v1
kind: ${kind}
metadata:
  name: ${k8sName}
  namespace: ${namespace}
  labels:
    app: ${k8sName}
    nighutlabs.dev/component-type: ${details.type}
spec:
  replicas: ${spec.replicas}${stateful ? `\n  serviceName: ${k8sName}` : ''}
  selector:
    matchLabels:
      app: ${k8sName}
  template:
    metadata:
      labels:
        app: ${k8sName}
    spec:
      automountServiceAccountToken: false
      securityContext:
        runAsNonRoot: true
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: ${k8sName}
          image: ${spec.image}
          ports:
            - name: service
              containerPort: ${spec.port}${envBlock}
          resources:
            requests:
              cpu: "${spec.cpu}"
              memory: "${spec.memory}"
            limits:
              memory: "${spec.memory}"${gpuLimit}
          securityContext:
            allowPrivilegeEscalation: false
            capabilities:
              drop: ["ALL"]${volumeBlock}
---
apiVersion: v1
kind: Service
metadata:
  name: ${k8sName}
  namespace: ${namespace}
spec:
  selector:
    app: ${k8sName}
  ports:
    - name: service
      port: ${spec.port}
      targetPort: service${hpaDoc}
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: ${k8sName}-canvas-policy
  namespace: ${namespace}
spec:
  podSelector:
    matchLabels:
      app: ${k8sName}
  policyTypes: ["Ingress", "Egress"]
  ingress:
${ingressRules}
  egress:
${egressRules}
`;
}

export function generateTerraformSpec(
  details: NodeInspectorDetails,
  provider: IacProvider,
): string {
  const tfId = sanitizeTfIdentifier(details.name);
  const k8sName = sanitizeK8sName(details.name);
  const spec = details.runtimeSpec;
  const downstreamTargets = Array.from(new Set(details.outbound.map((o) => sanitizeK8sName(o.name))));

  if (provider === 'kubernetes') {
    const envBlocks = downstreamTargets
      .map(
        (target) => `          env {\n            name  = "${sanitizeTfIdentifier(target).toUpperCase()}_HOST"\n            value = "${target}.preview.svc.cluster.local"\n          }`,
      )
      .join('\n');

    return `# OpenTofu / Terraform (Kubernetes Provider) — ${details.displayName} (${details.type})
resource "kubernetes_deployment_v1" "${tfId}" {
  metadata {
    name      = "${k8sName}"
    namespace = var.target_namespace
    labels = {
      app            = "${k8sName}"
      component_type = "${details.type}"
    }
  }

  spec {
    replicas = ${spec.replicas}

    selector {
      match_labels = {
        app = "${k8sName}"
      }
    }

    template {
      metadata {
        labels = {
          app = "${k8sName}"
        }
      }

      spec {
        automount_service_account_token = false

        security_context {
          run_as_non_root = true
          seccomp_profile {
            type = "RuntimeDefault"
          }
        }

        container {
          name  = "${k8sName}"
          image = "${spec.image}"

          port {
            container_port = ${spec.port}
          }
${envBlocks ? `\n${envBlocks}\n` : ''}
          resources {
            requests = {
              cpu    = "${spec.cpu}"
              memory = "${spec.memory}"
            }
            limits = {
              memory = "${spec.memory}"${spec.gpu > 0 ? `\n              "nvidia.com/gpu" = "${spec.gpu}"` : ''}
            }
          }
        }
      }
    }
  }
}

resource "kubernetes_service_v1" "${tfId}" {
  metadata {
    name      = "${k8sName}"
    namespace = var.target_namespace
  }

  spec {
    selector = {
      app = "${k8sName}"
    }

    port {
      port        = ${spec.port}
      target_port = ${spec.port}
    }
  }
}
`;
  }

  if (provider === 'aws') {
    if (details.type === 'database') {
      return `# Terraform (AWS) — ${details.displayName} (Authoritative RDS Postgres)
resource "aws_db_instance" "${tfId}" {
  identifier              = "${k8sName}"
  engine                  = "postgres"
  engine_version          = "16.4"
  instance_class          = "db.r6g.large"
  allocated_storage       = ${Math.max(spec.storageGi, 50)}
  storage_encrypted       = true
  kms_key_id              = var.tenant_kms_key_arn
  multi_az                = true
  backup_retention_period = 14
  deletion_protection     = true
  db_subnet_group_name    = var.private_db_subnet_group
  vpc_security_group_ids  = [var.internal_sg_id]
  tags = {
    Component = "${details.displayName}"
    Type      = "${details.type}"
  }
}
`;
    }
    if (details.type === 'cache' || details.type === 'kv-cache') {
      return `# Terraform (AWS) — ${details.displayName} (${details.type})
resource "aws_elasticache_replication_group" "${tfId}" {
  replication_group_id       = "${k8sName}"
  description                = "${details.purpose.replace(/"/g, "'")}"
  engine                     = "valkey"
  node_type                  = "${details.type === 'kv-cache' ? 'cache.r7g.2xlarge' : 'cache.r7g.large'}"
  num_cache_clusters         = ${spec.replicas}
  port                       = ${spec.port}
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  kms_key_id                 = var.tenant_kms_key_arn
  subnet_group_name          = var.private_cache_subnet_group
}
`;
    }
    if (details.type === 'storage') {
      return `# Terraform (AWS) — ${details.displayName} (Encrypted Object Storage)
resource "aws_s3_bucket" "${tfId}" {
  bucket = "${k8sName}-\${var.environment}"
}

resource "aws_s3_bucket_server_side_encryption_configuration" "${tfId}" {
  bucket = aws_s3_bucket.${tfId}.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = var.tenant_kms_key_arn
    }
  }
}
`;
    }
    if (details.type === 'message-queue') {
      return `# Terraform (AWS) — ${details.displayName} (Durable Queue / Broker)
resource "aws_sqs_queue" "${tfId}" {
  name                       = "${k8sName}.fifo"
  fifo_queue                 = true
  content_based_deduplication = true
  kms_master_key_id          = var.tenant_kms_key_arn
  visibility_timeout_seconds = 60
  message_retention_seconds  = 1209600
}
`;
    }
    return `# Terraform (AWS EKS / Helm) — ${details.displayName} (${details.type})
resource "helm_release" "${tfId}" {
  name             = "${k8sName}"
  namespace        = var.target_namespace
  create_namespace = true
  repository       = "oci://ghcr.io/nighutlabs/charts"
  chart            = "${details.type}"

  set {
    name  = "replicaCount"
    value = "${spec.replicas}"
  }
  set {
    name  = "image.repository"
    value = "${spec.image.split(':')[0]}"
  }
  set {
    name  = "resources.requests.cpu"
    value = "${spec.cpu}"
  }
  set {
    name  = "resources.requests.memory"
    value = "${spec.memory}"
  }${spec.gpu > 0 ? `\n  set {\n    name  = "resources.limits.nvidia\\.com/gpu"\n    value = "${spec.gpu}"\n  }` : ''}
}
`;
  }

  if (provider === 'azure') {
    return `# Terraform (Azure) — ${details.displayName} (${details.type})
resource "azurerm_container_app" "${tfId}" {
  name                         = "${k8sName}"
  container_app_environment_id = var.container_app_env_id
  resource_group_name          = var.resource_group_name
  revision_mode                = "Single"

  template {
    min_replicas = ${spec.replicas}
    max_replicas = ${Math.max(spec.replicas * 3, 6)}

    container {
      name   = "${k8sName}"
      image  = "${spec.image}"
      cpu    = ${spec.gpu > 0 ? 4.0 : 0.5}
      memory = "${spec.gpu > 0 ? '16Gi' : '1Gi'}"
    }
  }

  ingress {
    external_enabled = ${details.type === 'api-gateway' || details.type === 'web-app'}
    target_port      = ${spec.port}
    traffic_weight {
      percentage      = 100
      latest_revision = true
    }
  }
}
`;
  }

  // GCP
  return `# Terraform (Google Cloud) — ${details.displayName} (${details.type})
resource "google_cloud_run_v2_service" "${tfId}" {
  name     = "${k8sName}"
  location = var.gcp_region
  ingress  = "${details.type === 'api-gateway' || details.type === 'web-app' ? 'INGRESS_TRAFFIC_ALL' : 'INGRESS_TRAFFIC_INTERNAL_ONLY'}"

  template {
    scaling {
      min_instance_count = ${spec.replicas}
      max_instance_count = ${Math.max(spec.replicas * 3, 6)}
    }

    containers {
      image = "${spec.image}"
      ports {
        container_port = ${spec.port}
      }
      resources {
        limits = {
          cpu    = "${spec.cpu}"
          memory = "${spec.memory}"${spec.gpu > 0 ? `\n          "nvidia.com/gpu" = "${spec.gpu}"` : ''}
        }
      }
    }
  }
}
`;
}
