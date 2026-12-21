import { WebSocket } from 'ws';
import { createApplication } from '../server/app.js';

export async function setup(t, options = {}) {
  const service = await createApplication({ databasePath: ':memory:', simulatorEnabled: false, ...options });
  const address = await service.listen(0);
  t.after(() => service.close());
  const base = `http://127.0.0.1:${address.port}`;
  async function request(path, body, token) {
    const response = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  }
  async function signup(email = 'fan@example.test', name = 'Test Fan') {
    const result = await request('/api/auth/signup', { email, password: 'A-secure-password-42', name });
    return result.data;
  }
  return { service, base, wsBase: base.replace('http:', 'ws:'), request, signup };
}

export function connect(url) {
  const socket = new WebSocket(url);
  const messages = [];
  let error;
  socket.on('message', raw => messages.push(JSON.parse(raw)));
  socket.on('error', e => { error = e; });
  return { socket, messages, async waitFor(predicate, timeout = 3000) {
    const start = Date.now();
    while (!predicate(messages)) {
      if (error) throw error;
      if (Date.now() - start > timeout) throw new Error('Timed out waiting for WebSocket event');
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    return messages;
  } };
}
