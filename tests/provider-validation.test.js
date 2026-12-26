import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { AIService } from '../server/ai.js';
import { validateProvider } from '../scripts/validate-provider.js';

async function provider(t, overrides = {}) {
  const calls = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body);
    const data = JSON.parse(payload.messages[1].content);
    const kind = data.options ? 'commentary' : data.highlights ? 'summary' : data.facts ? 'ask' : 'moderate';
    calls.push({ path: req.url, authorization: req.headers.authorization, payload, kind });
    const output = Object.hasOwn(overrides, kind) ? overrides[kind] : {
      commentary: { index: 1 }, summary: { order: [2, 0, 1] }, ask: { factId: 'top_scorer' },
      moderate: { allowed: !data.text?.includes('worthless') },
    }[kind];
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(output) } }] }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const ai = new AIService({ key: 'isolated-test-key', baseUrl: `http://127.0.0.1:${server.address().port}/v1`, model: 'fixture-model',
    requestsPerMinute: 10, backgroundRequestsPerMinute: 7 });
  t.after(() => ai.close());
  return { ai, calls };
}

test('provider validation exercises the HTTP integration and checks stored results', async t => {
  const { ai, calls } = await provider(t);
  const result = await validateProvider(ai);
  assert.equal(result.passed, true);
  assert.equal(result.checks.length, 6);
  assert.ok(result.checks.every(check => check.passed));
  assert.equal(calls.length, 10);
  assert.deepEqual(calls.reduce((counts, call) => ({ ...counts, [call.kind]: (counts[call.kind] || 0) + 1 }), {}),
    { commentary: 6, summary: 1, ask: 1, moderate: 2 });
  for (const call of calls) {
    assert.equal(call.path, '/v1/chat/completions');
    assert.equal(call.authorization, 'Bearer isolated-test-key');
    assert.equal(call.payload.model, 'fixture-model');
    assert.deepEqual(call.payload.response_format, { type: 'json_object' });
  }
  assert.equal(ai.closed, true, 'isolated application is closed after validation');
});

test('provider validation fails when fallback output hides invalid provider selections', async t => {
  for (const [kind, output, failedCheck] of [
    ['commentary', { index: 999 }, 0],
    ['summary', { order: [0, 0, 2] }, 1],
    ['ask', { factId: 'invented' }, 2],
    ['ask', { factId: 'score' }, 2],
    ['moderate', { allowed: true }, 4],
    ['moderate', { allowed: 'yes' }, 3],
  ]) {
    await t.test(`${kind}: ${JSON.stringify(output)}`, async subtest => {
      const { ai } = await provider(subtest, { [kind]: output });
      const result = await validateProvider(ai);
      assert.equal(result.passed, false);
      assert.equal(result.checks[failedCheck].passed, false);
      assert.equal(result.checks.length, 6, 'later checks still run after a failure');
      assert.equal(ai.closed, true);
    });
  }
});

test('provider validation requires configuration without making calls', async () => {
  let called = false;
  const ai = new AIService({ fetchImpl: async () => { called = true; } });
  await assert.rejects(validateProvider(ai), /Set LLM_API_KEY/);
  assert.equal(called, false);
  ai.close();
});
