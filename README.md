# Krikbuzz Live

A mobile-first, always-live cricket match centre: scoreboard, sequenced deliveries, reconnect replay, predictions, leaderboard, fan chat, and grounded match intelligence.

**Progress and next-session notes: [TASKS.md](TASKS.md).** This is a simulated India–Australia T20, not a real match feed. No accounts or API keys are bundled.

## Run locally

Requires **Node.js 22.19+** and npm. The built-in `node:sqlite` module prints an experimental warning on Node 22; this is expected.

```sh
npm ci
```

Copy `.env.example` to `.env` without overwriting an existing configuration. PowerShell:

```powershell
Copy-Item .env.example .env
npm run dev
```

Open **http://127.0.0.1:5173**. The API listens on port 3001; Vite proxies `/api` and `/ws`. The `demo` simulator starts automatically, delivers every 2.5 seconds, completes both innings and starts another game. Sequence numbers never reset across games or restarts.

For a production build served by the same Node process:

```sh
npm run build
npm start
```

Open **http://127.0.0.1:3001**. The production build enables the offline service worker. Development mode intentionally does not register it.

## Accounts and roles

Use **Join the stands** to create a fan account. Public signup always assigns `fan`, even if a request supplies an admin role. Passwords use salted scrypt hashing. Random opaque bearer tokens expire after seven days; only their SHA-256 digests are stored. Logout revokes the session. Tokens are held in tab-scoped session storage; authenticated responses are never cached offline.

Create an admin locally with the operator script. In PowerShell, enter the password without placing it in shell history:

```powershell
$adminCredential = Get-Credential -Message 'Create a Krikbuzz admin password (12–128 characters)'
$env:ADMIN_PASSWORD = $adminCredential.GetNetworkCredential().Password
npm run admin:create
Remove-Item Env:ADMIN_PASSWORD
```

The script asks for the account's email and display name. Use a separate email from an existing fan account. Admin simulation is available through the API; there is no public role-changing endpoint.

## Configuration and AI

Settings are documented in [.env.example](.env.example). The default SQLite file is `data/krikbuzz.sqlite`; preserve the entire `data` directory. Database schema initialization is automatic. `SIMULATOR_ENABLED=false` disables automatic deliveries for controlled API testing. `BALL_INTERVAL_MS` defaults to 2500 and is capped at 3000.

Set these variables to connect an OpenAI-compatible chat-completions provider:

```dotenv
LLM_BASE_URL=https://api.groq.com/openai/v1
LLM_API_KEY=your-provider-key
LLM_MODEL=llama-3.3-70b-versatile
LLM_TIMEOUT_MS=6000
```

Restart the server after changing configuration. Never commit `.env`. Groq is the example; other compatible providers require their own base URL and model. `/api/status` reports `ai: "llm"` when a key is configured, which is a configuration indicator, not a successful-provider health check.

Without a key, commentary and Q&A use clearly labeled deterministic local responses. Chat uses a local abuse filter. **Actual LLM integration remains an external validation task until a real provider key is configured and exercised.** Configured-provider moderation failures fail closed with HTTP 503; they do not publish unchecked chat.

### Preventing invented statistics

- Deliveries, scoring, roles and prediction settlement are entirely server-owned.
- Every ball immediately receives commentary rendered from that ball's data. The feed is broadcast before background AI work starts. A bounded queue with two workers lets the provider select a grounded commentary option; the server accepts only a valid option index. The provider cannot add an invented shot, player or number.
- Ask the match builds facts from stored match state and deliveries. Supported intents cover score, top scorer, wickets, boundaries, run rates, chase target, batting pair, most recent bowler, last ball, summary and result. Unknown topics and historical/external facts are refused.
- The model can select a fact ID, never supply the displayed statistic. The server renders the selected fact. An invalid selection or provider failure uses the deterministic supported answer. Responses include `asOfSeq` so fans know the snapshot they describe.
- Innings summaries contain three stored-data highlights. A configured LLM may rank those highlights; it cannot fabricate new ones. Until a provider call is verified, this remains a local summary feature.

This intentionally restricts commentary variety and Q&A breadth to protect factual accuracy. Local moderation is a fallback, not a replacement for semantic AI moderation.

## API contract

JSON request/response bodies. Authenticated routes use `Authorization: Bearer <token>`. Errors return `{ "error": "..." }`.

