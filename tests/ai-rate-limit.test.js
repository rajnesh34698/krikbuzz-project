import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { AIService, matchFacts } from '../server/ai.js';
import { initialMatch, deliver } from '../server/cricket.js';
import { setup, connect } from './helpers.js';

const completion = output => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(output) } }] }),
  { headers: { 'Content-Type': 'application/json' } });

test('continuous deliveries stay within shared budgets and leave capacity for interactive requests', async () => {
  let now = 0;
  const calls = [];
  const ai = new AIService({ key: 'test-key', now: () => now, fetchImpl: async (_url, options) => {
    const data = JSON.parse(JSON.parse(options.body).messages[1].content);
    calls.push({ at: now, background: Boolean(data.ball) });
    return completion(data.ball ? { index: 0 } : data.facts ? { factId: 'top_scorer' } : { allowed: true });
  } });
  const { state, ball } = deliver(initialMatch(), { runs: 4 });
  for (let step = 0; step < 72; step++) {
    now = step * 2500;
    try { await ai.commentary(ball); }
    catch (error) { assert.equal(error.code, 'AI_THROTTLED'); }
    if (step % 24 === 12 || step % 24 === 16) assert.equal((await ai.moderate('Good cricket from both teams')).source, 'llm');
    if (step % 24 === 18) assert.equal((await ai.ask('Who is the top scorer?', state, ball)).source, 'llm');
  }
  assert.equal(calls.length, 21);
  assert.equal(calls.filter(call => call.background).length, 12);
  for (const call of calls) {
    const window = calls.filter(other => other.at > call.at - 60000 && other.at <= call.at);
    assert.ok(window.length <= 8);
    assert.ok(window.filter(other => other.background).length <= 4);
  }
  ai.close();
});

test('concurrent interactive requests reserve slots before contacting the provider', async () => {
  let calls = 0; let release;
  const pendingResponse = new Promise(resolve => { release = resolve; });
  const ai = new AIService({ key: 'test-key', fetchImpl: async () => { calls++; await pendingResponse; return completion({ allowed: true }); } });
  const pending = Promise.allSettled(Array.from({ length: 12 }, () => ai.moderate('Great match')));
  assert.equal(calls, 8);
  release();
  const results = await pending;
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 8);
  assert.ok(results.filter(result => result.status === 'rejected').every(result => result.reason.code === 'AI_THROTTLED'));
  ai.close();
});

test('background bursts stop at the budget without repeated logs or retained work', { timeout: 2000 }, async t => {
  let calls = 0;
  const warnings = t.mock.method(console, 'warn', () => {});
  const ai = new AIService({ key: 'test-key', fetchImpl: async () => { calls++; return completion({ index: 0 }); } });
  t.after(() => ai.close());
  const ball = deliver(initialMatch(), { runs: 4 }).ball;
  for (let i = 0; i < 30; i++) ai.enqueue(() => ai.commentary(ball));
  while (ai.active || ai.queue.length) await nextTurn();
  assert.equal(calls, 4);
  assert.equal(warnings.mock.callCount(), 0);
  for (let i = 0; i < 100; i++) ai.enqueue(() => ai.commentary(ball));
  assert.equal(ai.queue.length, 0);
  assert.equal(ai.active, 0);
  assert.equal(calls, 4);
});

test('429 cooldown honors Retry-After, suppresses calls and resumes after expiry', async t => {
  const start = Date.UTC(2026, 11, 25);
  for (const [value, expected] of [
    ['2.5', 2500], [new Date(start + 90000).toUTCString(), 90000],
    [undefined, 60000], ['invalid', 60000], ['-1', 60000], ['0', 1000],
  ]) {
    await t.test(String(value), async () => {
      let now = start; let calls = 0;
      const ai = new AIService({ key: 'test-key', now: () => now, fetchImpl: async () => {
        calls++;
        return calls === 1 ? new Response('', { status: 429, headers: value === undefined ? {} : { 'Retry-After': value } })
          : completion({ allowed: true });
      } });
      await assert.rejects(ai.moderate('Hello fans'), error => error.code === 'AI_RATE_LIMITED' && error.retryAfterMs === expected);
      assert.equal(ai.rateLimit.cooldownSeconds, Math.ceil(expected / 1000));
      const { state, ball } = deliver(initialMatch(), { runs: 4 });
      const answer = await ai.ask('Who is the top scorer?', state, ball);
      assert.equal(answer.source, 'local');
      assert.equal(answer.answer, matchFacts(state, ball).top_scorer);
      let queued = false;
      ai.enqueue(() => { queued = true; });
      assert.equal(ai.queue.length, 0);
      assert.equal(queued, false);
      now += expected - 1;
      await assert.rejects(ai.moderate('Hello again'), error => error.code === 'AI_THROTTLED');
      assert.equal(calls, 1);
      now++;
      assert.equal((await ai.moderate('Good cricket')).source, 'llm');
      assert.equal(calls, 2);
      ai.close();
    });
  }
});

