import { readFile } from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

function moduleUrl(source) {
  const javascript = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return `data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`;
}

const inspectorUrl = moduleUrl(
  await readFile(new URL('../lib/nodeInspector.ts', import.meta.url), 'utf8'),
);
const analysisSource = (
  await readFile(new URL('../lib/architectureAnalysis.ts', import.meta.url), 'utf8')
).replace("'./nodeInspector'", JSON.stringify(inspectorUrl));
const {
  extractCanvasFlows,
  lintArchitecture,
  estimateArchitectureCost,
  simulateNodeOutage,
  extractArchitectureADRs,
  exportToMermaid,
  exportToMarkdownRFC,
  exportToInfrastructureBundle,
  upsertCanvasFlow,
  deleteCanvasFlow,
  upsertCustomADR,
  deleteADR,
} = await import(moduleUrl(analysisSource));

function sampleGraph() {
  const objects = [
    {
      name: 'Client',
      displayName: 'Enterprise Web Client',
      type: 'web-app',
      x: 100,
      y: 200,
      width: 96,
      height: 96,
      content: '',
      zIndex: 1,
      context: {
        purpose: 'User web portal',
        flowContracts: [
          {
            name: 'Sync Inference',
            invariant: 'Every prompt must pass auth and guardrail before inference',
            enforcement: 'JWT validation at APIGateway and inline Guardrail check',
            recovery: 'Return 429/503 with Retry-After on saturation',
          },
        ],
      },
    },
    {
      name: 'APIGateway',
      displayName: 'VPC API Gateway',
      type: 'api-gateway',
      x: 320,
      y: 200,
      width: 96,
      height: 96,
      content: '',
      zIndex: 2,
      context: {
        purpose: 'SSO/IAM ingress and tenant rate limiting',
        flowContracts: [
          {
            name: 'Sync Inference',
            invariant: 'Per-tenant RPM/TPM isolation',
            enforcement: 'Token bucket',
            recovery: 'Load-shed burst traffic',
          },
        ],
      },
    },
    {
      name: 'Guardrail',
      displayName: 'AI Guardrail',
      type: 'guardrail',
      x: 540,
      y: 200,
      width: 96,
      height: 96,
      content: '',
      zIndex: 3,
      context: {
        purpose: 'Prompt injection & PII redaction',
        flowContracts: [
          {
            name: 'Sync Inference',
            invariant: 'No PII reaches model weights',
            enforcement: 'Deterministic regex + classifier',
            recovery: 'Fail-closed refusal',
          },
        ],
      },
    },
    {
      name: 'vllm',
      displayName: 'vLLM GPU Pool',
      type: 'vllm',
      x: 760,
      y: 200,
      width: 96,
      height: 96,
      content: '',
      zIndex: 4,
      context: {
        purpose: 'PagedAttention GPU inference',
        mechanisms: ['Continuous batching', 'Prefix KV cache'],
        alternatives: 'Managed Bedrock API or Triton + TensorRT-LLM',
        scalingPlan: 'Autoscale GPU replicas on KV-cache utilization > 75%',
        runtimeSpec: {
          replicas: 2,
          cpu: '4000m',
          memory: '24Gi',
          gpu: 2,
          port: 8000,
          storageGi: 80,
          image: 'vllm/vllm-openai:latest',
        },
        flowContracts: [
          {
            name: 'Sync Inference',
            invariant: 'Stream tokens within TTFT SLO',
            enforcement: 'Prefix-aware scheduler',
            recovery: 'Failover to SLM tier',
          },
        ],
      },
    },
    {
      name: 'PrimaryDB',
      displayName: 'Tenant Metadata DB',
      type: 'database',
      x: 760,
      y: 420,
      width: 96,
      height: 96,
      content: '',
      zIndex: 5,
      context: {
        purpose: 'Authoritative tenant policies',
        runtimeSpec: {
          replicas: 1,
          cpu: '1000m',
          memory: '2Gi',
          gpu: 0,
          port: 5432,
          storageGi: 100,
          image: 'postgres:16-alpine',
        },
      },
    },
  ];

  const connections = [
    { name: 'HTTPS prompt', from: 'Client', to: 'APIGateway', fromPoint: 'right', toPoint: 'left' },
    { name: 'Filter prompt', from: 'APIGateway', to: 'Guardrail', fromPoint: 'right', toPoint: 'left' },
    { name: 'Generate stream', from: 'Guardrail', to: 'vllm', fromPoint: 'right', toPoint: 'left' },
    { name: 'Read tenant policy', from: 'Guardrail', to: 'PrimaryDB', fromPoint: 'bottom', toPoint: 'top' },
  ];

  const designGroups = [
    { id: 'g1', name: 'AI Tier', displayName: 'AI & Inference', designs: [{ name: 'Guardrail' }, { name: 'vllm' }] },
  ];

  return { objects, connections, designGroups };
}