| Method and path | Authentication | Response / behavior |
| --- | --- | --- |
| `GET /api/health` | None | `{ "status": "ok" }` |
| `POST /api/auth/signup` | None | `{email,password,name}` → `{token,user,expiresAt}`; creates fan |
| `POST /api/auth/login` | None | `{email,password}` → `{token,user,expiresAt}` |
| `GET /api/auth/me` | Bearer | `{user}` |
| `POST /api/auth/logout` | Bearer | Revokes current session |
| `GET /api/matches` | None | `{matches:[...]}`; includes match `demo` |
| `GET /api/matches/:id` | None | `{match}` with full scorecard and prediction target |
| `GET /api/matches/:id/balls?since=0` | None | `{balls:[...]}`; all deliveries strictly after `since`, ascending |
| `POST /api/matches/:id/predictions` | Bearer | `{innings,over,bucket}`; optional `game` rejects stale-game submissions |
| `GET /api/matches/:id/predictions` | Bearer | Current user's most recent 50 predictions |
| `GET /api/matches/:id/leaderboard` | None | `{leaderboard:[...]}`, cumulative across demo games |
| `GET /api/matches/:id/chat` | None | `{messages:[...]}`, most recent 60 in order |
| `POST /api/matches/:id/chat` | Bearer | `{text}` → `{message}`; max 280 characters |
| `POST /api/matches/:id/ask` | Bearer | `{question}` → `{answer,source,grounded,asOfSeq}` |
| `GET /api/matches/:id/summaries` | None | `{summaries:[...]}`, latest six completed innings |
| `POST /api/matches/:id/simulate` | Admin bearer | `{}` for random delivery; or `{runs,wicket?,extra?}` → `{ball,match}` |
| `GET /api/status` | None | AI configuration mode and simulator interval |

`innings` is 1 or 2; `over` is **one-based** (1–20); `bucket` is exactly `0-5`, `6-10`, or `11+`. Use `match.predictionTarget` as the authoritative window. Predict the next available over during the current over. Its first delivery locks it, including a wide or no-ball. A unique database constraint prevents duplicate predictions. The completed over's total includes extras: 10 points for the exact bucket, 3 for an adjacent bucket, 0 otherwise. A final partial over is scored; future overs never played are voided for 0 points.

Common errors: 400 invalid input, 401 missing/expired session, 403 insufficient role or disallowed origin, 404 unknown match, 409 duplicate/closed prediction, **422 blocked abuse**, 429 rate limit, 503 provider moderation unavailable. Chat permits five successful messages per sliding 10-second period per user across matches; in-flight moderation reserves slots to prevent concurrent bypass. Q&A and auth have additional per-user/IP limits.

### WebSocket and reconnect replay

Connect to `/ws?matchId=demo&since=<last-seq>`. The feed is public; mutations require authenticated HTTP requests.

1. Receive `{type:"replay_start",since,through}`.
2. Receive **every stored delivery after `since`**, ascending, each with `type:"ball"` and integer `seq`.
3. Receive `{type:"ready",seq,match,viewers}` after replay and live subscription.
4. Receive live `ball` messages, followed by authoritative `match` snapshots. Other event types are `commentary`, `chat`, `leaderboard`, `summary`, and `viewers`.

```json
{
  "type": "ball", "matchId": "demo", "seq": 24,
  "game": 1, "innings": 1, "over": 4, "ball": 6,
  "runs": 4, "legal": true, "wicket": false,
  "score": { "runs": 42, "wickets": 1, "legalBalls": 24, "overs": "4.0", "runRate": 10.5 }
}
```

Each delivery and its updated match state commit in one SQLite transaction before broadcast. Replay queries and room subscription contain no `await`: on this single process's event loop a live delivery cannot slip between them. The browser rejects duplicates, reconnects on gaps, and stores its latest contiguous sequence with the scorecard. After reconnect it also refreshes chat, leaderboard and summary snapshots. Heartbeats remove dead connections. Slow consumers are disconnected when buffered data exceeds 2 MiB and can resume from their cursor.

Do not reuse ball sequence numbers or delete delivery history while promising unbounded replay. A database reset requires clients to reset their cached cursor; the browser detects a cursor ahead of the server and recovers.

## Verification

```sh
npm test
npm run build
npm run test:load
npm run test:e2e
```

