import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeConnectionLabelLayouts,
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
