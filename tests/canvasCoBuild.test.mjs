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

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

test('pending canvas patch handoff supports peek, single consume, and TTL expiration', () => {
  const storage = createMemoryStorage();
  const patch = {
    summary: 'Add Envoy Gateway',
    addNodes: [{ name: 'EnvoyGateway', displayName: 'Envoy Gateway', type: 'api-gateway' }],
    addConnections: [],
  };

  coBuild.stashPendingCanvasPatch(storage, { patch, patchId: 'msg-1' }, 1_000);
  assert.equal(coBuild.hasPendingCanvasPatch(storage, 2_000), true);

  const consumed = coBuild.consumePendingCanvasPatch(storage, 2_000);
  assert.ok(consumed);
  assert.equal(consumed.patchId, 'msg-1');
  assert.equal(consumed.patch.summary, 'Add Envoy Gateway');
  // Single-use consume
  assert.equal(coBuild.hasPendingCanvasPatch(storage, 2_000), false);
  assert.equal(coBuild.consumePendingCanvasPatch(storage, 2_000), null);

  // TTL expiration (> 2 minutes)
  coBuild.stashPendingCanvasPatch(storage, { patch, patchId: 'msg-2' }, 1_000);
  assert.equal(coBuild.hasPendingCanvasPatch(storage, 200_000), false);
  assert.equal(coBuild.consumePendingCanvasPatch(storage, 200_000), null);
});

test('pending chat handoff restores for matching owner and rejects mismatched owner', () => {
  const storage = createMemoryStorage();
  coBuild.stashPendingChatHandoff(
    storage,
    {
      ownerId: 'user-123',
      messages: [
        { id: '1', role: 'user', content: 'Design a URL shortener', timestamp: '2027-01-01T00:00:00.000Z', includeInContext: true },
        { id: '2', role: 'assistant', content: 'Step 1: Add Envoy', timestamp: '2027-01-01T00:00:02.000Z', includeInContext: true },
      ],
      appliedPatchIds: { '2': true },
      scaleConstraint: 'Growth (50k RPS)',
      cloudConstraint: 'AWS',
      priorityConstraints: ['Low Latency'],
      coBuildMode: true,
    },
    10_000,
  );

  // Mismatched owner gets null (and clears the stashed entry)
  assert.equal(coBuild.consumePendingChatHandoff(storage, 'other-user', 11_000), null);

  // Matching owner restores cleanly
  coBuild.stashPendingChatHandoff(
    storage,
    {
      ownerId: null,
      messages: [
        { id: '1', role: 'user', content: 'Design a chat app', timestamp: '2027-01-01T00:00:00.000Z', includeInContext: true },
      ],
      appliedPatchIds: { '2': true },
      scaleConstraint: null,
      cloudConstraint: null,
      priorityConstraints: [],
      coBuildMode: true,
    },
    10_000,
  );
  const restored = coBuild.consumePendingChatHandoff(storage, null, 12_000);
  assert.ok(restored);
  assert.equal(restored.messages.length, 1);
  assert.equal(restored.appliedPatchIds['2'], true);
  assert.equal(coBuild.consumePendingChatHandoff(storage, null, 12_000), null);
});

test('computePostPatchViewportAdjustment keeps camera fixed when added nodes are already visible', () => {
  const viewport = {
    width: 1313,
    height: 766,
    leftInset: 256,
    rightInset: 400,
    topInset: 72,
    bottomInset: 72,
  };

  // Incremental node inside visible area -> no pan, no zoom
  assert.deepEqual(
    coBuild.computePostPatchViewportAdjustment({
      previousObjectCount: 3,
      addedNodes: [{ x: 350, y: 200, width: 120, height: 80 }],
      stage: { x: 100, y: 20, scale: 1 },
      viewport,
    }),
    { action: 'none' },
  );

  // Edge/metadata-only patch -> no pan, no zoom
  assert.deepEqual(
    coBuild.computePostPatchViewportAdjustment({
      previousObjectCount: 3,
      addedNodes: [],
      stage: { x: 100, y: 20, scale: 1 },
      viewport,
    }),
    { action: 'none' },
  );

  // Single node landing behind open Chat sidebar -> minimal horizontal pan only (keeps Y & scale)
  const panResult = coBuild.computePostPatchViewportAdjustment({
    previousObjectCount: 3,
    addedNodes: [{ x: 820, y: 220, width: 120, height: 80 }],
    stage: { x: 100, y: 20, scale: 1 },
    viewport,
  });
  assert.equal(panResult.action, 'pan');
  assert.equal(panResult.y, 20);
  assert.ok(panResult.x < 100, 'Expected leftward pan to clear Chat sidebar');
  assert.equal(panResult.x + 820 + 120, 1313 - 400 - 24);

  // Brand-new empty canvas -> fit once
  assert.deepEqual(
    coBuild.computePostPatchViewportAdjustment({
      previousObjectCount: 0,
      addedNodes: [{ x: 140, y: 220, width: 120, height: 80 }],
      stage: { x: 0, y: 0, scale: 1 },
      viewport,
    }),
    { action: 'fit' },
  );

  // Large multi-node completion overflowing viewport -> fit once
  assert.deepEqual(
    coBuild.computePostPatchViewportAdjustment({
      previousObjectCount: 2,
      addedNodes: [
        { x: 500, y: 200, width: 120, height: 80 },
        { x: 780, y: 200, width: 120, height: 80 },
        { x: 1060, y: 200, width: 120, height: 80 },
      ],
      stage: { x: 100, y: 20, scale: 1 },
      viewport,
    }),
    { action: 'fit' },
  );
});

