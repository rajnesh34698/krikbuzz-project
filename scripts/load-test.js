import { WebSocket } from 'ws';
import { createApplication } from '../server/app.js';
import { AIService } from '../server/ai.js';

const target = process.env.LOAD_TEST_URL?.replace(/\/$/, '');
const clientCount = Number(process.env.LOAD_CLIENTS) || 50;
const ballCount = Number(process.env.LOAD_BALLS) || 10;
let service; const sockets = [];
try {
  if (!target) service = await createApplication({ databasePath: ':memory:', simulatorEnabled: true, ballIntervalMs: 2500, ai: new AIService() });
  const address = service && await service.listen(0);
  const base = target || `http://127.0.0.1:${address.port}`;
  const response = await fetch(`${base}/api/matches`);
  if (!response.ok) throw new Error(`Matches API returned ${response.status}`);
  const matches = await response.json();
  const baseline = matches.matches.find(m => m.id === 'demo').seq;
  const clients = await Promise.all(Array.from({ length: clientCount }, () => new Promise((resolveClient, reject) => {
    const socket = new WebSocket(`${base.replace(/^http/, 'ws')}/ws?matchId=demo&since=${baseline}`);
    sockets.push(socket);
    const client = { received: new Map(), duplicates: 0, outOfOrder: 0, lastSeq: baseline, readySeq: baseline };
    const timeout = setTimeout(() => reject(new Error('Client could not connect within 10 seconds')), 10000);
    socket.on('error', reject);
    socket.on('message', raw => {
      const event = JSON.parse(raw);
      if (event.type === 'ball') {
        if (client.received.has(event.seq)) client.duplicates++;
        if (event.seq !== client.lastSeq + 1) client.outOfOrder++;
        client.lastSeq = event.seq;
        client.received.set(event.seq, { seq: event.seq, latency: Date.now() - event.createdAt });
      }
      if (event.type === 'ready') { clearTimeout(timeout); client.readySeq = event.seq; resolveClient(client); }
    });
  })));
  const start = Math.max(...clients.map(c => c.readySeq));
  const deadline = Date.now() + ballCount * 3500 + 10000;
  while (clients.some(c => !c.received.has(start + ballCount))) {
    if (Date.now() > deadline) throw new Error('Timed out: at least one client missed a delivery.');
    await new Promise(r => setTimeout(r, 100));
  }
  const latencies = [];
  for (const client of clients) {
    if (client.duplicates) throw new Error('Duplicate delivery received.');
    if (client.outOfOrder) throw new Error('Delivery arrived out of sequence.');
    for (let seq = start + 1; seq <= start + ballCount; seq++) {
      const delivery = client.received.get(seq);
      if (!delivery) throw new Error(`Missing sequence ${seq}`);
      latencies.push(delivery.latency);
    }
  }
  latencies.sort((a, b) => a - b);
  const max = latencies.at(-1);
  console.log(JSON.stringify({ target: base, clients: clientCount, balls: ballCount, expected: clientCount * ballCount, delivered: latencies.length,
    duplicates: 0, latencyMs: { min: latencies[0], median: latencies[Math.floor(latencies.length / 2)], p95: latencies[Math.floor(latencies.length * .95)], max },
    clockNote: target ? 'Remote wall-clock latency requires synchronized client and server clocks.' : 'Single-machine measurement; not a public-network result.' }, null, 2));
  if (max >= 1000 || latencies[0] < -50) throw new Error('Latency target failed or clocks are not synchronized.');
} catch (error) { console.error(error.message); process.exitCode = 1; }
finally { sockets.forEach(socket => socket.terminate()); if (service) await service.close(); }
