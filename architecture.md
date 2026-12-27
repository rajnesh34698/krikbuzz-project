# Krikbuzz Live Architecture

Krikbuzz Live is a single-instance application for a simulated India–Australia T20 match. The server owns scores, prediction windows, roles and statistics. React displays authoritative state and sends user actions through the API. Optional AI enriches presentation and moderation without controlling the match.

For installation, demo steps and verification commands, see [README.md](README.md).

## System overview

```mermaid
flowchart TD
    Browser["React client"]
    Cache["Browser storage and service worker"]
    API["Node.js / Express orchestrator"]
    Timer["2.5-second simulator"]
    Engine["Pure cricket reducer"]
    DB[("SQLite WAL")]
    Hub["WebSocket hub"]
    AI["AI service: queue, budgets, validation"]
    Provider["Optional LLM provider"]

    Browser <-->|Cached interface and score| Cache
    Browser -->|HTTP API and static assets| API
    Browser <-->|Live events and replay| Hub
    Timer --> API
    API -->|State and delivery| Engine
    Engine -->|Next state and events| API
    API -->|Transaction| DB
    API -->|After commit| Hub
    Hub -->|Read delivery history| DB
    API -->|Async enrichment and interactive requests| AI
    AI -->|Constrained JSON requests| Provider
    AI -->|Validated results| API
```

One Node.js process serves the Vite build, HTTP API and WebSocket feed, runs the simulator and accesses SQLite. WebSocket rooms, chat reservations, AI jobs and request counters live in that process. The runtime requires Node.js 22.19+ for built-in SQLite.

| Module | Responsibility |
| --- | --- |
| [server/index.js](server/index.js) | Environment loading, HTTP bind and signal handling |
| [server/app.js](server/app.js) | Routes, authorization, simulation orchestration, transactions and shutdown |
| [server/cricket.js](server/cricket.js) | Pure scoring reducer, random deliveries, prediction buckets and public match views |
| [server/db.js](server/db.js) | Schema, SQLite connection, transaction helper and replay queries |
| [server/auth.js](server/auth.js) | Password verification, accounts, opaque sessions and auth middleware |
| [server/hub.js](server/hub.js) | WebSocket upgrade, rooms, replay, broadcast and heartbeat |
| [server/ai.js](server/ai.js) | Local facts, provider requests, output validation, queue and quota handling |
| [client/main.jsx](client/main.jsx) | Scoreboard, auth, predictions, chat, Q&A and browser feature controls |
| [client/useMatch.js](client/useMatch.js) | Live state, reconnect, replay cursor and score cache |
| [client/api.js](client/api.js) | JSON requests and tab-scoped bearer token |
| [public/sw.js](public/sw.js) | Offline app shell and static-file caching |

## Scoring and transaction boundary

`deliver(previous, outcome)` calculates the next state without performing storage or network operations. The match includes legal deliveries, extras, wickets, strike changes, overs, batting/bowling figures, innings transitions and chase results. Wides and no-balls do not consume legal deliveries. A no-ball sets free-hit state, which affects subsequent simulated wickets. This is a simplified cricket model, not an exhaustive rules engine.

The default simulator emits a delivery every 2500 ms while the process runs. The configured interval is constrained to 100–3000 ms. After a match ends, the next delivery starts another game. `game` increments; `seq` continues monotonically within the retained database.

Each delivery is handled in this order:

1. Calculate the next state, ball event and any over/innings completion.
2. Generate immediate local commentary and, if applicable, a local innings summary.
3. In one `BEGIN IMMEDIATE` transaction, insert the ball, update the match snapshot, settle predictions, void unplayed overs and store the innings summary.
4. Commit, then replace the in-memory match state.
5. Broadcast the ball and match snapshot, followed by applicable leaderboard and summary events.
6. Enqueue optional provider enrichment. Later validated results are stored before their update events are broadcast.

A failed transaction rolls back. No score is broadcast before its delivery is committed. Provider work contains asynchronous waits and sits outside the delivery transaction; provider latency does not block scoring.

## Predictions and leaderboard

`match.predictionTarget` identifies the next available game, innings and **one-based** over. The server checks this target when accepting a prediction. The first delivery locks an over, including a wide or no-ball. A database uniqueness constraint prevents concurrent duplicate guesses by the same user.

