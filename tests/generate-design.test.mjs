import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

const helperSource = await readFile(new URL('../lib/designGeneration.ts', import.meta.url), 'utf8');
const helperJavascript = ts.transpileModule(helperSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;
const helperUrl = `data:text/javascript;base64,${Buffer.from(helperJavascript).toString('base64')}`;
const source = (await readFile(new URL('../app/actions/chat.ts', import.meta.url), 'utf8'))
  .replace("'../../lib/designGeneration'", JSON.stringify(helperUrl));
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;
const { generateDesign } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`);

test('generateDesign sends only supported request fields', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.match(url, /\/api\/v1\/agent\/generate-design$/);
    assert.deepEqual(JSON.parse(request.body), {
      query: 'Design a small web app',
      options: {
        enableRagContext: false,
        enableValidationLoop: true,
        validationThreshold: 85,
        maxRefinementCycles: 1,
        maxIterations: 4,
      },
    });
    assert.equal(request.headers.Authorization, 'Bearer test-token');
    return new Response(JSON.stringify({ designId: 'test-id', name: 'Test', reasoning: [], metadata: {} }));
  });

  const result = await generateDesign('Design a small web app', 'test-token');
  assert.equal(result.success, true);
  assert.equal(result.data.designId, 'test-id');
});
