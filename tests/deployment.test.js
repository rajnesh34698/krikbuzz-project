import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { setup } from './helpers.js';

test('Render origin permits the assigned site and an explicit override takes priority', { timeout: 10000 }, async t => {
  const saved = { ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS, RENDER_EXTERNAL_URL: process.env.RENDER_EXTERNAL_URL };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  process.env.RENDER_EXTERNAL_URL = 'https://krikbuzz-example.onrender.com';
  delete process.env.ALLOWED_ORIGINS;
  for (const explicit of [false, true]) {
    if (explicit) process.env.ALLOWED_ORIGINS = 'https://cricket.example.test';
    const allowed = explicit ? process.env.ALLOWED_ORIGINS : process.env.RENDER_EXTERNAL_URL;
    const rejected = explicit ? process.env.RENDER_EXTERNAL_URL : 'https://unrelated.example.test';
    const { base, wsBase } = await setup(t);
    assert.equal((await fetch(base + '/api/health', { headers: { Origin: allowed } })).status, 200);
    assert.equal((await fetch(base + '/api/health', { headers: { Origin: rejected } })).status, 403);
    const socket = new WebSocket(wsBase + '/ws?matchId=demo&since=0', { origin: allowed });
    t.after(() => socket.terminate());
    await once(socket, 'open');
    socket.close();
    const denied = new WebSocket(wsBase + '/ws?matchId=demo&since=0', { origin: rejected });
    denied.on('error', () => {});
    t.after(() => denied.terminate());
    const [, response] = await once(denied, 'unexpected-response');
    assert.equal(response.statusCode, 403);
    response.resume(); denied.terminate();
  }
});
