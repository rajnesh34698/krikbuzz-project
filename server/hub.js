import { WebSocketServer, WebSocket } from 'ws';
import { readBalls } from './db.js';
import { viewMatch } from './cricket.js';

export function createHub(server, db, getState, origins) {
  const hub = new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false });
  const rooms = new Map();
  function send(socket, data) {
    if (socket.readyState !== WebSocket.OPEN) return;
    // Disconnect slow consumers; their persisted sequence is the resume cursor.
    if (socket.bufferedAmount > 2 * 1024 * 1024) { socket.close(1013, 'Reconnect to catch up'); return; }
    socket.send(typeof data === 'string' ? data : JSON.stringify(data));
  }
  function broadcast(matchId, event) {
    const payload = JSON.stringify(event);
    for (const socket of rooms.get(matchId) || []) send(socket, payload);
  }
  server.on('upgrade', (req, socket, head) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); }
    catch { socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
    if (url.pathname !== '/ws') { socket.destroy(); return; }
    const origin = req.headers.origin;
    if (origin && !origins.has(origin)) { socket.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    const matchId = url.searchParams.get('matchId');
    const sinceString = url.searchParams.get('since') ?? '0';
    const since = Number(sinceString);
    const state = getState(matchId);
    if (!state || !/^\d+$/.test(sinceString) || !Number.isSafeInteger(since) || since > state.seq) {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return;
    }
    hub.handleUpgrade(req, socket, head, ws => {
      ws.on('error', () => {});
      ws.alive = true;
      ws.on('pong', () => { ws.alive = true; });
      // No await here: synchronous DB replay and room join cannot interleave
      // with a simulator commit/broadcast on this process's event loop.
      send(ws, { type: 'replay_start', since, through: state.seq });
      for (const ball of readBalls(db, matchId, since)) send(ws, ball);
      if (!rooms.has(matchId)) rooms.set(matchId, new Set());
      rooms.get(matchId).add(ws);
      send(ws, { type: 'ready', seq: state.seq, match: viewMatch(state), viewers: rooms.get(matchId).size });
      broadcast(matchId, { type: 'viewers', count: rooms.get(matchId).size });
      ws.on('close', () => {
        rooms.get(matchId)?.delete(ws);
        broadcast(matchId, { type: 'viewers', count: rooms.get(matchId)?.size || 0 });
      });
      hub.emit('connection', ws, req);
    });
  });
  const heartbeat = setInterval(() => {
    for (const ws of hub.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false; ws.ping();
    }
  }, 25000);
  heartbeat.unref();
  return { broadcast, count: id => rooms.get(id)?.size || 0,
    close: () => { clearInterval(heartbeat); for (const ws of hub.clients) ws.terminate(); hub.close(); } };
}
