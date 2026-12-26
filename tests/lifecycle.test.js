import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { request as httpRequest } from 'node:http';
import { AIService } from '../server/ai.js';
import { createApplication } from '../server/app.js';
import { setup } from './helpers.js';

test('slow moderation retains unique chat reservations beyond ten seconds', { timeout: 5000 }, async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const pending = [];
  const ai = new AIService();
  ai.moderate = () => new Promise(resolve => pending.push(resolve));
  const { request, signup } = await setup(t, { ai });
  const fan = await signup();
  const submissions = Array.from({ length: 5 }, (_, i) => request('/api/matches/demo/chat', { text: `Message ${i}` }, fan.token));
  while (pending.length < 5) await nextTurn();
  now += 11000;
  assert.equal((await request('/api/matches/demo/chat', { text: 'Too many' }, fan.token)).status, 429);
  pending.shift()({ allowed: false, source: 'local' });
  assert.equal((await submissions[0]).status, 422);
  const replacement = request('/api/matches/demo/chat', { text: 'New slot' }, fan.token);
  while (pending.length < 5) await nextTurn();
  for (const resolve of pending) resolve({ allowed: true, source: 'local' });
  const results = await Promise.all([...submissions.slice(1), replacement]);
  assert.ok(results.every(result => result.status === 201));
  assert.equal((await request('/api/matches/demo/chat', { text: 'Still full' }, fan.token)).status, 429);
  assert.equal((await request('/api/matches/demo/chat')).data.messages.length, 5);
});

test('shutdown prevents pending moderation from publishing after database closure', { timeout: 5000 }, async t => {
  let release;
  const ai = new AIService();
  ai.moderate = () => new Promise(resolve => { release = resolve; });
  const { service, request, signup } = await setup(t, { ai });
  const fan = await signup();
  const response = request('/api/matches/demo/chat', { text: 'Pending' }, fan.token).catch(() => null);
  while (!release) await nextTurn();
  const errors = t.mock.method(console, 'error', () => {});
  await Promise.all([service.close(), service.close()]);
  release({ allowed: true, source: 'local' });
  await response;
  await nextTurn();
  assert.ok(errors.mock.calls.every(call => !String(call.arguments[0]).includes('database is not open')));
  assert.throws(() => service.deliverNow({ runs: 4 }), /shutting down/);
});

test('occupied port rejects startup and the unbound application closes safely', async t => {
  const first = await setup(t);
  const second = await createApplication({ databasePath: ':memory:', simulatorEnabled: false, ai: new AIService() });
  t.after(() => second.close());
  await assert.rejects(second.listen(first.service.server.address().port), { code: 'EADDRINUSE' });
  await second.close();
  await assert.rejects(second.listen(0), /closed/);
});

test('malformed WebSocket URL is rejected without interrupting the server', async t => {
  const { base, request } = await setup(t);
  const url = new URL(base);
  const status = await new Promise((resolve, reject) => {
    const req = httpRequest({ hostname: url.hostname, port: url.port, path: '//[',
      headers: { Connection: 'Upgrade', Upgrade: 'websocket' } }, response => {
      response.resume(); resolve(response.statusCode);
    });
    req.on('error', reject); req.end();
  });
  assert.equal(status, 400);
  assert.equal((await request('/api/health')).status, 200);
});