test('extractCanvasFlows builds ordered step maps from persisted flowContracts', () => {
  const { objects, connections } = sampleGraph();
  const flows = extractCanvasFlows(objects, connections);
  assert.equal(flows.length, 1);
  assert.equal(flows[0].name, 'Sync Inference');
  assert.deepEqual(flows[0].connectionIndices, [0, 1, 2]);
  assert.equal(flows[0].stepMap[0], 1);
  assert.equal(flows[0].stepMap[1], 2);
  assert.equal(flows[0].stepMap[2], 3);
  assert.match(flows[0].invariant || '', /auth and guardrail/i);
});

test('lintArchitecture flags single-replica SPOF and missing observability without false positives on healthy paths', () => {
  const { objects, connections } = sampleGraph();
  const report = lintArchitecture(objects, connections);
  assert.ok(report.score < 100 && report.score >= 70);
  assert.ok(report.findings.some((f) => f.id === 'rel-spof-PrimaryDB'));
  assert.ok(report.findings.some((f) => f.id === 'rel-missing-monitor'));
  assert.equal(report.nodeSeverities.PrimaryDB, 'warning');
  assert.equal(report.findings.some((f) => f.id === 'sec-missing-ai-guardrail'), false);
});

test('estimateArchitectureCost sums vCPU, RAM, GPU, and storage live from runtimeSpec', () => {
  const { objects, connections } = sampleGraph();
  const cost = estimateArchitectureCost(objects, connections);
  assert.equal(cost.totalGpus, 4); // vllm: 2 replicas * 2 GPU
  assert.ok(cost.monthlyUsd > 4500);
  assert.equal(cost.byNode[0].nodeName, 'vllm');
});

test('simulateNodeOutage traces upstream blast radius and surfaces recovery notes', () => {
  const { objects, connections } = sampleGraph();
  const sim = simulateNodeOutage('vllm', objects, connections);
  assert.ok(sim);
  assert.equal(sim.statuses.vllm, 'killed');
  assert.equal(sim.statuses.Guardrail, 'impacted');
  assert.equal(sim.statuses.APIGateway, 'impacted');
  assert.equal(sim.statuses.Client, 'impacted');
  assert.equal(sim.statuses.PrimaryDB, 'healthy');
  assert.ok(sim.brokenConnectionIndices.includes(2));
  assert.ok(sim.recoveryNotes.length > 0);
});

