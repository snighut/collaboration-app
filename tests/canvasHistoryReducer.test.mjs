import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const source = fs.readFileSync(
  path.resolve(process.cwd(), 'lib/canvasReducer.ts'),
  'utf8',
);

const transpiled = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
});

const modUrl = `data:text/javascript;base64,${Buffer.from(transpiled.outputText, 'utf8').toString('base64')}`;
const {
  canvasHistoryReducer,
  canvasHistoryReducerAt,
  createInitialCanvasHistoryState,
  MAX_CANVAS_HISTORY,
} = await import(modUrl);

function makeBaseState() {
  return createInitialCanvasHistoryState({
    name: 'Test Design',
    description: '',
    thumbnail: null,
    objects: [],
    connections: [],
    designGroups: [],
    x: 120,
    y: 40,
  });
}

test('canvasHistoryReducer supports undo/redo across manual edits and Co-Build SET_STATE patches without shifting camera', () => {
  let state = makeBaseState();

  // Add first node
  state = canvasHistoryReducer(state, {
    type: 'ADD_OBJECT',
    payload: { name: 'web', displayName: 'Web App', type: 'web-app', x: 100, y: 100, width: 120, height: 80 },
  });
  assert.equal(state.present.objects.length, 1);
  assert.equal(state.past.length, 1);
  assert.equal(state.future.length, 0);

  // Move node
  state = canvasHistoryReducer(state, {
    type: 'UPDATE_OBJECT',
    name: 'web',
    updates: { x: 260, y: 180 },
  });
  assert.equal(state.present.objects[0].x, 260);
  assert.equal(state.past.length, 2);

  // Pan camera -> must NOT create history entry or clear future
  state = canvasHistoryReducer(state, {
    type: 'UPDATE_STAGE',
    payload: { x: 450, y: -90 },
  });
  assert.equal(state.past.length, 2);
  assert.equal(state.present.x, 450);
  assert.equal(state.present.y, -90);

  // Apply Co-Build batch via SET_STATE(recordHistory: true)
  state = canvasHistoryReducer(state, {
    type: 'SET_STATE',
    recordHistory: true,
    payload: {
      objects: [
        ...state.present.objects,
        { name: 'api', displayName: 'API GW', type: 'api-gateway', x: 520, y: 180, width: 120, height: 80 },
      ],
      connections: [{ name: 'HTTPS', from: 'web', to: 'api' }],
    },
  });
  assert.equal(state.present.objects.length, 2);
  assert.equal(state.past.length, 3);

  // Undo Co-Build batch -> camera stays at (450, -90)
  state = canvasHistoryReducer(state, { type: 'UNDO' });
  assert.equal(state.present.objects.length, 1);
  assert.equal(state.present.connections.length, 0);
  assert.equal(state.present.x, 450);
  assert.equal(state.present.y, -90);
  assert.equal(state.future.length, 1);

  // Pan camera again while redo stack exists -> must NOT clear future
  state = canvasHistoryReducer(state, {
    type: 'UPDATE_STAGE',
    payload: { x: 300, y: 10 },
  });
  assert.equal(state.future.length, 1);

  // Redo Co-Build batch -> restores node+edge and keeps camera at (300, 10)
  state = canvasHistoryReducer(state, { type: 'REDO' });
  assert.equal(state.present.objects.length, 2);
  assert.equal(state.present.connections.length, 1);
  assert.equal(state.present.x, 300);
  assert.equal(state.present.y, 10);
  assert.equal(state.future.length, 0);

  // Undo back through drag and add
  state = canvasHistoryReducer(state, { type: 'UNDO' });
  state = canvasHistoryReducer(state, { type: 'UNDO' });
  assert.equal(state.present.objects[0].x, 100);
  state = canvasHistoryReducer(state, { type: 'UNDO' });
  assert.equal(state.present.objects.length, 0);
  assert.equal(state.past.length, 0);
  assert.equal(state.future.length, 3);
});

test('canvasHistoryReducer ignores non-history metadata SET_STATE, clears on load, and coalesces rapid edits', () => {
  let state = makeBaseState();

  // Initial load clears history
  state = canvasHistoryReducer(state, {
    type: 'SET_STATE',
    clearHistory: true,
    payload: {
      objects: [{ name: 'db', displayName: 'DB', type: 'database', x: 10, y: 20, width: 120, height: 80 }],
      designGroups: [{ id: 'g1', name: 'Tier 1', displayName: 'Tier 1', uidata: { x: 0, y: 0, width: 200, height: 150 } }],
    },
  });
  assert.equal(state.past.length, 0);

  // Typing group name rapidly with coalesceKey creates only 1 undo step
  state = canvasHistoryReducerAt(
    state,
    { type: 'UPDATE_DESIGN_GROUP', id: 'g1', coalesceKey: 'group-name:g1', updates: { displayName: 'Core' } },
    1000,
  );
  state = canvasHistoryReducerAt(
    state,
    { type: 'UPDATE_DESIGN_GROUP', id: 'g1', coalesceKey: 'group-name:g1', updates: { displayName: 'Core API' } },
    1400,
  );
  assert.equal(state.past.length, 1);
  assert.equal(state.present.designGroups[0].displayName, 'Core API');

  // Metadata thumbnail save (no recordHistory) leaves history intact
  state = canvasHistoryReducer(state, {
    type: 'SET_STATE',
    payload: { thumbnail: 'https://cdn.example/thumb.png' },
  });
  assert.equal(state.past.length, 1);
  assert.equal(state.present.thumbnail, 'https://cdn.example/thumb.png');

  // Undo reverts group name to 'Tier 1' while preserving thumbnail
  state = canvasHistoryReducer(state, { type: 'UNDO' });
  assert.equal(state.present.designGroups[0].displayName, 'Tier 1');
  assert.equal(state.present.thumbnail, 'https://cdn.example/thumb.png');
});

test('canvasHistoryReducer caps history at MAX_CANVAS_HISTORY', () => {
  let state = makeBaseState();
  for (let i = 0; i < MAX_CANVAS_HISTORY + 15; i += 1) {
    state = canvasHistoryReducer(state, {
      type: 'ADD_OBJECT',
      payload: { name: `n-${i}`, displayName: `Node ${i}`, type: 'microservice', x: i * 10, y: 10, width: 120, height: 80 },
    });
  }
  assert.equal(state.past.length, MAX_CANVAS_HISTORY);
});