test('extractCanvasPatchFromReply parses unfenced bare canvas-patch JSON and strips [K:...] markers', () => {
  const bareReply = [
    'We apply the Isolated PCI Vault pattern [K:pci-vault-double-entry-ledger] for cardholder isolation.',
    '',
    'canvas-patch',
    '{',
    '  "summary": "Add URL Shortener core stack",',
    '  "addNodes": [',
    '    { "name": "alb", "displayName": "API Load Balancer", "type": "load-balancer" },',
    '    { "name": "urlSvc", "displayName": "URL Shortener Service", "type": "microservice" }',
    '  ],',
    '  "addConnections": [',
    '    { "from": "alb", "to": "urlSvc", "label": "HTTPS", "connectionType": "synchronous_call" }',
    '  ]',
    '}',
  ].join('\n');

  const parsed = coBuild.extractCanvasPatchFromReply(bareReply);
  assert.equal(parsed.hasPendingPatchFence, false);
  assert.ok(parsed.patch, 'Expected bare canvas-patch JSON to parse cleanly');
  assert.equal(parsed.patch.addNodes.length, 2);
  assert.equal(parsed.patch.addConnections.length, 1);
  assert.ok(!parsed.displayText.includes('canvas-patch'), 'Raw bare canvas-patch should be stripped');
  assert.ok(!parsed.displayText.includes('"addNodes"'), 'Raw JSON should be stripped');
  assert.ok(!parsed.displayText.includes('[K:pci-vault'), 'Raw [K:...] citation token should be stripped');

  // Multi-ID citations and bold-wrapped pattern references clean up grammatically without empty ****
  const polished = coBuild.sanitizeChatDisplayText(
    'Following pattern **[K:realtime-collaborative-crdt-multiplayer]**, event processing stays reliable [K:realtime-collaborative-crdt-multiplayer, K:durable-publication].',
  );
  assert.ok(!polished.includes('[K:'), 'Multi-ID [K:...] must be stripped');
  assert.ok(!polished.includes('****'), 'Must not leave empty bold markers');
  assert.ok(
    polished.includes('pattern **Realtime Collaborative CRDT Multiplayer**'),
    `Expected humanized pattern name, got: ${polished}`,
  );
  assert.ok(polished.endsWith('event processing stays reliable.'), `Got: ${polished}`);

  // Streaming incomplete bare canvas-patch hides raw partial JSON
  const streamingBare = 'Adding load balancer.\n\ncanvas-patch\n{\n  "summary": "Add ALB"';
  const partial = coBuild.extractCanvasPatchFromReply(streamingBare);
  assert.equal(partial.hasPendingPatchFence, true);
  assert.equal(partial.patch, null);
  assert.equal(partial.displayText, 'Adding load balancer.');

  // Fresh canvas handoff flag check
  const storage = createMemoryStorage();
  coBuild.stashPendingChatHandoff(
    storage,
    {
      ownerId: 'u1',
      messages: [],
      appliedPatchIds: {},
      scaleConstraint: null,
      cloudConstraint: null,
      priorityConstraints: [],
      coBuildMode: true,
      forceFreshNewCanvas: true,
    },
    10_000,
  );
  assert.equal(coBuild.hasPendingFreshCanvasHandoff(storage, 11_000), true);
  assert.equal(coBuild.hasPendingFreshCanvasHandoff(storage, 200_000), false);
});

test('extractCanvasPatchFromReply supports multi-node finish patches up to 10 nodes and 20 edges without truncation', () => {
  const nodes = Array.from({ length: 8 }, (_, i) => ({
    name: `Service${i + 1}`,
    displayName: `Service ${i + 1}`,
    type: i === 0 ? 'microservice' : i === 1 ? 'database' : i === 2 ? 'cache' : 'monitor',
  }));
  const connections = Array.from({ length: 14 }, (_, i) => ({
    from: `Service${(i % 7) + 1}`,
    to: `Service${((i + 1) % 7) + 2}`,
    label: `Flow ${i + 1}`,
    connectionType: 'synchronous_call',
  }));
  const reply = `Completed the architecture.\n\`\`\`canvas-patch\n${JSON.stringify({
    summary: 'Complete 300/day ticket booking architecture',
    addNodes: nodes,
    addConnections: connections,
  })}\n\`\`\``;
  const parsed = coBuild.extractCanvasPatchFromReply(reply);
  assert.ok(parsed.patch);
  assert.equal(parsed.patch.addNodes.length, 8);
  assert.equal(parsed.patch.addConnections.length, 14);
});
