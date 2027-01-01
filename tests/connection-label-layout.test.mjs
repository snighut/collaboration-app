import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeConnectionLabelLayouts,
  computeConnectionSeparation,
  getCurvedControlGeometry,
  getOrthogonalPoints,
  polylineToSvgPath,
  sampleConnectionPath,
  wrapConnectionLabel,
} from '../lib/connectionLabelLayout.ts';
import { canvasReducer } from '../lib/canvasReducer.ts';

test('wrapConnectionLabel wraps multi-word labels onto 2 clean lines without mid-word chop', () => {
  const wrapped = wrapConnectionLabel('Validate JWT and DRM license');
  assert.equal(wrapped.lines.length, 2);
  assert.equal(wrapped.text, 'Validate JWT and DRM\nlicense');
  assert.ok(!wrapped.text.includes('…'), '28-char phrase should fit cleanly across 2 lines');

  const stepped = wrapConnectionLabel('Store metrics', { stepNum: 2 });
  assert.equal(stepped.text, '2. Store metrics');

  const longExpanded = wrapConnectionLabel(
    'Publish QoS playback telemetry event with idempotency key and retry metadata',
    { expanded: true },
  );
  assert.ok(longExpanded.text.includes('idempotency key'));
  assert.ok(longExpanded.lines.length >= 2);
});

test('sampleConnectionPath places curved right-to-right arc labels on the actual bowed curve', () => {
  const { point } = sampleConnectionPath(
    'curved',
    { x: 500, y: 100 },
    { x: 500, y: 500 },
    'right',
    'right',
    0.5,
  );
  // Straight chord midpoint would be x=500; actual bowed cubic curve bows well to the right of x=500
  assert.ok(point.x > 580, `Expected bowed curve x > 580, got ${point.x}`);
  assert.ok(Math.abs(point.y - 300) < 2, `Expected curve midpoint y ≈ 300, got ${point.y}`);
});

test('computeConnectionLabelLayouts separates crossing edge labels and avoids covering nodes', () => {
  const objects = [
    { name: 'A', type: 'microservice', x: 0, y: 200, width: 100, height: 80, zIndex: 1 },
    { name: 'B', type: 'database', x: 300, y: 200, width: 100, height: 80, zIndex: 1 },
    { name: 'C', type: 'microservice', x: 150, y: 0, width: 100, height: 80, zIndex: 1 },
    { name: 'D', type: 'database', x: 150, y: 400, width: 100, height: 80, zIndex: 1 },
  ];

  // Two unrelated edges whose straight midpoints both land at exact (200, 240)
  const inputs = [
    {
      index: 0,
      fromName: 'A',
      toName: 'B',
      fromPos: { x: 100, y: 240 },
      toPos: { x: 300, y: 240 },
      fromPoint: 'right',
      toPoint: 'left',
      linePattern: 'straight',
      label: 'Store metrics',
      isExpanded: false,
    },
    {
      index: 1,
      fromName: 'C',
      toName: 'D',
      fromPos: { x: 200, y: 80 },
      toPos: { x: 200, y: 400 },
      fromPoint: 'bottom',
      toPoint: 'top',
      linePattern: 'straight',
      label: 'Route failed job for triage',
      isExpanded: false,
    },
  ];

  const layouts = computeConnectionLabelLayouts(inputs, objects, []);
  const l0 = layouts.get(0);
  const l1 = layouts.get(1);
  assert.ok(l0 && l1);

  const overlapX =
    Math.min(l0.x + l0.width / 2, l1.x + l1.width / 2) -
    Math.max(l0.x - l0.width / 2, l1.x - l1.width / 2);
  const overlapY =
    Math.min(l0.y + l0.height / 2, l1.y + l1.height / 2) -
    Math.max(l0.y - l0.height / 2, l1.y - l1.height / 2);
  assert.ok(
    overlapX <= 0 || overlapY <= 0,
    `Expected zero label overlap, got overlap (${overlapX.toFixed(1)} x ${overlapY.toFixed(1)})`,
  );
});

test('canvasReducer UPDATE_CONNECTION supports index-based renames and empty/duplicate labels safely', () => {
  const initial = {
    name: 'Test',
    description: '',
    thumbnail: null,
    objects: [],
    connections: [
      { name: '', from: 'A', to: 'B', fromPoint: 'right', toPoint: 'left' },
      { name: '', from: 'B', to: 'C', fromPoint: 'right', toPoint: 'left' },
    ],
    designGroups: [],
    x: 0,
    y: 0,
  };

  const afterRename = canvasReducer(initial, {
    type: 'UPDATE_CONNECTION',
    index: 1,
    updates: { name: 'gRPC query' },
  });
  assert.equal(afterRename.connections[0].name, '');
  assert.equal(afterRename.connections[1].name, 'gRPC query');

  const afterReverse = canvasReducer(afterRename, {
    type: 'UPDATE_CONNECTION',
    index: 1,
    updates: { from: 'C', to: 'B', fromPoint: 'left', toPoint: 'right' },
  });
  assert.equal(afterReverse.connections[1].from, 'C');
  assert.equal(afterReverse.connections[1].to, 'B');
  assert.equal(afterReverse.connections[1].name, 'gRPC query');
});