| Predicted bucket versus actual over total | Points |
| --- | --- |
| Exact match: `0-5`, `6-10` or `11+` | 10 |
| Adjacent bucket | 3 |
| Other bucket | 0 |

Totals include extras. A final partial over is settled from its actual runs; future overs that never happen are voided for zero points. The leaderboard aggregates settled predictions across successive demo games and returns the top 50 users, with deterministic tie-breaking.

## Data model

SQLite uses `DatabaseSync`, WAL journaling, enabled foreign keys and a 5000 ms busy timeout. The server creates the parent directory and schema on first startup. Existing match state is loaded from storage on a normal restart.

| Table | Stored data and constraints |
| --- | --- |
| `users` | ID, unique email, display name, password hash, role (`fan` or `admin`), creation time |
| `sessions` | Token hash primary key, user foreign key, expiry |
| `matches` | Match ID and authoritative state JSON |
| `balls` | Match foreign key, sequence, game, innings, over, delivery JSON, commentary/source, timestamp; primary key `(match_id, seq)` |
| `predictions` | Match/user foreign keys, game, innings, over, bucket, points and actual bucket; unique `(match_id, user_id, game, innings, over_no)` |
| `chat` | Match/user foreign keys, approved text, moderation source and timestamp |
| `summaries` | Summary JSON with primary key `(match_id, game, innings)` |
| `settings` | Reserved key/value table; currently unused by the application |

Indexes support innings delivery history, over settlement and recent match chat. The JSON match snapshot provides current state; immutable delivery sequence identifiers support ordered history and replay. Commentary fields can be enriched after a delivery is committed.

`npm run db:backup` uses SQLite's online backup API and validates integrity/foreign keys. Copying only the main database file while WAL writes are active is not a consistent backup. Local persistence depends on retaining the database; the free hosted filesystem has different durability guarantees described below.

## WebSocket protocol and recovery

Connect to `/ws?matchId=demo&since=<last-contiguous-seq>`. The stream is public; authenticated mutations use HTTP. Invalid match IDs, invalid cursors and cursors ahead of the current sequence are rejected. If the request supplies an `Origin`, it must match the configured allowlist.

```mermaid
sequenceDiagram
    participant C as Browser
    participant H as WebSocket hub
    participant D as SQLite
    participant A as App / simulator
    C->>H: Connect with last contiguous seq
    H-->>C: replay_start (since, through)
    H->>D: Read balls after since in ascending order
    H-->>C: Stored ball events
    Note over H: Join room synchronously, without await
    H-->>C: ready (seq, match, viewers)
    A->>D: Commit next delivery and state
    A->>H: Broadcast committed events
    H-->>C: ball, then match snapshot
```

The initial message order is `replay_start`, zero or more stored `ball` events, then `ready`. Other live events are `match`, `commentary`, `chat`, `leaderboard`, `summary` and `viewers`.

Replay queries and room registration are synchronous on the same event loop as delivery commits. A simulator callback cannot slip between replay completion and joining the live room. This guarantee relies on the single-process design.

A typical delivery event contains:

```json
{
  "type": "ball",
  "matchId": "demo",
  "seq": 24,
  "game": 1,
  "innings": 1,
  "over": 4,
  "ball": 6,
  "runs": 4,
  "legal": true,
  "wicket": false,
  "score": { "runs": 42, "wickets": 1, "legalBalls": 24, "overs": "4.0", "runRate": 10.5 }
}
```

The client drops duplicates, reconnects on sequence gaps and resumes from its latest contiguous sequence. After `ready`, it also refreshes chat, leaderboard and summaries through HTTP snapshots. Retries use capped exponential backoff with jitter. If a restored/reset database is behind the cached cursor, the client can detect that after failed connections, clear its cursor and replay again. History removed by a database reset cannot be recovered.

The hub serializes each broadcast once, disconnects clients with more than 2 MiB of buffered outgoing data, disables WebSocket compression and limits incoming messages to 1 KiB. A 25-second ping/pong heartbeat removes dead connections.

## HTTP API

Requests and responses use JSON. Authenticated endpoints require `Authorization: Bearer <token>`. Errors have the shape `{ "error": "message" }`. The implemented match ID is `demo`.

