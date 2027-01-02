import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const source = fs.readFileSync(
  path.resolve(process.cwd(), 'lib/supabaseClient.ts'),
  'utf8',
);

// Extract and test inProcessAuthLock without instantiating a real Supabase client
const lockFnSource = source
  .replace(/import\s+\{[^}]+\}\s+from\s+'@supabase\/supabase-js';?/, '')
  .replace(/const supabaseUrl[\s\S]*?throw new Error\([^)]+\)\s*\}/, '')
  .replace(/export const supabase[\s\S]*$/, '');

const transpiled = ts.transpileModule(lockFnSource, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
});
const modUrl = `data:text/javascript;base64,${Buffer.from(transpiled.outputText, 'utf8').toString('base64')}`;
const { inProcessAuthLock } = await import(modUrl);

test('inProcessAuthLock serializes concurrent calls per key and releases on error', async () => {
  const events = [];

  const p1 = inProcessAuthLock('lock:auth', 5000, async () => {
    events.push('p1:start');
    await new Promise((r) => setTimeout(r, 25));
    events.push('p1:end');
    return 'one';
  });

  const p2 = inProcessAuthLock('lock:auth', 5000, async () => {
    events.push('p2:start');
    throw new Error('boom');
  });

  const p3 = inProcessAuthLock('lock:auth', 5000, async () => {
    events.push('p3:start');
    return 'three';
  });

  assert.equal(await p1, 'one');
  await assert.rejects(() => p2, /boom/);
  assert.equal(await p3, 'three');
  assert.deepEqual(events, ['p1:start', 'p1:end', 'p2:start', 'p3:start']);
});

test('supabaseClient configures persistSession, autoRefreshToken, and inProcessAuthLock', () => {
  assert.match(source, /persistSession:\s*true/);
  assert.match(source, /autoRefreshToken:\s*true/);
  assert.match(source, /lock:\s*inProcessAuthLock/);
});
