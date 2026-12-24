import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractNodeDetails,
  generateKubernetesManifest,
  generateTerraformSpec,
  sanitizeK8sName,
} from '../lib/nodeInspector.ts';

test('extractNodeDetails surfaces context trade-offs, flow contracts, neighbors, and runtimeSpec overrides', () => {
  const obj = {
    name: 'vLLM',
    displayName: 'vLLM',
    type: 'vllm',
    x: 100,
    y: 100,
    width: 95,
    height: 80,
    content: 'vLLM',
    zIndex: 1,
    context: {
      purpose: 'High-throughput GPU inference with continuous batching',
      mechanisms: ['PagedAttention', 'prefix caching'],
      limitations: 'Requires GPU VRAM headroom',
      alternatives: 'TensorRT-LLM or TGI',
      scalingPlan: 'Autoscale GPU pool by queue depth',
      runtimeSpec: { replicas: 4, gpu: 2, port: 8000 },
      flowContracts: [
        {
          name: 'Inference Routing',
          invariant: 'Prefix locality preserved',
          enforcement: 'llm-d dispatch',
          recovery: 'Failover to SLM',
        },
      ],
    },
  };
  const connections = [
    { from: { name: 'llmd', type: 'DesignItem' }, to: { name: 'vLLM', type: 'DesignItem' }, name: 'Prefix dispatch', fromPoint: 'right', toPoint: 'left' },
    { from: { name: 'vLLM', type: 'DesignItem' }, to: { name: 'KVCache', type: 'DesignItem' }, name: 'Read/write prefix', fromPoint: 'right', toPoint: 'left' },
  ];

  const details = extractNodeDetails(obj, connections);
  assert.equal(details.runtimeSpec.replicas, 4);
  assert.equal(details.runtimeSpec.gpu, 2);
  assert.equal(details.inbound.length, 1);
  assert.equal(details.inbound[0].name, 'llmd');
  assert.equal(details.outbound.length, 1);
  assert.equal(details.outbound[0].name, 'KVCache');
  assert.ok(details.pros.some((p) => p.includes('PagedAttention')));
  assert.ok(details.cons.some((c) => c.includes('VRAM headroom')));
  assert.equal(details.flowContracts.length, 1);
});

test('generateKubernetesManifest wires zero-trust NetworkPolicy and downstream env vars from canvas edges', () => {
  const details = extractNodeDetails(
    {
      name: 'ModelRouter',
      type: 'model-router',
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      content: 'ModelRouter',
      zIndex: 1,
    },
    [
      { from: 'Guardrail', to: 'ModelRouter', name: 'Sanitized prompt', fromPoint: 'right', toPoint: 'left' },
      { from: 'ModelRouter', to: 'vLLM', name: 'Route inference', fromPoint: 'right', toPoint: 'left' },
    ],
  );

  const yaml = generateKubernetesManifest(details, 'preview-demo');
  assert.match(yaml, /kind: Deployment/);
  assert.match(yaml, /kind: HorizontalPodAutoscaler/);
  assert.match(yaml, /kind: NetworkPolicy/);
  assert.match(yaml, /VLLM_HOST/);
  assert.match(yaml, /app: guardrail/);
  assert.match(yaml, /app: vllm/);
  assert.match(yaml, /runAsNonRoot: true/);
});

test('generateTerraformSpec supports kubernetes, aws, azure, and gcp providers cleanly', () => {
  const dbDetails = extractNodeDetails({
    name: 'TenantPolicyDB',
    type: 'database',
    x: 0,
    y: 0,
    width: 80,
    height: 100,
    content: 'TenantPolicyDB',
    zIndex: 1,
  });

  assert.match(generateTerraformSpec(dbDetails, 'kubernetes'), /resource "kubernetes_deployment_v1" "tenantpolicydb"/);
  assert.match(generateTerraformSpec(dbDetails, 'aws'), /resource "aws_db_instance" "tenantpolicydb"/);
  assert.match(generateTerraformSpec(dbDetails, 'azure'), /resource "azurerm_container_app" "tenantpolicydb"/);
  assert.match(generateTerraformSpec(dbDetails, 'gcp'), /resource "google_cloud_run_v2_service" "tenantpolicydb"/);
  assert.equal(sanitizeK8sName('Client (web-app)'), 'client-web-app');
});