test('extractArchitectureADRs and exporters generate Mermaid, RFC Markdown, and Terraform/K8s bundles', () => {
  const { objects, connections, designGroups } = sampleGraph();
  const adrs = extractArchitectureADRs(objects, connections);
  assert.ok(adrs.length >= 3);
  assert.equal(adrs[0].id, 'ADR-01');
  assert.match(adrs[0].swapPrompt, /Evaluate swapping/);

  const mermaid = exportToMermaid(objects, connections, designGroups);
  assert.match(mermaid, /flowchart LR/);
  assert.match(mermaid, /subgraph AI_Tier\["AI & Inference"\]/);
  assert.match(mermaid, /Guardrail -->\|"Generate stream"\| vllm/);

  const rfc = exportToMarkdownRFC('Bedrock Platform', objects, connections, designGroups);
  assert.match(rfc, /# Architecture RFC: Bedrock Platform/);
  assert.match(rfc, /## 4\. Architecture Decision Records/);

  const tf = exportToInfrastructureBundle(objects, connections, 'terraform', 'aws');
  assert.match(tf, /aws_db_instance/);
  assert.match(tf, /helm_release/);
  const k8s = exportToInfrastructureBundle(objects, connections, 'kubernetes');
  assert.match(k8s, /kind: NetworkPolicy/);
});

test('upsertCanvasFlow and deleteCanvasFlow persist manual flows without clobbering existing node context', () => {
  const { objects, connections } = sampleGraph();
  const updated = upsertCanvasFlow(objects, {
    name: 'Tenant Policy Lookup',
    nodeNames: ['Guardrail', 'PrimaryDB'],
    invariant: 'Policies are verified before every prompt execution',
    enforcement: 'Synchronous lookup with bounded timeout',
    recovery: 'Fail closed if policy store is unreachable',
  });

  const flows = extractCanvasFlows(updated, connections);
  const custom = flows.find((f) => f.name === 'Tenant Policy Lookup');
  assert.ok(custom);
  assert.deepEqual(custom.nodeNames.sort(), ['Guardrail', 'PrimaryDB']);
  assert.equal(custom.connectionIndices.length, 1);
  assert.equal(custom.invariant, 'Policies are verified before every prompt execution');

  // Verify pre-existing runtimeSpec & Sync Inference flow survived untouched
  const vllmObj = updated.find((o) => o.name === 'vllm');
  assert.equal(vllmObj.context.runtimeSpec.gpu, 2);
  assert.ok(flows.some((f) => f.name === 'Sync Inference'));

  // Rename and remove a node, then delete
  const renamed = upsertCanvasFlow(
    updated,
    {
      name: 'Strict Policy Check',
      nodeNames: ['Guardrail', 'PrimaryDB'],
      invariant: 'Updated invariant',
    },
    'Tenant Policy Lookup',
  );
  assert.ok(extractCanvasFlows(renamed, connections).some((f) => f.name === 'Strict Policy Check'));
  assert.equal(extractCanvasFlows(renamed, connections).some((f) => f.name === 'Tenant Policy Lookup'), false);

  const deleted = deleteCanvasFlow(renamed, 'Strict Policy Check');
  assert.equal(extractCanvasFlows(deleted, connections).some((f) => f.name === 'Strict Policy Check'), false);
});

test('custom ADR CRUD, derived ADR dismissal, pricing profiles, and per-node cost overrides work cleanly', () => {
  const { objects, connections } = sampleGraph();

  // 1. Add a custom ADR & edit a derived ADR & delete a derived ADR
  let ctx = upsertCustomADR(undefined, {
    title: 'Use PrivateLink for all LLM calls',
    status: 'Proposed',
    decision: 'Route inference through VPC endpoints only',
    rationale: 'Meets zero-egress compliance policy',
    alternatives: 'Public HTTPS with IP allowlisting',
    revisitTrigger: 'Multi-cloud expansion',
  });
  let adrs = extractArchitectureADRs(objects, connections, ctx);
  assert.equal(adrs[0].title, 'Use PrivateLink for all LLM calls');
  assert.equal(adrs[0].status, 'Proposed');
  assert.equal(adrs[0].isCustom, true);

  const vllmDerived = adrs.find((a) => a.nodeName === 'vllm');
  assert.ok(vllmDerived);
  ctx = deleteADR(ctx, vllmDerived);
  adrs = extractArchitectureADRs(objects, connections, ctx);
  assert.equal(adrs.some((a) => a.nodeName === 'vllm'), false);

  // 2. Pricing profiles & custom node monthly cost override
  const onDemand = estimateArchitectureCost(objects, connections, 'cloud-on-demand');
  const reserved = estimateArchitectureCost(objects, connections, 'reserved-1yr');
  const homelab = estimateArchitectureCost(objects, connections, 'homelab');
  assert.ok(reserved.monthlyUsd < onDemand.monthlyUsd);
  assert.ok(homelab.monthlyUsd < reserved.monthlyUsd);

  const customObjects = objects.map((o) =>
    o.name === 'vllm'
      ? { ...o, context: { ...o.context, runtimeSpec: { ...o.context.runtimeSpec, monthlyCostOverrideUsd: 950 } } }
      : o,
  );
  const overridden = estimateArchitectureCost(customObjects, connections, 'cloud-on-demand');
  const vllmCost = overridden.byNode.find((n) => n.nodeName === 'vllm');
  assert.equal(vllmCost.monthlyUsd, 950);
  assert.equal(vllmCost.isCustomCost, true);

  // 3. Backend-supplied pricing catalog rates dynamically change estimate
  const customCatalog = {
    currency: 'USD',
    source: 'design-service',
    updatedAt: '2026-12-24',
    unitRates: { vcpuMonthlyUsd: 50, memoryGiMonthlyUsd: 10, gpuMonthlyUsd: 2500, storageGiMonthlyUsd: 0.2 },
    profiles: [
      { id: 'cloud-on-demand', label: 'Cloud On-Demand', description: 'Custom backend rates', computeMultiplier: 1, storageRatePerGi: 0.2 },
    ],
  };
  const backendPriced = estimateArchitectureCost(objects, connections, 'cloud-on-demand', customCatalog);
  assert.ok(backendPriced.monthlyUsd > onDemand.monthlyUsd * 1.8);
});
