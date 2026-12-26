import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { createApplication } from '../server/app.js';
import { AIService } from '../server/ai.js';

let service; const sockets = [];
try {
  const target = process.env.RECONNECT_TEST_URL || process.env.LOAD_TEST_URL;
  if (!target) service = await createApplication({ databasePath: ':memory:', simulatorEnabled: true, ballIntervalMs: 2500, ai: new AIService() });
  const address = service && await service.listen(0);
  const url = new URL(target || `http://127.0.0.1:${address.port}`);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Use an HTTP(S) origin without credentials.');
  const base = url.origin;
  async function read(path) {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`API returned ${response.status}`);
    return response.json();
  }
  async function waitFor(check, connection) {
    const deadline = Date.now() + 20000;
    while (!check()) {
      if (connection.error) throw connection.error;
      if (Date.now() > deadline) throw new Error('Timed out waiting for live or replayed deliveries. Enable the simulator.');
      await delay(20);
    }
  }
  function connect(since) {
    const socket = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=demo&since=${since}`);
    sockets.push(socket);
    const connection = { socket, cursor: since, balls: [], ready: null, replay: null, error: null };
    socket.on('error', () => { connection.error = new Error('WebSocket connection failed.'); });
    socket.on('message', raw => {
      try {
        const event = JSON.parse(raw);
        if (event.type === 'replay_start') connection.replay = event;
        if (event.type === 'ball') {
          assert.equal(event.seq, connection.cursor + 1, 'Delivery is missing, duplicated or out of order');
          connection.cursor = event.seq; connection.balls.push(event);
        }
        if (event.type === 'ready') {
          assert.equal(event.seq, connection.cursor, 'Replay did not reach the ready cursor');
          connection.ready = event;
        }
      } catch { connection.error = new Error('WebSocket replay/sequence validation failed.'); }
    });
    return connection;
  }
  const baseline = (await read('/api/matches/demo')).match.seq;
  const first = connect(baseline);
  await waitFor(() => first.ready && first.cursor >= baseline + 2, first);
  const disconnectedAt = first.cursor;
  await new Promise(resolveClose => { first.socket.once('close', resolveClose); first.socket.close(); });
  await delay(6500); // At least two default-cadence deliveries while disconnected.
  const second = connect(disconnectedAt);
  await waitFor(() => second.ready && second.cursor >= second.ready.seq + 2, second);
  assert.equal(second.replay.since, disconnectedAt);
  assert.ok(second.ready.seq >= disconnectedAt + 2, 'No missed deliveries were replayed');
  const through = second.cursor;
  const stored = (await read(`/api/matches/demo/balls?since=${baseline}`)).balls.filter(ball => ball.seq <= through);
  const received = [...first.balls, ...second.balls].filter(ball => ball.seq <= through);
  assert.deepEqual(received.map(ball => [ball.seq, ball.runs, ball.wicket, ball.score]), stored.map(ball => [ball.seq, ball.runs, ball.wicket, ball.score]));
  console.log(JSON.stringify({ target: base, passed: true, from: baseline, through,
    replayed: second.ready.seq - disconnectedAt, received: received.length, gaps: 0, duplicates: 0,
    scope: target ? 'Public/remote endpoint' : 'Isolated local server' }, null, 2));
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { sockets.forEach(socket => socket.terminate()); if (service) await service.close(); }