test('background limits include summaries, support disabling AI background calls and reject unsafe configuration', async () => {
  let now = 0; let calls = 0;
  const ai = new AIService({ key: 'test-key', now: () => now, requestsPerMinute: 2, backgroundRequestsPerMinute: 1,
    fetchImpl: async () => { calls++; return completion({ order: [0, 1, 2], allowed: true }); } });
  await ai.json('Rank the summary as JSON', {}, { background: true });
  await assert.rejects(ai.json('Another summary as JSON', {}, { background: true }), error => error.code === 'AI_THROTTLED');
  assert.equal((await ai.moderate('Well played')).allowed, true);
  await assert.rejects(ai.moderate('Another message'), error => error.code === 'AI_THROTTLED');
  now = 59999;
  assert.equal(ai.availableIn(), 1);
  now++;
  assert.equal(ai.availableIn(true), 0);
  await ai.json('Rank the summary as JSON', {}, { background: true });
  assert.equal(calls, 3);
  ai.close();
  await assert.rejects(ai.json('After shutdown', {}), /closed/);
  const disabled = new AIService({ key: 'test-key', backgroundRequestsPerMinute: 0 });
  await assert.rejects(disabled.commentary(deliver(initialMatch(), { runs: 4 }).ball), error => error.code === 'AI_THROTTLED');
  disabled.close();
  const defaults = new AIService({ requestsPerMinute: 'invalid', backgroundRequestsPerMinute: -1 });
  assert.equal(defaults.requestsPerMinute, 8); assert.equal(defaults.backgroundRequestsPerMinute, 4);
  defaults.close();
});

test('API cooldown fails chat closed with Retry-After while committed deliveries keep broadcasting', async t => {
  let now = 0; let calls = 0;
  const ai = new AIService({ key: 'test-key', now: () => now, fetchImpl: async () => {
    calls++;
    return calls === 1 ? new Response('', { status: 429, headers: { 'Retry-After': '30' } }) : completion({ allowed: true });
  } });
  const { service, signup, request, base, wsBase } = await setup(t, { ai });
  const fan = await signup();
  const response = await fetch(`${base}/api/matches/demo/chat`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fan.token}` }, body: JSON.stringify({ text: 'Great match' }) });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Retry-After'), '30');
  assert.equal((await request('/api/status')).data.aiRateLimit.cooldownSeconds, 30);
  const ws = connect(`${wsBase}/ws?matchId=demo&since=0`);
  t.after(() => ws.socket.terminate());
  await ws.waitFor(events => events.some(event => event.type === 'ready'));
  for (let i = 0; i < 30; i++) service.deliverNow({ runs: 1 });
  await nextTurn();
  await ws.waitFor(events => events.filter(event => event.type === 'ball').length === 30);
  assert.deepEqual(ws.messages.filter(event => event.type === 'ball').map(ball => ball.seq), Array.from({ length: 30 }, (_, i) => i + 1));
  assert.equal(service.db.prepare('SELECT count(*) AS n FROM balls').get().n, 30);
  assert.ok((await request('/api/matches/demo/balls')).data.balls.every(ball => ball.commentarySource === 'local'));
  const answer = (await request('/api/matches/demo/ask', { question: 'Who is the top scorer?' }, fan.token)).data;
  assert.equal(answer.source, 'local'); assert.equal(answer.asOfSeq, 30);
  assert.equal((await request('/api/matches/demo/chat', { text: 'Another friendly message' }, fan.token)).status, 503);
  assert.equal((await request('/api/matches/demo/chat')).data.messages.length, 0);
  assert.equal(calls, 1, 'no calls during provider cooldown, including chat, Q&A or delivery work');
  now += 30000;
  assert.equal((await request('/api/matches/demo/chat', { text: 'Good bowling' }, fan.token)).status, 201);
  assert.equal(calls, 2);
});
