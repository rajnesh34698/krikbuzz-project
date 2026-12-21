import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setup, connect } from './helpers.js';
import { createUser } from '../server/auth.js';
import { createApplication } from '../server/app.js';
import { AIService } from '../server/ai.js';

test('health, signup/login, server roles, session revocation and validation', async t => {
  const { request, signup, service } = await setup(t);
  assert.deepEqual((await request('/api/health')).data, { status: 'ok' });
  const fan = await signup(); assert.ok(fan.token); assert.equal(fan.user.role, 'fan');
  const row = service.db.prepare('SELECT * FROM users').get();
  assert.ok(!row.password_hash.includes('A-secure-password-42')); assert.ok(row.password_hash.includes(':'));
  assert.equal((await signup()).error, 'This email is already registered.');
  assert.equal((await request('/api/auth/signup', { email: 'admin@example.test', name: 'Pretend Admin', password: 'A-secure-password-42', role: 'admin' })).data.user.role, 'fan');
  assert.equal((await request('/api/auth/login', { email: 'fan@example.test', password: 'bad' })).status, 401);
  const login = await request('/api/auth/login', { email: 'FAN@example.test', password: 'A-secure-password-42' });
  assert.equal(login.status, 200); assert.equal(login.data.user.id, fan.user.id);
  assert.equal((await request('/api/matches/demo/simulate', {}, fan.token)).status, 403);
  assert.equal((await request('/api/matches/demo/simulate', {})).status, 401);
  await createUser(service.db, { email: 'real-admin@example.test', name: 'Real Admin', password: 'A-secure-password-42' }, 'admin');
  const admin = (await request('/api/auth/login', { email: 'real-admin@example.test', password: 'A-secure-password-42' })).data;
  assert.equal((await request('/api/matches/demo/simulate', { runs: 4 }, admin.token)).data.ball.runs, 4);
  assert.equal((await request('/api/matches/demo/simulate', { runs: 99 }, admin.token)).status, 400);
  assert.equal((await request('/api/matches/missing/balls')).status, 404);
  assert.equal((await request('/api/matches/demo/balls?since=-1')).status, 400);
  assert.equal((await request('/api/matches/demo/balls?since=Infinity')).status, 400);
  assert.equal((await request('/api/auth/logout', {}, fan.token)).status, 200);
  assert.equal((await request('/api/auth/me', undefined, fan.token)).status, 401);
});

