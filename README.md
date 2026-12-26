# Krikbuzz Live

A mobile-first, always-live cricket match centre: scoreboard, sequenced deliveries, reconnect replay, predictions, leaderboard, fan chat, and grounded match intelligence.

**Progress and next-session notes: [TASKS.md](TASKS.md).** This is a simulated India–Australia T20, not a real match feed. No accounts or API keys are bundled.

**Start here: [START-HERE.md](START-HERE.md).** On Windows, double-click `Start-Krikbuzz.cmd` to install missing dependencies, build and start the app. It preserves an existing `.env` and database. Stop an already-running development server first if it occupies port 3001.

## Run locally

Requires **Node.js 22.19+** and npm. The built-in `node:sqlite` module prints an experimental warning on Node 22; this is expected.

```sh
npm ci
```

Copy `.env.example` to `.env` without overwriting an existing configuration. PowerShell:

```powershell
if (-not (Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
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
LLM_MODEL=openai/gpt-oss-120b
LLM_TIMEOUT_MS=6000
```

Restart the server after changing configuration. Never commit `.env`. Groq is the example; other compatible providers require their own base URL and model. `/api/status` reports `ai: "llm"` when a key is configured, which is a configuration indicator, not a successful-provider health check.

The server defaults to **8 provider requests per rolling minute**, with at most **4 background commentary/summary requests**, leaving capacity for chat moderation and Q&A. These defaults apply even when the settings are absent from your existing `.env`; no configuration change is required. To adjust them to your account's quota, use `LLM_REQUESTS_PER_MINUTE` and `LLM_BACKGROUND_REQUESTS_PER_MINUTE` (set the latter to `0` to keep all background text local). Skipped AI upgrades retain the immediate grounded local commentary and stored summary. No deliveries wait for a provider slot.

A provider HTTP 429 pauses all AI calls for its `Retry-After` interval, or 60 seconds when that header is missing/invalid. Calls resume on subsequent requests after cooldown and budget availability. Expected background skips are silent and are not queued for retry. Q&A falls back to stored facts; configured-provider chat continues to fail closed with HTTP 503 and a `Retry-After` header. `/api/status` includes `aiRateLimit` with the budgets, remaining local request allowance and provider cooldown seconds.