- Unit/contract tests cover auth, server roles, duplicate prediction races, lock on an opening wide, bucket boundaries, partial-innings settlement, chat moderation/rate limits, grounded AI selection, scoring/extras/free hits, restart recovery, ordered replay and 50-client fan-out.
- The standalone load test uses the real default 2.5-second simulator cadence, 50 clients and 10 deliveries. It creates an isolated in-memory server and reports delivery counts and latency.
- Browser tests use isolated storage and an in-memory test server at port 3101, with a faster 500 ms simulator. They exercise desktop/mobile layouts, signup, predictions, two-tab chat, abuse rejection, Q&A, offline reload and replay. Voice and notification API controls use browser stubs; real speech recognition and notification delivery depend on browser support and permission.
- Browser tests use installed Windows Chrome/Edge when available. Else run `npx playwright install chromium`, or set `BROWSER_EXECUTABLE` to an installed Chromium browser. Screenshots go to ignored `artifacts/`; failure traces go to ignored `test-results/`.

Against a deployed URL, in PowerShell:

```powershell
$env:LOAD_TEST_URL = 'https://your-public-host.example'
npm run test:load
Remove-Item Env:LOAD_TEST_URL
```

`LOAD_CLIENTS` and `LOAD_BALLS` override the counts. Remote wall-clock latency needs synchronized client/server clocks. Local results are not evidence of public-network latency.

## Architecture and scale walkthrough

```text
React browser ── HTTP /api ── Express ── SQLite WAL
       │                         │          ▲
       └── /ws ─────────── WebSocket hub    │
                                 ▲          │
                          commit → broadcast
                                 ▲
                         2.5-second simulator
                                 │
                         bounded background AI queue
                                 └── configured LLM provider
```

SQLite persists users, hashed sessions, match state, sequenced balls, predictions, chat, commentary and summaries. The pure scoring reducer distinguishes legal deliveries from extras, tracks batsmen and bowlers, changes strike, handles free hits for simulated caught wickets, and completes an innings at 20 overs, 10 wickets, or a successful chase. This simulator does not model every dismissal or cricket-law edge case.

**What breaks first at 100,000 fans:** one Node event loop, memory per socket, serialized JSON broadcasts, and outbound bandwidth. Long replay scans also block the simulator because SQLite access is synchronous. Provider moderation/Q&A quotas and the unbounded retained history are additional constraints. This build is deliberately **single-instance**; two independent instances would have inconsistent in-memory state and separate rooms. Do not run two simulators against one SQLite file.

For horizontal scale: move durable records to Postgres, use one elected simulator/sequencer with an outbox, publish committed events through Redis, run match-scoped socket hubs behind a WebSocket-capable load balancer, and join replay to live with a high-water mark plus buffered/deduplicated live events. Batch/paginate replay, share rate-limit state, isolate AI workers, cap retention with an explicit snapshot protocol, instrument event-loop lag/backpressure and load-test from multiple locations. Redis-only pub/sub is not durable replay storage. **G1 is not implemented.**

## Deployment

Deploy one always-on Node service with WebSocket upgrade support, HTTPS termination, and a persistent volume. Static-only hosts and short-lived serverless functions do not run this simulator/hub correctly.

```sh
docker build -t krikbuzz-live .
docker run --env-file .env -e HOST=0.0.0.0 -p 3001:3001 -v krikbuzz-data:/app/data krikbuzz-live
```

Set `ALLOWED_ORIGINS=https://your-public-host.example` to the exact frontend origin. The Dockerfile sets `HOST=0.0.0.0` and `DATABASE_PATH=/app/data/krikbuzz.sqlite`; keep these values when deploying. If a trusted reverse proxy supplies client IPs, set `TRUST_PROXY=true` only with one controlled proxy hop. Forward `/ws` upgrades and use a timeout longer than the 25-second heartbeat interval. Keep a single replica. Back up SQLite consistently using its backup tooling or a stopped service; copying only the main file during WAL writes is insufficient.

The Docker recipe is provided but has not been built or deployed in this workspace. Public hosting, real-provider AI verification, public-network load results and Redis scaling remain in [TASKS.md](TASKS.md).

## Offline, voice and wicket alerts

After the production app loads online, its service worker caches the app shell and assets. Local storage keeps the latest scorecard and recent deliveries. Offline screens identify saved data and reconnect with replay when connectivity returns. Mutations need a network connection and are never queued silently.

Voice input uses the browser's Speech Recognition API where available. Opt-in wicket notifications work while the page is open; these are foreground browser notifications, **not background Web Push**. HTTPS or localhost and browser permissions are required for these features.