test('prediction uniqueness, lock on first delivery, settlement and live leaderboard', async t => {
  const { service, request, signup, wsBase } = await setup(t);
  const fans = await Promise.all([signup('a@example.test', 'Correct Fan'), signup('b@example.test', 'Adjacent Fan'), signup('c@example.test', 'Wrong Fan')]);
  const ws = connect(`${wsBase}/ws?matchId=demo&since=0`); await ws.waitFor(ms => ms.some(m => m.type === 'ready'));
  for (let i = 0; i < fans.length; i++) assert.equal((await request('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: ['11+','6-10','0-5'][i] }, fans[i].token)).status, 201);
  assert.equal((await request('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: '0-5' }, fans[0].token)).status, 409);
  assert.equal((await request('/api/matches/demo/predictions', { innings: 1, over: 4, bucket: '0-5' }, fans[0].token)).status, 409);
  service.deliverNow({ runs: 0, extra: 'wide' });
  const other = await signup('d@example.test');
  assert.equal((await request('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: '11+' }, other.token)).status, 409);
  assert.equal((await request('/api/matches/demo/predictions', { innings: 1, over: 2, bucket: '0-5' }, other.token)).status, 201);
  for (let i = 0; i < 6; i++) service.deliverNow({ runs: 2 });
  const list = (await request('/api/matches/demo/leaderboard')).data.leaderboard;
  assert.deepEqual(list.slice(0, 3).map(r => r.points), [10,3,0]);
  assert.equal(list[0].correct, 1);
  await ws.waitFor(ms => ms.some(m => m.type === 'leaderboard'));
  assert.equal((await request('/api/matches/demo/predictions', { innings: 1, over: 2, bucket: '0-5', game: 99 }, fans[0].token)).status, 409);
  ws.socket.close();
});

test('prediction race accepts exactly one submission and partial chase settles', async t => {
  const { service, request, signup } = await setup(t, { maxOvers: 1 });
  const fan = await signup();
  const results = await Promise.all(Array.from({ length: 10 }, () => request('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: '0-5' }, fan.token)));
  assert.equal(results.filter(r => r.status === 201).length, 1);
  for (let i = 0; i < 6; i++) service.deliverNow({ runs: 0 });
  assert.equal((await request('/api/matches/demo/predictions', { innings: 2, over: 1, bucket: '0-5' }, fan.token)).status, 201);
  service.deliverNow({ runs: 1 });
  const predictions = (await request('/api/matches/demo/predictions', undefined, fan.token)).data.predictions;
  assert.ok(predictions.every(p => p.points === 10));
  assert.equal((await request('/api/matches/demo/summaries')).data.summaries.length, 2);
  service.deliverNow({ runs: 0 });
  assert.equal(service.getState().game, 2);
  assert.equal((await request('/api/matches/demo/predictions', { innings: 1, over: 1, bucket: '0-5' }, fan.token)).status, 409, 'already started in the new game');
});

test('chat broadcasts, blocks abuse, enforces concurrent sliding rate and persists', async t => {
  const { service, request, signup, wsBase } = await setup(t);
  const fan = await signup();
  const ws = connect(`${wsBase}/ws?matchId=demo&since=0`); await ws.waitFor(ms => ms.some(m => m.type === 'ready'));
  assert.equal((await request('/api/matches/demo/chat', { text: 'fuck you' }, fan.token)).status, 422);
  assert.equal((await request('/api/matches/demo/chat', { text: 'f.u.c.k you' }, fan.token)).status, 422);
  assert.equal((await request('/api/matches/demo/chat', { text: ' ' }, fan.token)).status, 400);
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => request('/api/matches/demo/chat', { text: `What a shot! ${i}` }, fan.token)));
  assert.equal(results.filter(r => r.status === 201).length, 5);
  assert.equal(results.filter(r => r.status === 429).length, 3);
  await ws.waitFor(ms => ms.filter(m => m.type === 'chat').length === 5);
  assert.equal((await request('/api/matches/demo/chat')).data.messages.length, 5);
  assert.equal(service.db.prepare('SELECT count(*) AS n FROM chat').get().n, 5);
  ws.socket.close();
});

test('configured AI moderation fails closed instead of publishing unchecked messages', async t => {
  const ai = new AIService({ key: 'test', fetchImpl: async () => { throw new Error('Provider unavailable'); } });
  const { request, signup } = await setup(t, { ai });
  const fan = await signup();
  assert.equal((await request('/api/matches/demo/chat', { text: 'Lovely cricket' }, fan.token)).status, 503);
  assert.equal((await request('/api/matches/demo/chat')).data.messages.length, 0);
});

test('WebSocket replay is strictly ordered before live deliveries; HTTP catch-up matches', async t => {
  const { service, request, wsBase } = await setup(t);
  for (let i = 0; i < 12; i++) service.deliverNow({ runs: i % 3 });
  const first = connect(`${wsBase}/ws?matchId=demo&since=0`); await first.waitFor(ms => ms.some(m => m.type === 'ready'));
  assert.deepEqual(first.messages.filter(m => m.type === 'ball').map(m => m.seq), Array.from({ length: 12 }, (_, i) => i + 1));
  first.socket.terminate();
  for (let i = 0; i < 7; i++) service.deliverNow({ runs: 0 });
  const reconnected = connect(`${wsBase}/ws?matchId=demo&since=12`);
  await reconnected.waitFor(ms => ms.some(m => m.type === 'ready'));
  service.deliverNow({ runs: 4 });
  await reconnected.waitFor(ms => ms.some(m => m.type === 'ball' && m.seq === 20));
  const ballMessages = reconnected.messages.filter(m => m.type === 'ball');
  assert.deepEqual(ballMessages.map(m => m.seq), [13,14,15,16,17,18,19,20]);
  const readyAt = reconnected.messages.findIndex(m => m.type === 'ready');
  assert.ok(reconnected.messages.findIndex(m => m.seq === 19 && m.type === 'ball') < readyAt);
  assert.ok(reconnected.messages.findIndex(m => m.seq === 20 && m.type === 'ball') > readyAt);
  assert.deepEqual((await request('/api/matches/demo/balls?since=12')).data.balls.map(b => b.seq), ballMessages.map(b => b.seq));
  reconnected.socket.close();
});

test('50 connected fans each receive every delivery within one second', async t => {
  const { service, wsBase } = await setup(t);
  const clients = Array.from({ length: 50 }, () => connect(`${wsBase}/ws?matchId=demo&since=0`));
  await Promise.all(clients.map(client => client.waitFor(ms => ms.some(m => m.type === 'ready'), 8000)));
  const latencies = [];
  clients.forEach(client => client.socket.on('message', raw => { const m = JSON.parse(raw); if (m.type === 'ball') latencies.push(Date.now() - m.createdAt); }));
  for (let i = 0; i < 10; i++) { service.deliverNow({ runs: i % 3 }); await new Promise(r => setTimeout(r, 15)); }
  await Promise.all(clients.map(client => client.waitFor(ms => ms.filter(m => m.type === 'ball').length === 10)));
  for (const client of clients) assert.deepEqual(client.messages.filter(m => m.type === 'ball').map(m => m.seq), [1,2,3,4,5,6,7,8,9,10]);
  assert.equal(latencies.length, 500); assert.ok(Math.max(...latencies) < 1000, `Worst latency: ${Math.max(...latencies)}ms`);
  t.diagnostic(`50 clients × 10 balls: 500/500 delivered; max local latency ${Math.max(...latencies)}ms`);
  clients.forEach(client => client.socket.close());
});

test('always-live simulator produces a delivery within three seconds', async t => {
  const { wsBase } = await setup(t, { simulatorEnabled: true, ballIntervalMs: 100 });
  const client = connect(`${wsBase}/ws?matchId=demo&since=0`);
  await client.waitFor(ms => ms.filter(m => m.type === 'ball').length >= 3);
  const balls = client.messages.filter(m => m.type === 'ball');
  assert.ok(balls.slice(1).every((b, i) => b.createdAt - balls[i].createdAt <= 3000));
  client.socket.close();
});

test('SQLite restart retains score, sessions, predictions, chat and delivery cursor', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'krikbuzz-test-'));
  const databasePath = join(dir, 'test.sqlite');
  let service = await createApplication({ databasePath, simulatorEnabled: false });
  const user = await createUser(service.db, { email: 'persistent@example.test', name: 'Persistent Fan', password: 'A-secure-password-42' });
  const address = await service.listen(0);
  const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email, password: 'A-secure-password-42' }) });
  const { token } = await response.json();
  for (let i = 0; i < 8; i++) service.deliverNow({ runs: 1 });
  const oldScore = structuredClone(service.getState()); await service.close();
  service = await createApplication({ databasePath, simulatorEnabled: false });
  t.after(async () => { await service.close(); rmSync(dir, { recursive: true, force: true }); });
  assert.deepEqual(service.getState(), oldScore);
  const address2 = await service.listen(0);
  const me = await fetch(`http://127.0.0.1:${address2.port}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  assert.equal(me.status, 200); assert.equal((await me.json()).user.id, user.id);
  assert.equal(service.deliverNow({ runs: 1 }).seq, 9);
});
