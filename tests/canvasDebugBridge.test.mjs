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

const nodeInspectorUrl = loadTsModule('lib/nodeInspector.ts');
const archAnalysisUrl = loadTsModule('lib/architectureAnalysis.ts', {
  "'./nodeInspector'": JSON.stringify(nodeInspectorUrl),
});
const debugTraceUrl = loadTsModule('lib/canvasDebugTrace.ts');
const debugBridgeUrl = loadTsModule('lib/canvasDebugBridge.ts', {
  "'./architectureAnalysis'": JSON.stringify(archAnalysisUrl),
  "'./canvasDebugTrace'": JSON.stringify(debugTraceUrl),
});

const bridgeMod = await import(debugBridgeUrl);

test('analyzeCanvasGeometry detects node overlaps, orphan nodes, broken edges, and off-screen nodes', () => {
  const objects = [
    { name: 'Gateway', type: 'api-gateway', x: 100, y: 100, width: 120, height: 80, zIndex: 1 },
    { name: 'ServiceA', type: 'microservice', x: 160, y: 120, width: 120, height: 80, zIndex: 2 }, // overlaps Gateway
    { name: 'OrphanDB', type: 'database', x: 2400, y: 100, width: 120, height: 80, zIndex: 3 }, // orphan & off-screen
  ];
  const connections = [
    { from: 'Gateway', to: 'ServiceA', name: 'REST' },
    { from: 'ServiceA', to: 'GhostCache', name: 'Missing target' },
  ];
  const groups = [
    { id: 'grp-1', name: 'Core', displayName: 'Core', uidata: { x: 80, y: 80, width: 260, height: 160 } },
  ];

  const audit = bridgeMod.analyzeCanvasGeometry(objects, connections, groups, {
    width: 1200,
    height: 800,
    x: 0,
    y: 0,
    scale: 1,
  });

  assert.equal(audit.summary.archNodeCount, 3);
  assert.equal(audit.summary.overlapCount, 1);
  assert.equal(audit.nodeOverlaps[0].a, 'Gateway');
  assert.equal(audit.nodeOverlaps[0].b, 'ServiceA');
  assert.equal(audit.nodeOverlaps[0].overlapAreaPx, 60 * 60);
  assert.deepEqual(audit.orphanNodes, ['OrphanDB']);
  assert.equal(audit.brokenConnections.length, 1);
  assert.equal(audit.brokenConnections[0].missingTo, true);
  assert.deepEqual(audit.outOfViewportNodes, ['OrphanDB']);
  assert.equal(audit.groupContainment[0].nodeCount, 2);
});

test('recordCanvasDebugEvent caps ring buffer at 40 and redacts credential-like substrings', () => {
  bridgeMod.clearCanvasDebugEvents();

  for (let i = 0; i < 45; i++) {
    bridgeMod.recordCanvasDebugEvent({
      source: 'generation',
      phase: `phase-${i}`,
      detail: i === 44 ? 'Bearer supersecrettoken1234567890 ok' : `step ${i}`,
      durationMs: i * 10,
    });
  }

  const all = bridgeMod.getCanvasDebugEvents();
  assert.equal(all.length, 40);
  assert.equal(all[0].phase, 'phase-5');
  assert.equal(all[39].phase, 'phase-44');
  assert.equal(all[39].detail.includes('supersecrettoken'), false);
  assert.equal(all[39].detail.includes('[REDACTED]'), true);
});

test('registerCanvasDebugBridge registers tools on navigator.modelContext and window.__CANVAS_DEBUG__ and unregisters cleanly', async () => {
  const registered = new Map();
  const mockModelContext = {
    registerTool: (tool) => registered.set(tool.name, tool),
    unregisterTool: (name) => registered.delete(name),
  };
  const mockWindow = {};

  let selectedFlow = null;
  let inspectedNode = null;
  let fitCalled = false;

  const sampleSnapshot = {
    capturedAt: new Date().toISOString(),
    designId: 'design-123',
    designName: 'Test Arch',
    isReadOnlyShowcase: false,
    dataProvenance: 'server',
    activeFlowId: null,
    activeNodeName: null,
    lineRoutingMode: 'orthogonal',
    labelMode: 'all',
    camera: { width: 1200, height: 800, x: 0, y: 0, scale: 1 },
    geometry: bridgeMod.analyzeCanvasGeometry([], [], [], { width: 1200, height: 800, x: 0, y: 0, scale: 1 }),
    nodes: [],
    connections: [],
    groups: [],
  };

  const { bridge, unregister } = bridgeMod.registerCanvasDebugBridge(
    {
      getDiagnostics: () => sampleSnapshot,
      getLintReport: () => ({ health: { score: 95, findings: [] }, flows: [] }),
      selectFlow: (flowId) => {
        selectedFlow = flowId;
        return { activeFlowId: flowId, matched: true };
      },
      inspectNode: (nodeName) => {
        inspectedNode = nodeName;
        return { inspectedNodeName: nodeName, matched: true };
      },
      fitView: () => {
        fitCalled = true;
        return { ok: true, scale: 1 };
      },
    },
    { windowObj: mockWindow, modelContext: mockModelContext },
  );

  assert.equal(bridge.webMcpAvailable, true);
  assert.equal(bridge.webMcpRegistered, true);
  assert.equal(registered.size, 7);
  assert.equal(mockWindow.__CANVAS_DEBUG__, bridge);

  const diag = await registered.get('canvas_get_diagnostics').execute({});
  assert.equal(diag.designId, 'design-123');

  await bridge.callTool('canvas_select_flow', { flowId: 'flow-1' });
  assert.equal(selectedFlow, 'flow-1');

  await bridge.callTool('canvas_inspect_node', { nodeName: 'Gateway' });
  assert.equal(inspectedNode, 'Gateway');

  await bridge.callTool('canvas_fit_view', {});
  assert.equal(fitCalled, true);

  unregister();
  assert.equal(registered.size, 0);
  assert.equal('__CANVAS_DEBUG__' in mockWindow, false);
});
