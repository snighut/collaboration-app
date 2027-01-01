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

test('custom ADR CRUD and derived ADR dismissal work cleanly', () => {
  const { objects, connections } = sampleGraph();

  // Add a custom ADR & delete a derived ADR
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
});

test('extractCanvasFlows uses exact ordered blueprint criticalFlows without cross-flow or telemetry bleeding', () => {
  const objects = [
    { name: 'Client', type: 'web-app', x: 0, y: 100, width: 100, height: 80, zIndex: 1 },
    { name: 'APIGateway', type: 'api-gateway', x: 200, y: 100, width: 100, height: 80, zIndex: 2 },
    { name: 'AssetService', type: 'microservice', x: 400, y: 0, width: 100, height: 80, zIndex: 3 },
    { name: 'DocumentService', type: 'microservice', x: 400, y: 200, width: 100, height: 80, zIndex: 4 },
    { name: 'AssetStorage', type: 'storage', x: 650, y: 0, width: 100, height: 80, zIndex: 5 },
    { name: 'Monitor', type: 'monitor', x: 200, y: 320, width: 100, height: 80, zIndex: 6 },
  ];
  const connections = [
    { name: 'PUT /documents/{id}', from: 'Client', to: 'APIGateway', fromPoint: 'right', toPoint: 'left' },
    { name: 'POST /assets/upload-session', from: 'Client', to: 'APIGateway', fromPoint: 'right', toPoint: 'left' },
    { name: 'Create scoped multipart session', from: 'APIGateway', to: 'AssetService', fromPoint: 'right', toPoint: 'left' },
    { name: 'Upload multipart chunks via signed URL', from: 'Client', to: 'AssetStorage', fromPoint: 'right', toPoint: 'left' },
    { name: 'Emit latency metrics', from: 'APIGateway', to: 'Monitor', fromPoint: 'bottom', toPoint: 'top' },
  ];
  const designContext = {
    architectureBlueprint: {
      criticalFlows: [
        {
          name: 'Resumable Asset Upload',
          invariant: 'Uploaded parts are checksummed before commit',
          recovery: 'Retry missing parts by manifest',
          steps: [
            { from: 'Client', to: 'APIGateway', action: 'POST /assets/upload-session' },
            { from: 'APIGateway', to: 'AssetService', action: 'Create scoped multipart session' },
            { from: 'Client', to: 'AssetStorage', action: 'Upload multipart chunks via signed URL' },
          ],
        },
      ],
    },
  };

  const flows = extractCanvasFlows(objects, connections, designContext);
  assert.equal(flows.length, 1);
  assert.equal(flows[0].name, 'Resumable Asset Upload');
  // Must select exact index 1 (POST /assets/upload-session), NOT index 0 (PUT /documents/{id}) or index 4 (Monitor)
  assert.deepEqual(flows[0].connectionIndices, [1, 2, 3]);
  assert.deepEqual(flows[0].stepMap, { 1: 1, 2: 2, 3: 3 });
  assert.equal(flows[0].nodeNames.includes('Monitor'), false);
  assert.equal(flows[0].nodeNames.includes('DocumentService'), false);
});
