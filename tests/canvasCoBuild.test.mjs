import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

function loadTsModule(relPath, replacements = {}) {
  const absPath = path.resolve(process.cwd(), relPath);
  let source = fs.readFileSync(absPath, 'utf8');
  for (const [from, to] of Object.entries(replacements)) {
    source = source.replaceAll(from, to);
  }
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  return `data:text/javascript;base64,${Buffer.from(transpiled.outputText, 'utf8').toString('base64')}`;
}

const constantsUrl = loadTsModule('constants.ts');
const coBuildUrl = loadTsModule('lib/canvasCoBuild.ts', {
  "'../constants'": JSON.stringify(constantsUrl),
});

const coBuild = await import(coBuildUrl);

test('extractCanvasPatchFromReply parses valid canvas-patch JSON and strips fence from display text', () => {
  const reply = [
    'Use **Envoy** for predictable sub-2ms p99 tail latency and zero per-request gateway fees.',
    '',
    '```canvas-patch',
    JSON.stringify({
      summary: 'Add Envoy API Gateway at ingress',
      addNodes: [
        {
          name: 'EnvoyGateway',
          displayName: 'Envoy API Gateway',
          type: 'api-gateway',
          purpose: 'L7 ingress routing & rate limiting',
          pros: ['Sub-2ms p99 latency', 'No per-request tax'],
          cons: ['Self-managed fleet'],
          costNote: '~$50/mo for 2 pods',
          latencyNote: '~1.2ms p99',
        },
      ],
      addConnections: [
        {
          from: 'WebApp',
          to: 'EnvoyGateway',
          label: 'HTTPS POST /shorten',
          connectionType: 'synchronous_call',
        },
      ],
    }),
    '```',
    '',
    'Next, should we evaluate Redis vs DynamoDB for short-code lookups?',
  ].join('\n');

  const parsed = coBuild.extractCanvasPatchFromReply(reply);
  assert.equal(parsed.hasPendingPatchFence, false);
  assert.equal(parsed.displayText.includes('canvas-patch'), false);
  assert.equal(parsed.displayText.includes('Envoy'), true);
  assert.equal(parsed.displayText.includes('Redis vs DynamoDB'), true);
  assert.ok(parsed.patch);
  assert.equal(parsed.patch.addNodes.length, 1);
  assert.equal(parsed.patch.addNodes[0].name, 'EnvoyGateway');
  assert.equal(parsed.patch.addNodes[0].type, 'api-gateway');
  assert.equal(parsed.patch.addNodes[0].costNote, '~$50/mo for 2 pods');
  assert.equal(parsed.patch.addConnections.length, 1);
  assert.equal(parsed.patch.addConnections[0].to, 'EnvoyGateway');
});

test('extractCanvasPatchFromReply hides unclosed trailing canvas-patch fence while streaming', () => {
  const streaming = 'Compare Redis vs DynamoDB.\n\n```canvas-patch\n{"summary":"Add Redis';
  const parsed = coBuild.extractCanvasPatchFromReply(streaming);
  assert.equal(parsed.hasPendingPatchFence, true);
  assert.equal(parsed.patch, null);
  assert.equal(parsed.displayText, 'Compare Redis vs DynamoDB.');
});

test('computeSmartNodePlacement places nodes left-to-right and avoids sibling collisions', () => {
  const first = coBuild.computeSmartNodePlacement([], 'WebApp', []);
  assert.deepEqual(first, { x: 140, y: 220 });

  const existing1 = [{ name: 'WebApp', x: 140, y: 220, width: 120, height: 80 }];
  const second = coBuild.computeSmartNodePlacement(existing1, 'EnvoyGateway', [
    { from: 'WebApp', to: 'EnvoyGateway' },
  ]);
  assert.equal(second.x > 140 + 120, true);
  assert.equal(second.y, 220);

  const existing2 = [
    ...existing1,
    { name: 'EnvoyGateway', x: second.x, y: second.y, width: 120, height: 80 },
    { name: 'RedisCache', x: second.x + 280, y: 220, width: 120, height: 80 },
  ];
  // Another child of EnvoyGateway should dodge RedisCache vertically!
  const third = coBuild.computeSmartNodePlacement(existing2, 'UrlDB', [
    { from: 'EnvoyGateway', to: 'UrlDB' },
  ]);
  assert.equal(third.x, second.x + 280);
  assert.notEqual(third.y, 220);
});

test('extractCanvasPatchFromReply supports backtrack removeNodes and removeConnections', () => {
  const reply = [
    'No problem — swapping RabbitMQ out for Kafka for durable replay.',
    '```canvas-patch',
    JSON.stringify({
      summary: 'Replace RabbitMQ with Kafka Event Bus',
      removeNodes: ['RabbitMQBroker'],
      removeConnections: [{ from: 'PaymentService', to: 'RabbitMQBroker' }],
      addNodes: [{ name: 'KafkaBus', displayName: 'Kafka Event Bus', type: 'message-queue' }],
      addConnections: [{ from: 'PaymentService', to: 'KafkaBus', label: 'Publish payment.authorized', connectionType: 'event_flow' }],
    }),
    '```',
  ].join('\n');

  const parsed = coBuild.extractCanvasPatchFromReply(reply);
  assert.ok(parsed.patch);
  assert.deepEqual(parsed.patch.removeNodes, ['RabbitMQBroker']);
  assert.deepEqual(parsed.patch.removeConnections, [{ from: 'PaymentService', to: 'RabbitMQBroker' }]);
  assert.equal(parsed.patch.addNodes[0].name, 'KafkaBus');
});

test('isUnderspecifiedDesignPrompt detects broad prompts and skips pre-flight when context exists', () => {
  assert.equal(
    coBuild.isUnderspecifiedDesignPrompt('Design Uber', {
      hasHistory: false,
      hasConstraints: false,
      isRefining: false,
    }),
    true,
  );
  assert.equal(
    coBuild.isUnderspecifiedDesignPrompt('Design Uber', {
      hasHistory: true,
      hasConstraints: false,
      isRefining: false,
    }),
    false,
  );
  assert.equal(
    coBuild.isUnderspecifiedDesignPrompt('Design Uber', {
      hasHistory: false,
      hasConstraints: true,
      isRefining: false,
    }),
    false,
  );
  assert.equal(
    coBuild.isUnderspecifiedDesignPrompt('Design a URL shortener for 100k RPS and <10ms p99 on AWS', {
      hasHistory: false,
      hasConstraints: false,
      isRefining: false,
    }),
    false,
  );
});

test('isDiscoveryClarificationReply identifies clarifying question turns without patches', () => {
  const discoveryText =
    'Great goal! Before placing Step 1:\n1. Target QPS? (default: 50k RPS)\n2. p99 latency SLA? (default: <50ms)\nReply "use defaults" to start.';
  assert.equal(coBuild.isDiscoveryClarificationReply(discoveryText, false), true);
  assert.equal(coBuild.isDiscoveryClarificationReply(discoveryText, true), false);
  assert.equal(coBuild.isDiscoveryClarificationReply('Sure, here is a joke about cats.', false), false);
});