| Method and path | Access | Input / result |
| --- | --- | --- |
| `GET /api/health` | Public | `{status:"ok"}`; independent of provider availability |
| `GET /api/status` | Public | AI mode/model, request budgets/cooldown and simulator settings |
| `POST /api/auth/signup` | Public | `{email,password,name}` → `{token,user,expiresAt}`; fan only |
| `POST /api/auth/login` | Public | `{email,password}` → `{token,user,expiresAt}` |
| `GET /api/auth/me` | Signed in | `{user}` |
| `POST /api/auth/logout` | Signed in | Revoke current session; `{ok:true}` |
| `GET /api/matches` | Public | `{matches:[...]}` |
| `GET /api/matches/:id` | Public | `{match}` including scorecard and prediction target |
| `GET /api/matches/:id/balls?since=0` | Public | `{balls:[...]}` strictly after the supplied sequence, ascending |
| `GET /api/matches/:id/predictions` | Signed in | Current user's latest 50 predictions |
| `POST /api/matches/:id/predictions` | Signed in | `{game?,innings,over,bucket}` → `{prediction}` |
| `GET /api/matches/:id/leaderboard` | Public | `{leaderboard:[...]}` |
| `GET /api/matches/:id/chat` | Public | Latest 60 approved messages in chronological order |
| `POST /api/matches/:id/chat` | Signed in | `{text}` → `{message}`; maximum 280 characters |
| `POST /api/matches/:id/ask` | Signed in | `{question}` → `{answer,source,grounded,asOfSeq,...}` |
| `GET /api/matches/:id/summaries` | Public | `{summaries:[...]}`; latest six innings summaries |
| `POST /api/matches/:id/simulate` | Admin | `{}` for a random ball, or `{runs,wicket?,extra?}` → `{ball,match}` |

Important responses: 400 invalid input, 401 missing/expired session, 403 role/origin denial, 404 unknown match/route, 409 duplicate or closed prediction, 422 blocked abuse, 429 request limit, and 503 unavailable provider moderation or shutdown. Send the current `game` with a prediction to reject stale submissions from an earlier game.

## AI boundaries

The server makes OpenAI-compatible chat-completion requests only when a key is configured. No key is sent to the browser. Local responses are explicitly labeled `local`; successful provider selections are labeled `llm`.

| Feature | Provider's permitted output | Failure behavior |
| --- | --- | --- |
| Commentary | A valid integer index selecting a precomputed, delivery-grounded option | Immediate local commentary remains |
| Innings summary | A permutation of the three stored highlight indexes | Local summary remains |
| Q&A | An allowed fact ID or refusal, selected from a stored-state snapshot | Deterministic supported answer or refusal |
| Chat moderation | A boolean approval after the local abuse filter | HTTP 503; message is not published |

Question intents cover scores, wickets, top scorer, boundaries, rates, target, batting pair, recent bowler, last delivery, summary and result. Historical, external and unsupported questions are refused. The model selects facts; the server renders their numbers and text. `asOfSeq` identifies the answer's snapshot.

The background queue permits 100 waiting jobs and two active jobs. Jobs are bounded and may be skipped when the queue or budget is full. Default per-process limits are eight provider requests per rolling minute, at most four for background work. Requests reserve budget before awaiting the provider. The free Render template sets the background allowance to zero, keeping commentary/summaries local and reserving provider capacity for interactive features.

A provider 429 starts a cooldown based on numeric/date `Retry-After`, with a 60-second fallback. No retries block deliveries. Provider timeouts, invalid JSON and invalid selections are handled without logging raw provider text. These controls do not guarantee compliance with external token/day quotas or provide durable job delivery.

Chat allows five successful messages per ten seconds per user, counting in-flight moderation reservations too. Reservations last until completion, so slow moderation cannot admit extra messages after a window boundary. Approved messages are timestamped and stored before broadcasting. The local abuse filter is limited and cannot substitute for complete semantic moderation.

## Roles and security