These are per-process request controls, not a token/day quota guarantee. Other uses of the same provider account, daily quotas and token limits can still produce 429s; the cooldown then applies. Restarting resets local counters without resetting provider quotas. See [Groq's rate-limit documentation](https://console.groq.com/docs/rate-limits). For local testing, restart `npm run dev`, open http://127.0.0.1:5173, and allow any existing provider cooldown to expire before testing chat.

Without a key, commentary and Q&A use clearly labeled deterministic local responses. Chat uses a local abuse filter. **Real-provider validation passed on 2026-12-25 with Groq and `openai/gpt-oss-120b`: all six checks passed.** Revalidate when changing the provider or model. Configured-provider moderation failures fail closed with HTTP 503; they do not publish unchecked chat.

For Groq-hosted GPT-OSS 20B/120B, requests use low reasoning effort and a 1024-token completion budget, and omit reasoning from the returned response. The earlier 160-token budget caused JSON validation errors with this model. Other compatible provider/model combinations retain the generic request settings. See [Groq's reasoning parameters](https://console.groq.com/docs/reasoning).

After configuring the key, base URL and model in your local `.env` or environment, run:

```sh
npm run test:provider
```

This command starts an isolated local server with an in-memory database, disables automatic simulation, creates a temporary fan, and completes a synthetic one-over innings. It makes 10 provider requests on a successful run: six commentary selections, one summary ranking, one grounded Q&A selection, and two moderation decisions. It verifies stored commentary and the three summary highlights, accepts friendly chat, rejects harassment, and checks refusal of an unsupported external question. Existing accounts, scores and database files are untouched.

The validation process explicitly allows its 10 test requests (7 background); the running app keeps the more conservative 8/4 defaults. Stop other local instances before provider validation so they do not compete for the same account quota. This is a feature check, not sustained-workload validation; it can still fail when the provider account is rate limited.

The JSON report lists six checks with pass/fail results and timings. Missing credentials, invalid responses, local fallbacks in provider checks, or failed checks produce a nonzero exit code. Logs exclude credentials and raw provider responses. A passing result verifies the configured provider at that time; record it in `TASKS.md` before checking off external AI validation or G2. It does not verify public deployment. `npm test` tests this validation workflow against a local HTTP fixture without contacting a real provider.

### Preventing invented statistics

- Deliveries, scoring, roles and prediction settlement are entirely server-owned.
- Every ball immediately receives commentary rendered from that ball's data. The feed is broadcast before background AI work starts. A bounded queue with two workers lets the provider select a grounded commentary option; the server accepts only a valid option index. The provider cannot add an invented shot, player or number.
- Ask the match builds facts from stored match state and deliveries. Supported intents cover score, top scorer, wickets, boundaries, run rates, chase target, batting pair, most recent bowler, last ball, summary and result. Unknown topics and historical/external facts are refused.
- The model can select a fact ID, never supply the displayed statistic. The server renders the selected fact. An invalid selection or provider failure uses the deterministic supported answer. Responses include `asOfSeq` so fans know the snapshot they describe.
- Innings summaries contain three stored-data highlights. A configured LLM may rank those highlights; it cannot fabricate new ones. Stored provider-ranked highlights were verified against Groq on 2026-12-25.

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
| `GET /api/status` | None | AI configuration mode, local AI budgets/cooldown (`aiRateLimit`), and simulator interval |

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
npm run test:reconnect
npm run test:e2e
```

Run `npm run test:provider` separately after configuring real provider credentials; it is intentionally excluded from `npm test`.

- Unit/contract tests cover auth, server roles, duplicate prediction races, lock on an opening wide, bucket boundaries, partial-innings settlement, chat moderation/rate limits, grounded AI selection, scoring/extras/free hits, restart recovery, ordered replay and 50-client fan-out.
- AI quota tests use a controlled clock and local provider fixtures: three minutes of delivery traffic, concurrent request reservation, background bursts, numeric/date/missing `Retry-After`, cooldown recovery, grounded Q&A fallback, fail-closed chat, and continued committed WebSocket deliveries without provider calls during cooldown. These do not contact Groq or establish sustained real-provider results.
- The standalone load test uses the real default 2.5-second simulator cadence, 50 clients and 10 deliveries. It creates an isolated in-memory server and reports delivery counts and latency.
- The reconnect command disconnects across multiple deliveries, resumes from the saved cursor, checks replay/live order and compares received scores with persisted HTTP history. Local verification is isolated and never calls the LLM.
- Lifecycle tests cover slow moderation reservations, shutdown during a request, occupied ports and malformed WebSocket URLs. Backup tests verify committed WAL data, source writability, integrity and refusal to overwrite files.
- Browser tests use isolated storage and an in-memory test server at port 3101, with a faster 500 ms simulator. They exercise desktop/mobile layouts, signup, predictions, two-tab chat, abuse rejection, Q&A, offline reload and replay. Voice and notification API controls use browser stubs; real speech recognition and notification delivery depend on browser support and permission.
- Browser tests use installed Windows Chrome/Edge when available. Else run `npx playwright install chromium`, or set `BROWSER_EXECUTABLE` to an installed Chromium browser. Screenshots go to ignored `artifacts/`; failure traces go to ignored `test-results/`.

Against a deployed URL, in PowerShell:

```powershell
$env:LOAD_TEST_URL = 'https://your-public-host.example'
npm run test:load
npm run test:reconnect
Remove-Item Env:LOAD_TEST_URL
```

`LOAD_CLIENTS` and `LOAD_BALLS` override the counts. Remote wall-clock latency needs synchronized client/server clocks. Local results are not evidence of public-network latency.

GitHub Actions runs the core, load, reconnect, build and browser checks using isolated data and no provider key. The workflow is included in `.github/workflows/ci.yml`; [run 51937558052](https://github.com/rajnesh34698/krikbuzz-project/actions/runs/51937558052) passed for application commit `e1aeabc` on 2026-12-26. Later revisions need their own CI result.

## Backup and restore

```sh
npm run db:backup
```

This reads the configured database using SQLite's online backup API, writes a new timestamped file under ignored `backups/`, and checks database integrity and foreign keys. It can run while the server is writing to WAL. It refuses to overwrite any existing destination. An explicit path can be supplied with `npm run db:backup -- backups/my-copy.sqlite`. Backups include accounts and sessions; keep them private and copy them to separate secure storage.

To restore, stop the server, preserve its current database and sidecar files, then copy the verified backup to a **new database filename** and set `DATABASE_PATH` to that path before restarting. Never replace a database while the server is running. Cached browser scores from a newer database may be ahead of a restored snapshot; the app resets the cursor and reloads it. Keep delivery history when restoring.

To prepare a shareable Windows release after building, run `powershell -NoProfile -File scripts/package-release.ps1`. The archive in `releases/` includes source, the production build, tests and documentation. Its explicit file list excludes `.env`, database files, backups, accounts, dependencies and Git metadata. Recipients need Node.js and internet access for `npm ci`.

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

The current hosting target is a **free development/demo on Render**. Run one Node Web Service for the API, simulator, WebSockets and built frontend. Follow the steps below; the checked-in template selects Free and creates no paid disk or separate database.

### Free Render demo: step by step

1. Open [Deploy this project on Render](https://render.com/deploy?repo=https://github.com/rajnesh34698/krikbuzz-project) and sign in to your Render account. This loads `render.yaml` from the published repository. If asked to authorize GitHub access, select `rajnesh34698/krikbuzz-project` and branch `main`.
2. If asked for a Blueprint name, enter `krikbuzz-demo`. Review the proposed `krikbuzz-live` **Node Web Service**: its compute plan must be **Free**, with no disk or other paid resources. See [Render's quick-deploy documentation](https://render.com/docs/deploy-to-render).
3. Keep the settings supplied by the template:

   | Setting | Value |
   | --- | --- |
   | Build command | `npm ci --include=dev && npm run build` |
   | Start command | `npm start` |
   | Health check path | `/api/health` |
   | `NODE_VERSION` | `22.19.0` |
   | `NODE_ENV` | `production` |
   | `HOST` | `0.0.0.0` |
   | `DATABASE_PATH` | `./data/krikbuzz.sqlite` |
   | `LLM_BACKGROUND_REQUESTS_PER_MINUTE` | `0` |

   `NODE_ENV=production` selects the optimized app runtime; the service remains a free development demo. Leave `LLM_API_KEY` unset for initial deployment: commentary, Q&A and moderation work locally without an external provider.
4. Apply the Blueprint to start deployment. Open the resulting service, watch its deployment logs, and wait for **Live**. No local `.env` upload is needed. In particular, do not copy its localhost `ALLOWED_ORIGINS`; the app automatically uses Render's assigned HTTPS origin.
5. Open the service's `https://…onrender.com` URL. Create a new fan account using **Join the stands**, then try the scoreboard, predictions, chat and Ask the match. Your computer's accounts and `.env` are not uploaded. Visit `<your-service-url>/api/health`; it should return `{"status":"ok"}`.
6. Share the public URL for verification. Run the remote load/reconnect commands above before marking those tasks complete. Future code updates are deployed manually from the service's **Manual Deploy** menu.

**Free-host limits:** after 15 minutes without inbound traffic, the service sleeps; waking takes about a minute. Hosted SQLite data, including accounts and scores, is lost on restart, redeploy or sleep. Free services cannot attach a persistent disk. Use disposable demo accounts. Usage quotas apply, and bandwidth/build overages can be billed when a payment method is present; check Billing usage and spend controls. See [Render's free-service limits](https://render.com/docs/free). This configuration does not satisfy durable hosting or an always-on demo requirement.

Optional real AI: after the demo works, add your existing `LLM_API_KEY` privately under the service's Environment settings, then save/redeploy. The template already supplies the Groq base URL and model. Keep background requests at `0` to reserve quota for interactive features. Provider quotas and pricing are separate from Render; local mode needs no key. Never paste a key into GitHub or chat.

Hosted signup creates fans only. Admin creation remains a local operator action; the free service has no shell access for that script. After a hosted data reset, reload the page and create a fresh demo account.

The template has been reviewed against current documentation but has not been applied to a hosting account or validated by Render's API. No public deployment is claimed. See [TASKS.md](TASKS.md) for remaining verification.

### Optional self-hosting with persistent storage

If durable accounts and continuous simulation are needed later, use one always-on Node service with WebSocket support, HTTPS termination and persistent storage. Static-only hosts and short-lived serverless functions cannot run the simulator/hub.

```sh
docker build -t krikbuzz-live .
docker run --env-file .env -e HOST=0.0.0.0 -p 3001:3001 -v krikbuzz-data:/app/data krikbuzz-live
```

Set `ALLOWED_ORIGINS=https://your-public-host.example` to the exact frontend origin. The Dockerfile sets `HOST=0.0.0.0` and `DATABASE_PATH=/app/data/krikbuzz.sqlite`; keep these values when deploying. If a trusted reverse proxy supplies client IPs, set `TRUST_PROXY=true` only with one controlled proxy hop. Forward `/ws` upgrades and use a timeout longer than the 25-second heartbeat interval. Keep a single replica. Back up SQLite consistently using its backup tooling or a stopped service; copying only the main file during WAL writes is insufficient.

The Docker recipe is provided but has not been built or deployed in this workspace. Public hosting, public-network load results and Redis scaling remain in [TASKS.md](TASKS.md).

## Offline, voice and wicket alerts

After the production app loads online, its service worker caches the app shell and assets. Local storage keeps the latest scorecard and recent deliveries. Offline screens identify saved data and reconnect with replay when connectivity returns. Mutations need a network connection and are never queued silently.

Voice input uses the browser's Speech Recognition API where available. Opt-in wicket notifications work while the page is open; these are foreground browser notifications, **not background Web Push**. HTTPS or localhost and browser permissions are required for these features.
