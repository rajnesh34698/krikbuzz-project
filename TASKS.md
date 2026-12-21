# Krikbuzz Live — build checklist

Last updated: 2026-12-21 (Asia/Kolkata)

## How to resume

Read this file and README.md first. Continue from the first unchecked required task. Tick a task only after implementation and relevant verification. Record test commands, limitations, and the next step in the handoff section before stopping.

## Required implementation

- [x] Inspect the workspace and record the architecture and task plan.
- [x] Scaffold React client, Node API/WebSocket server, scripts, and environment example.
- [x] Persist users, sessions, matches, deliveries, predictions, chat, and commentary in SQLite.
- [x] M1: Signup/login, password hashing, expiring bearer tokens, and server-enforced fan/admin roles.
- [x] M2: Cricket scoring engine: legal deliveries, extras, wickets, strike, overs, run rate, innings, and strictly increasing sequences.
- [x] M2: Always-live `demo` simulator: delivery every <=3 seconds, two innings, automatic repeat, restart recovery.
- [x] M3: Match-scoped WebSocket broadcast, ordered missed-ball replay, heartbeat, reconnect and duplicate handling.
- [x] M4: Pre-over prediction window, transactional uniqueness and locking, bucket scoring, live leaderboard.
- [x] M5: Persisted realtime chat, 5 messages/10 seconds limit, input validation, abuse blocking with HTTP 422.
- [x] M6: Nonblocking per-ball commentary queue, configurable LLM integration, grounded fallback and provider failure handling.
- [x] M6: Stored-data Q&A with guarded answers and explicit refusal for unsupported questions.
- [x] M7: Responsive live scoreboard, delivery feed, prediction card, leaderboard, chat, Ask the match, and auth UI.
- [x] M7: Loading/empty/error states, keyboard support, labels, live announcements, offline and reconnect status.
- [x] Contract, scoring, prediction boundary, moderation, auth/roles and replay tests.
- [x] 50-client fan-out verification with measured delivery latency.
- [x] Production build and end-to-end smoke checks.
- [x] README: setup, API contract, credentials setup, architecture, replay, AI guardrails, scale limitations, deployment, walkthrough.

## Optional enhancements

- [ ] G1: Redis pub/sub across two instances (only mark complete with a verified shared-storage topology).
- [ ] G2: Persisted innings summary with 3 grounded highlights.
- [x] Bonus: Offline scorecard via PWA/service worker.
- [ ] Bonus: Browser voice input for Ask the match (where supported).
- [ ] Bonus: Opt-in wicket notifications while the app is open.

## External validation / delivery

- [ ] Configure a real LLM key and verify commentary, moderation, and Q&A against the provider.
- [ ] Deploy to a WebSocket-capable public host with persistent storage.
- [ ] Repeat fan-out and reconnect verification against the public URL.

## Architecture decisions

- Local full-stack repository. React/Vite frontend; Node 22.19+ with Express and `ws`; built-in SQLite (WAL) for a single-instance deployment.
- Server owns all scores, roles, deadlines, prediction settlement, and event sequences.
- Every delivery is committed before broadcast. WebSocket replay and live subscription are serialized on the same event loop.
- SQLite is appropriate for a demonstrable single-instance service. Horizontal deployment requires shared durable storage and pub/sub; do not claim multi-instance readiness without that work.
- LLM credentials are environment variables only. Local fallbacks keep the demo functional but are not represented as live LLM calls.

## Handoff

Status: Local full-stack implementation is working and verified. Source repository: https://github.com/rajnesh34698/krikbuzz-project. Real-provider AI and public hosting are still pending.

Next required step: configure a real LLM key in the user's local `.env`, exercise actual commentary/moderation/Q&A calls, then deploy one persistent Node instance and run the load test against its public URL. Optional next work: Redis/shared storage, real browser voice/notification device checks, and AI-provider innings summary validation.

Verification:

- `npm test`: 18/18 passed. Contract fan-out: 50 clients x 10 balls = 500/500 delivered, 0 duplicates, worst local latency 22ms.
- `npm run test:load`: passed at the default 2.5-second delivery cadence. 50 clients, 500/500 deliveries, 0 duplicates; median 17ms, p95 51ms, max 56ms on this machine.
- `npm run build`: passed with Vite 6.4.6.
- `npm run test:e2e`: 8/8 passed in installed Chrome, using desktop and iPhone-sized viewports. Verified signup, predictions, two-tab chat, abuse rejection, grounded Q&A/refusal, scorecard/filter controls, keyboard dismissal, no horizontal overflow, offline reload and reconnect with contiguous sequences.
- Fixed an offline cache mismatch caused by `Vary: Origin` on prefetched module assets. Both browser projects now pass offline reload.
- Browser voice input and notification controls pass with API stubs. Actual speech recognition, microphone permissions, and notification delivery are not yet verified on a real device, so those bonus tasks remain unchecked.
- Local innings summaries with three highlights are implemented and persisted; configured-provider summary ranking still needs a real API-key test. G2 remains unchecked until then.
- Docker recipe is included but was not built here. Real LLM calls, Redis, public deployment and public-network latency remain unverified.

Run locally: `npm ci`, copy `.env.example` to `.env` if absent, then `npm run dev`. Client: http://127.0.0.1:5173. Production: `npm run build` then `npm start` at http://127.0.0.1:3001. See README.md for details.
