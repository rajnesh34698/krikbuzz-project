import express from 'express';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openDatabase, transaction, readBalls } from './db.js';
import { createUser, issueSession, publicUser, requireAuth, verifyPassword, hashPassword } from './auth.js';
import { initialMatch, deliver, randomDelivery, viewMatch, buckets, pointsFor } from './cricket.js';
import { AIService, commentaryOptions, inningsSummary } from './ai.js';
import { createHub } from './hub.js';

class HttpError extends Error {
  constructor(status, message, retryAfterMs) { super(message); this.status = status; this.retryAfterMs = retryAfterMs; }
}
const fail = (status, message) => { throw new HttpError(status, message); };
const textField = (body, key, min, max) => {
  const value = body?.[key];
  if (typeof value !== 'string' || value.trim().length < min || value.length > max) fail(400, `${key} must contain ${min}–${max} characters.`);
  return value.trim();
};

export async function createApplication(options = {}) {
  const db = openDatabase(options.databasePath || process.env.DATABASE_PATH || './data/krikbuzz.sqlite');
  const saved = db.prepare('SELECT state FROM matches WHERE id=?').get('demo');
  let state = saved ? JSON.parse(saved.state) : initialMatch(options.maxOvers || 20);
  if (!saved) db.prepare('INSERT INTO matches(id,state) VALUES(?,?)').run('demo', JSON.stringify(state));
  const ai = options.ai || new AIService({ key: process.env.LLM_API_KEY, baseUrl: process.env.LLM_BASE_URL,
    model: process.env.LLM_MODEL, timeout: Number(process.env.LLM_TIMEOUT_MS) || 6000,
    requestsPerMinute: process.env.LLM_REQUESTS_PER_MINUTE, backgroundRequestsPerMinute: process.env.LLM_BACKGROUND_REQUESTS_PER_MINUTE });
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);
  const server = createServer(app);
  let stopping = false;
  let closePromise;
  const origins = new Set(options.origins || (process.env.ALLOWED_ORIGINS || process.env.RENDER_EXTERNAL_URL || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:3001,http://127.0.0.1:3001').split(',').map(s => s.trim()));
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), geolocation=()',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; manifest-src 'self'; object-src 'none'; frame-ancestors 'none'" });
    if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
    const origin = req.headers.origin;
    if (origin && !origins.has(origin)) return res.status(403).json({ error: 'Origin is not allowed.' });
    if (origin) res.set({ 'Access-Control-Allow-Origin': origin, Vary: 'Origin',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  app.use(express.json({ limit: '8kb' }));
  const requireRunning = () => { if (stopping) fail(503, 'The server is shutting down. Please retry shortly.'); };
  app.use((req, res, next) => { requireRunning(); next(); });
  const counters = new Map();
  function consume(key, max, period) {
    const now = Date.now();
    const entry = counters.get(key);
    if (!entry || entry.reset <= now) { counters.set(key, { count: 1, reset: now + period }); return; }
    if (entry.count >= max) throw new HttpError(429, 'Too many requests. Please try again shortly.');
    entry.count++;
  }
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, value] of counters) if (value.reset <= now) counters.delete(key);
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  }, 60000);
  cleanup.unref();
  const auth = requireAuth(db);
  const dummyPassword = await hashPassword(randomUUID());
  const getState = id => id === 'demo' ? state : null;
  const hub = createHub(server, db, getState, origins);
  const leaderboard = matchId => db.prepare(`
    SELECT u.id AS userId, u.name, COALESCE(SUM(p.points),0) AS points,
      COUNT(p.points) AS settled, SUM(CASE WHEN p.points=10 THEN 1 ELSE 0 END) AS correct
    FROM predictions p JOIN users u ON u.id=p.user_id WHERE p.match_id=?
    GROUP BY u.id ORDER BY points DESC, correct DESC, u.name COLLATE NOCASE, u.id LIMIT 50
  `).all(matchId).map((row, index) => ({ ...row, rank: index + 1 }));
  const predictionList = (userId, matchId) => db.prepare(`SELECT id, game, innings, over_no AS over, bucket, points, actual_bucket AS actualBucket
    FROM predictions WHERE user_id=? AND match_id=? ORDER BY created_at DESC LIMIT 50`).all(userId, matchId);
  const chatList = matchId => db.prepare(`SELECT c.id, c.text, c.created_at AS createdAt, c.moderation_source AS moderationSource, u.id AS userId, u.name
    FROM chat c JOIN users u ON u.id=c.user_id WHERE c.match_id=? ORDER BY c.created_at DESC, c.rowid DESC LIMIT 60`).all(matchId).reverse();

  function updateCommentary(ball) {
    if (ai.mode !== 'llm') return;
    ai.enqueue(async () => {
      const result = await ai.commentary(ball);
      if (ai.closed) return;
      db.prepare('UPDATE balls SET commentary=?,commentary_source=? WHERE match_id=? AND seq=?').run(result.text, result.source, 'demo', ball.seq);
      hub.broadcast('demo', { type: 'commentary', seq: ball.seq, commentary: result.text, commentarySource: result.source });
    });
  }
  function deliverNow(outcome = randomDelivery()) {
    requireRunning();
    const { state: next, ball, settlement, endedInnings } = deliver(state, outcome);
    ball.commentary = commentaryOptions(ball)[0]; ball.commentarySource = 'local';
    const summary = endedInnings && inningsSummary(endedInnings);
    transaction(db, () => {
      db.prepare('INSERT INTO balls(match_id,seq,game,innings,over_no,data,commentary,commentary_source,created_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run('demo', ball.seq, ball.game, ball.innings, ball.over, JSON.stringify(ball), ball.commentary, ball.commentarySource, ball.createdAt);
      db.prepare('UPDATE matches SET state=? WHERE id=?').run(JSON.stringify(next), 'demo');
      if (settlement) {
        const pending = db.prepare('SELECT id,bucket FROM predictions WHERE match_id=? AND game=? AND innings=? AND over_no=? AND points IS NULL')
          .all('demo', settlement.game, settlement.innings, settlement.over);
        for (const p of pending) db.prepare('UPDATE predictions SET points=?,actual_bucket=? WHERE id=?').run(pointsFor(p.bucket, settlement.bucket), settlement.bucket, p.id);
      }
      if (endedInnings) {
        // Unplayed future overs are void: no points awarded.
        db.prepare('UPDATE predictions SET points=0,actual_bucket=? WHERE match_id=? AND game=? AND innings=? AND points IS NULL')
          .run('void', 'demo', ball.game, ball.innings);
        db.prepare('INSERT INTO summaries(match_id,game,innings,data) VALUES(?,?,?,?)').run('demo', ball.game, ball.innings, JSON.stringify(summary));
      }
    });
    state = next;
    hub.broadcast('demo', ball);
    hub.broadcast('demo', { type: 'match', match: viewMatch(state) });
    if (settlement) hub.broadcast('demo', { type: 'leaderboard', leaderboard: leaderboard('demo'), settledOver: settlement });
    if (summary) {
      hub.broadcast('demo', { type: 'summary', summary });
      if (ai.mode === 'llm') ai.enqueue(async () => {
        const result = await ai.json('Order the 3 stored cricket highlights by interest. Return JSON {"order": [0,1,2]} with each index exactly once. No new content.', { highlights: summary.highlights }, { background: true });
        if (!Array.isArray(result.order) || result.order.length !== 3 || new Set(result.order).size !== 3 || !result.order.every(n => Number.isInteger(n) && n >= 0 && n <= 2) || ai.closed) return;
        const enhanced = { ...summary, source: 'llm', highlights: result.order.map(i => summary.highlights[i]) };
        db.prepare('UPDATE summaries SET data=? WHERE match_id=? AND game=? AND innings=?').run(JSON.stringify(enhanced), 'demo', ball.game, ball.innings);
        hub.broadcast('demo', { type: 'summary', summary: enhanced });
      });
    }
    updateCommentary(ball);
    return ball;
  }

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.get('/api/status', (req, res) => res.json({ ai: ai.mode, model: ai.mode === 'llm' ? ai.model : null,
    aiRateLimit: ai.mode === 'llm' ? ai.rateLimit : null, simulator: simulatorEnabled, ballIntervalMs: interval }));
  app.post('/api/auth/signup', async (req, res) => {
    consume(`auth:${req.ip}`, 30, 600000);
    const email = textField(req.body, 'email', 3, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a valid email address.');
    const password = textField(req.body, 'password', 8, 128);
    const name = textField(req.body, 'name', 2, 40);
    try {
      const user = await createUser(db, { email, password, name }, 'fan', requireRunning);
      requireRunning();
      res.status(201).json(issueSession(db, user));
    } catch (error) {
      if (error.code?.startsWith('ERR_SQLITE') && /UNIQUE/.test(error.message)) fail(409, 'This email is already registered.');
      throw error;
    }
  });
  app.post('/api/auth/login', async (req, res) => {
    consume(`auth:${req.ip}`, 30, 600000);
    const email = textField(req.body, 'email', 3, 254).toLowerCase();
    const password = textField(req.body, 'password', 1, 128);
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    const valid = await verifyPassword(password, user?.password_hash || dummyPassword);
    requireRunning();
    if (!user || !valid) fail(401, 'Email or password is incorrect.');
    res.json(issueSession(db, user));
  });
  app.get('/api/auth/me', auth, (req, res) => res.json({ user: req.user }));
  app.post('/api/auth/logout', auth, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(req.sessionHash);
    res.json({ ok: true });
  });
  app.get('/api/matches', (req, res) => res.json({ matches: [viewMatch(state)] }));
  app.use('/api/matches/:id', (req, res, next) => {
    if (!getState(req.params.id)) return res.status(404).json({ error: 'Match not found.' });
    req.matchId = req.params.id; next();
  });
  app.get('/api/matches/:id', (req, res) => res.json({ match: viewMatch(state) }));
  app.get('/api/matches/:id/balls', (req, res) => {
    const raw = req.query.since ?? '0'; const since = Number(raw);
    if (typeof raw !== 'string' || !/^\d+$/.test(raw) || !Number.isSafeInteger(since)) fail(400, 'since must be a nonnegative integer.');
    res.json({ balls: readBalls(db, req.matchId, since) });
  });
  app.get('/api/matches/:id/leaderboard', (req, res) => res.json({ leaderboard: leaderboard(req.matchId) }));
  app.get('/api/matches/:id/predictions', auth, (req, res) => res.json({ predictions: predictionList(req.user.id, req.matchId) }));
  app.post('/api/matches/:id/predictions', auth, (req, res) => {
    const { innings, over, bucket, game } = req.body || {};
    if (![1, 2].includes(innings) || !Number.isInteger(over) || over < 1 || over > state.maxOvers || !buckets.includes(bucket)) fail(400, 'Provide innings (1 or 2), over (1–20), and bucket (0-5, 6-10, or 11+).');
    const prediction = transaction(db, () => {
      if (state.finished || (game !== undefined && game !== state.game) || innings !== state.innings) fail(409, 'This prediction window has closed.');
      const currentOver = Math.floor(state.current.legalBalls / 6) + 1;
      const firstDelivery = state.current.overDeliveries > 0;
      if (over < currentOver || (over === currentOver && firstDelivery)) fail(409, 'This over has started. Predictions are locked.');
      const target = viewMatch(state).predictionTarget;
      if (!target || over !== target.over) fail(409, 'Predict the next available over.');
      const id = randomUUID();
      try {
        db.prepare('INSERT INTO predictions(id,match_id,user_id,game,innings,over_no,bucket,created_at) VALUES(?,?,?,?,?,?,?,?)')
          .run(id, req.matchId, req.user.id, state.game, innings, over, bucket, Date.now());
      } catch (error) { if (/UNIQUE/.test(error.message)) fail(409, 'You already predicted this over.'); throw error; }
      return { id, game: state.game, innings, over, bucket, points: null };
    });
    res.status(201).json({ prediction });
  });
  app.get('/api/matches/:id/chat', (req, res) => res.json({ messages: chatList(req.matchId) }));
  const chatReservations = new Map();
  app.post('/api/matches/:id/chat', auth, async (req, res) => {
    const text = textField(req.body, 'text', 1, 280);
    const now = Date.now();
    const stored = db.prepare('SELECT created_at FROM chat WHERE user_id=? AND created_at>?').all(req.user.id, now - 10000).map(r => r.created_at);
    // Pending moderation keeps its slot until it finishes, even beyond 10 seconds.
    const reservations = chatReservations.get(req.user.id) || new Set();
    if (stored.length + reservations.size >= 5) fail(429, 'Chat limit reached: 5 messages per 10 seconds.');
    const reservation = {};
    reservations.add(reservation); chatReservations.set(req.user.id, reservations);
    try {
      let moderation;
      try { moderation = await ai.moderate(text); }
      catch (error) { throw new HttpError(503, 'Chat moderation is temporarily unavailable. Please try again.', error.retryAfterMs); }
      requireRunning();
      if (!moderation.allowed) fail(422, 'Keep it friendly. This message was blocked for abuse.');
      const message = { id: randomUUID(), text, userId: req.user.id, name: req.user.name, createdAt: Date.now(), moderationSource: moderation.source };
      db.prepare('INSERT INTO chat(id,match_id,user_id,text,moderation_source,created_at) VALUES(?,?,?,?,?,?)')
        .run(message.id, req.matchId, message.userId, text, moderation.source, message.createdAt);
      hub.broadcast(req.matchId, { type: 'chat', message });
      res.status(201).json({ message });
    } finally {
      reservations.delete(reservation);
      if (!reservations.size) chatReservations.delete(req.user.id);
    }
  });
  app.post('/api/matches/:id/ask', auth, async (req, res) => {
    consume(`ask:${req.user.id}`, 12, 60000);
    const question = textField(req.body, 'question', 2, 400);
    const latest = db.prepare('SELECT data FROM balls WHERE match_id=? AND seq=?').get(req.matchId, state.seq);
    res.json(await ai.ask(question, state, latest ? JSON.parse(latest.data) : null));
  });
  app.get('/api/matches/:id/summaries', (req, res) => res.json({ summaries: db.prepare('SELECT data FROM summaries WHERE match_id=? ORDER BY game DESC,innings DESC LIMIT 6').all(req.matchId).map(r => JSON.parse(r.data)) }));
  app.post('/api/matches/:id/simulate', auth, (req, res) => {
    if (req.user.role !== 'admin') fail(403, 'Only admins can simulate deliveries.');
    consume(`simulate:${req.user.id}`, 20, 1000);
    let outcome;
    if (req.body && Object.keys(req.body).length) {
      const { runs = 0, wicket = false, extra = null } = req.body;
      if (!Number.isInteger(runs) || runs < 0 || runs > 6 || typeof wicket !== 'boolean' || ![null, 'wide', 'no-ball', 'bye', 'leg-bye'].includes(extra)
        || (wicket && (runs !== 0 || extra)) || (extra === 'wide' && runs !== 0)) fail(400, 'Invalid delivery. Use runs 0–6, an optional wicket, or a supported extra.');
      outcome = { runs, wicket, extra };
    }
    res.status(201).json({ ball: deliverNow(outcome), match: viewMatch(state) });
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));
  const dist = resolve('dist');
  if (existsSync(resolve(dist, 'index.html'))) {
    app.use(express.static(dist, { maxAge: '1h', setHeaders: (res, path) => { if (/sw\.js$|index\.html$/.test(path)) res.setHeader('Cache-Control', 'no-cache'); } }));
    app.get('/{*path}', (req, res) => res.sendFile(resolve(dist, 'index.html')));
  }
  app.use((error, req, res, next) => {
    const status = error.status || 500;
    if (status >= 500) console.error(`Request failed (${status}): ${error.message}`);
    if (error.retryAfterMs) res.setHeader('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterMs / 1000))));
    else if (status === 429) res.setHeader('Retry-After', '10');
    res.status(status).json({ error: status >= 500 ? 'The server could not complete this request. Please try again.' : error.message });
  });
  const interval = Math.min(3000, Math.max(100, Number(options.ballIntervalMs ?? process.env.BALL_INTERVAL_MS) || 2500));
  const simulatorEnabled = options.simulatorEnabled ?? process.env.SIMULATOR_ENABLED !== 'false';
  let timer;
  if (simulatorEnabled) timer = setInterval(() => { try { deliverNow(); } catch (error) { console.error(`Simulator: ${error.message}`); } }, interval);
  // Recover commentary work that was interrupted by a restart (bounded queue).
  if (ai.mode === 'llm') for (const row of db.prepare("SELECT data FROM balls WHERE commentary_source!='llm' ORDER BY seq DESC LIMIT 30").all()) updateCommentary(JSON.parse(row.data));
  return { app, server, db, ai, hub, deliverNow, getState: () => state,
    listen: (port = 3001, host = '127.0.0.1') => new Promise((resolveListen, rejectListen) => {
      if (stopping) { rejectListen(new Error('The application is closed.')); return; }
      const onError = error => { server.off('listening', onListening); rejectListen(error); };
      const onListening = () => { server.off('error', onError); resolveListen(server.address()); };
      server.once('error', onError); server.once('listening', onListening);
      server.listen(port, host);
    }),
    close: () => {
      if (closePromise) return closePromise;
      stopping = true;
      clearInterval(timer); clearInterval(cleanup); ai.close(); hub.close();
      closePromise = new Promise(resolveClose => { server.close(resolveClose); server.closeAllConnections(); }).then(() => db.close());
      return closePromise;
    } };
}