test('computeConnectionSeparation bows bidirectional A <-> B loops into distinct top/bottom arcs with spread ports', () => {
  const sep = computeConnectionSeparation([
    {
      index: 0,
      fromName: 'Client',
      toName: 'MatchServer',
      fromPoint: 'right',
      toPoint: 'left',
      fromCenter: { x: 100, y: 200 },
      toCenter: { x: 400, y: 200 },
      fromSize: { width: 100, height: 80 },
      toSize: { width: 100, height: 80 },
    },
    {
      index: 1,
      fromName: 'MatchServer',
      toName: 'Client',
      fromPoint: 'left',
      toPoint: 'right',
      fromCenter: { x: 400, y: 200 },
      toCenter: { x: 100, y: 200 },
      fromSize: { width: 100, height: 80 },
      toSize: { width: 100, height: 80 },
    },
  ]);

  const s0 = sep.get(0);
  const s1 = sep.get(1);
  assert.ok(s0 && s1);
  assert.equal(s0.isBidirectionalLoop, true);
  assert.equal(s1.isBidirectionalLoop, true);
  // Opposite vertical bowing in world coordinates (one above, one below)
  assert.ok(s0.curveOffset.y < -25, `Expected top arc curveOffset.y < -25, got ${s0.curveOffset.y}`);
  assert.ok(s1.curveOffset.y > 25, `Expected bottom arc curveOffset.y > 25, got ${s1.curveOffset.y}`);
  // Ports spread top-to-top and bottom-to-bottom without crossing
  assert.ok(s0.fromPortOffset.y < 0 && s0.toPortOffset.y < 0);
  assert.ok(s1.fromPortOffset.y > 0 && s1.toPortOffset.y > 0);

  // Sampled midpoints on the bowed curves must be clearly separated
  const p0 = sampleConnectionPath(
    'curved',
    { x: 150, y: 200 + s0.fromPortOffset.y },
    { x: 350, y: 200 + s0.toPortOffset.y },
    'right',
    'left',
    0.5,
    s0.curveOffset,
  ).point;
  const p1 = sampleConnectionPath(
    'curved',
    { x: 350, y: 200 + s1.fromPortOffset.y },
    { x: 150, y: 200 + s1.toPortOffset.y },
    'left',
    'right',
    0.5,
    s1.curveOffset,
  ).point;
  assert.ok(p1.y - p0.y > 50, `Expected >50px loop arc separation, got ${(p1.y - p0.y).toFixed(1)}px`);

  // Orthogonal mode also splits tight horizontal loops onto distinct upper/lower rails
  const o0 = getOrthogonalPoints(
    150,
    200 + s0.fromPortOffset.y,
    350,
    200 + s0.toPortOffset.y,
    'right',
    'left',
    s0.railOffset,
  );
  const o1 = getOrthogonalPoints(
    350,
    200 + s1.fromPortOffset.y,
    150,
    200 + s1.toPortOffset.y,
    'left',
    'right',
    s1.railOffset,
  );
  assert.ok(o0.some((pt) => pt.y < 185), 'Expected upper orthogonal rail for forward edge');
  assert.ok(o1.some((pt) => pt.y > 215), 'Expected lower orthogonal rail for return edge');
});

test('computeConnectionSeparation spreads parallel same-direction edges into separate ports and lanes', () => {
  const sep = computeConnectionSeparation([
    {
      index: 0,
      fromName: 'APIGateway',
      toName: 'LedgerService',
      fromPoint: 'right',
      toPoint: 'left',
      fromCenter: { x: 200, y: 200 },
      toCenter: { x: 500, y: 320 },
      fromSize: { width: 100, height: 80 },
      toSize: { width: 100, height: 80 },
    },
    {
      index: 1,
      fromName: 'APIGateway',
      toName: 'LedgerService',
      fromPoint: 'right',
      toPoint: 'left',
      fromCenter: { x: 200, y: 200 },
      toCenter: { x: 500, y: 320 },
      fromSize: { width: 100, height: 80 },
      toSize: { width: 100, height: 80 },
    },
  ]);

  const s0 = sep.get(0);
  const s1 = sep.get(1);
  assert.ok(s0 && s1);
  assert.equal(s0.isBidirectionalLoop, false);
  assert.notEqual(s0.fromPortOffset.y, s1.fromPortOffset.y);
  assert.notEqual(s0.toPortOffset.y, s1.toPortOffset.y);
  assert.ok(
    Math.hypot(s0.curveOffset.x - s1.curveOffset.x, s0.curveOffset.y - s1.curveOffset.y) > 40,
    'Expected distinct curve bow vectors for parallel edges',
  );
});

test('getCurvedControlGeometry prevents backward paperclip kinks on close horizontal nodes and polylineToSvgPath rounds 90-deg bends', () => {
  // Close horizontal gap (dx=50) with steep vertical drop (dy=180)
  const geom = getCurvedControlGeometry(200, 100, 250, 280, 'right', 'left');
  assert.ok(geom.c1.x <= 250, `Expected c1.x <= target x (250), got ${geom.c1.x}`);
  assert.ok(geom.c2.x >= 200, `Expected c2.x >= source x (200), got ${geom.c2.x}`);

  const rounded = polylineToSvgPath([
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
  ]);
  assert.ok(rounded.includes('Q 100 0'), `Expected quadratic rounded corner at (100, 0), got: ${rounded}`);
});

test('getOrthogonalPoints detours long-span horizontal edges around intervening obstacle boxes', () => {
  const obstacles = [
    { x1: 260, y1: 140, x2: 400, y2: 260 },
  ];
  const pts = getOrthogonalPoints(100, 200, 600, 200, 'right', 'left', 0, obstacles);
  // Path must detour outside [140, 260] so it does not slice through the blocking box
  assert.ok(pts.length >= 6, `Expected detoured 6-point corridor, got ${pts.length} points`);
  const midCorridorY = pts[2].y;
  assert.ok(
    midCorridorY < 140 || midCorridorY > 260,
    `Expected detour corridor outside [140..260], got y=${midCorridorY}`,
  );
});