- Passwords use salted scrypt hashes. Random 32-byte opaque session tokens expire after seven days; only SHA-256 token digests are stored. Logout revokes the session.
- Public signup explicitly creates `fan` accounts. Admin delivery endpoints check the stored role; clients cannot promote themselves.
- The browser stores its bearer token in tab-scoped `sessionStorage`. Server API responses use `Cache-Control: no-store` and are excluded from the service worker.
- HTTP and WebSocket requests with an Origin header are checked against the allowlist. `ALLOWED_ORIGINS` overrides Render's automatic `RENDER_EXTERNAL_URL` fallback.
- JSON bodies are limited to 8 KiB. Routes validate input, use parameterized SQL and apply auth/question/chat request limits. The server sets content-type, framing and content-security headers.
- Proxy trust is opt-in via `TRUST_PROXY=true` for one controlled proxy hop. Request limits and chat reservations remain process-local.

Create an admin locally using a distinct email. In PowerShell, obtain the password without placing it in shell history:

```powershell
$adminCredential = Get-Credential -Message 'Choose a 12–128 character admin password'
$env:ADMIN_PASSWORD = $adminCredential.GetNetworkCredential().Password
try { npm run admin:create } finally { Remove-Item Env:ADMIN_PASSWORD }
```

The script prompts for email and display name. It creates an account in the configured local database. Free hosted signup remains fan-only; it does not expose an admin-creation interface.

## Offline behavior and lifecycle

The React hook stores the latest score, last 120 deliveries and contiguous cursor in `localStorage` only when the match snapshot and cursor agree. Cached state is for display/reconnect; it cannot authorize a prediction or alter scoring.

The compiled app registers a service worker that preloads the shell and build assets. Eligible same-origin GET requests use **network-first** fetching, cache successful responses and fall back to cached content on network failure. Offline navigation can fall back to the cached root page. API requests, WebSocket paths, non-GET requests and cross-origin requests are excluded. User mutations are not queued offline.

On SIGINT/SIGTERM the server stops simulation/cleanup timers, rejects new work, aborts AI requests, terminates WebSockets, closes HTTP connections and then closes SQLite. Shutdown is idempotent. Delayed account creation and moderation check the shutdown state before writes; background enrichment checks whether the AI service was closed.

## Deployment and durability

Development uses Vite on port 5173, proxying `/api` and `/ws` to Node on 3001. A compiled deployment serves `dist/` from Express so frontend, API and WebSockets share an origin.

The checked-in [render.yaml](render.yaml) defines one free Node 22.19 service, `HOST=0.0.0.0`, Render's injected port, `/api/health`, manual deploys and `./data/krikbuzz.sqlite`. No paid disk or required provider key is configured. SQLite creates its directory at startup.

On Render Free, idle sleep and ephemeral storage make hosted accounts and match history disposable across restarts, redeploys and spin-down. It is not a durable or continuously available deployment. See [Render's documented limits](https://render.com/docs/free). Local SQLite persistence tests do not establish durability on that host.

The [Dockerfile](Dockerfile) offers an optional two-stage build and an unprivileged Node runtime with `/app/data` as its volume location. For persistent self-hosting, attach durable storage, retain one replica, configure the frontend origin and allow WebSocket upgrades through the reverse proxy. The Docker recipe has not been built in this development environment.

## Scaling tradeoffs and validation limits

The current design favors a small, inspectable application and transactional consistency. At large fan counts, likely constraints include one event loop, synchronous SQLite replay, memory per socket, outbound bandwidth, unbounded stored history and provider quotas. No 100,000-user capacity claim is made.

Horizontal scaling would require shared durable records, one elected simulator/sequencer, a transactional outbox or equivalent reliable event publication, and pub/sub between WebSocket instances. Replay would need a snapshot/high-water-mark protocol with buffered live events, shared rate limits and explicit retention. Redis pub/sub alone does not provide durable replay or solve independent simulators. None of this multi-instance topology is implemented.

Core tests cover scoring, transaction-visible replay, duplicate prediction races, role enforcement, moderation reservations, AI quota/failure paths, lifecycle and backup. Browser tests exercise desktop/mobile flows with isolated storage. Real-provider validation is separate. See [verification commands and recorded results](README.md#verification).

Public HTTP reachability has been verified, but public browser flows and load/reconnect measurements remain pending. Sustained provider use, real-device voice/notification behavior and Docker execution also remain unverified. The documentation does not treat those as completed features or capacity evidence.
