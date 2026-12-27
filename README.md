# Krikbuzz Live

A cricket match centre where fans follow ball-by-ball scores, predict the next over, compete on a leaderboard, chat and ask questions about the match.

**[Open the demo](https://krikbuzz-live-kwa6.onrender.com)** · **[Architecture and API](architecture.md)**

This project runs a **simulated India–Australia T20 match**. It is a development/demo application; it does not fetch official live cricket scores. A new delivery is generated every 2.5 seconds while the server runs, and completed games restart automatically.

## Features

| Feature | What it does |
| --- | --- |
| Live scorecard | Runs, wickets, overs, extras, run rate, batting and bowling statistics |
| Delivery feed | Ordered WebSocket updates, filters and missed-ball replay after reconnecting |
| Fan accounts | Signup, login, logout and server-enforced roles |
| Predictions | Choose `0-5`, `6-10` or `11+` runs for the next available over; earn leaderboard points |
| Match chat | Realtime messages, moderation and a five-message limit per ten seconds |
| Match intelligence | Grounded commentary, match Q&A and three-highlight innings summaries |
| Offline scorecard | Saved scorecard and app shell with a visible offline state |
| Responsive interface | Desktop/mobile layouts, keyboard controls and connection status |

The app works without an AI key using labeled, deterministic local responses. An optional compatible LLM provider can select grounded commentary and answers and moderate chat. It never owns scores or prediction results.

## Technology

React 19 and Vite on the client; Node.js 22.19+, Express 5 and `ws` on the server; built-in SQLite with WAL for storage. Tests use Node's test runner and Playwright. One Node process serves the built frontend, HTTP API and WebSocket feed.

## Run locally

1. Install **Node.js 22.19 or newer** and Git.
2. Clone the project and install its locked dependencies:

   ```sh
   git clone https://github.com/rajnesh34698/krikbuzz-project.git
   cd krikbuzz-project
   npm ci
   ```

3. Copy [.env.example](.env.example) to `.env` **only if `.env` does not already exist**. The example works without credentials; leave `LLM_API_KEY` empty for local mode.
4. Start the app:

   ```sh
   npm run dev
   ```

5. Open **http://127.0.0.1:5173**. The API runs on port 3001; Vite proxies `/api` and `/ws`. Stop the processes with Ctrl+C.

On Windows, you can instead double-click **[Start-Krikbuzz.cmd](Start-Krikbuzz.cmd)**. It installs missing dependencies, builds and serves the app at **http://127.0.0.1:3001**. It preserves an existing `.env` and database. Stop any existing server on port 3001 before using it.

To serve a compiled build yourself:

```sh
npm run build
npm start
```

Open **http://127.0.0.1:3001**. The built app enables the offline service worker; development mode does not. Node 22 may print an experimental warning for its built-in SQLite module.

## Try the application

1. Open the local or hosted app and watch the score and delivery feed change.
2. Choose **Join the stands** and create a fan account. No shared accounts or passwords are bundled.
3. Predict the next available over. Predictions lock on its first delivery, including a wide or no-ball. Exact guesses earn 10 points; an adjacent bucket earns 3; other guesses earn 0.
4. Send a friendly chat message. Open another browser tab to see the same live feed and chat.
5. In **Ask the match**, try “What is the current score?” or “Who is the top scorer?” Answers use stored match facts. Unsupported historical or external questions are refused.
6. After loading the compiled app online, disconnect briefly and reconnect. The saved scorecard remains visible offline and missed deliveries replay when the connection returns.

Public signup always creates a fan. Admin creation is a local operator action; see [roles and security](architecture.md#roles-and-security).

## Configuration

Keep private values in `.env` locally and in the hosting service's environment settings when deployed. Never commit `.env` or copy localhost settings into Render.

| Variable | Local default / purpose |
| --- | --- |
| `PORT` | `3001`; hosted services can inject their own port |
| `HOST` | `127.0.0.1`; Render uses `0.0.0.0` |
| `DATABASE_PATH` | `./data/krikbuzz.sqlite`; initialized automatically |
| `ALLOWED_ORIGINS` | Local frontend origins; omitted on Render so its assigned HTTPS origin is used |
| `SIMULATOR_ENABLED` | `true`; set `false` for controlled API testing |
| `BALL_INTERVAL_MS` | `2500`; configured values are constrained to 100–3000 ms |
| `LLM_API_KEY` | Empty enables local mode; set privately for provider calls |
| `LLM_BASE_URL` | `https://api.groq.com/openai/v1` |
| `LLM_MODEL` | `openai/gpt-oss-120b` |
| `LLM_TIMEOUT_MS` | `6000` |
| `LLM_REQUESTS_PER_MINUTE` | `8` shared provider calls per process |
| `LLM_BACKGROUND_REQUESTS_PER_MINUTE` | `4` locally; the Render template uses `0` to conserve provider quota |

Restart after changing local settings. The server provides immediate local commentary and summaries; background LLM work can enhance them later. Setting the background budget to `0` keeps those features local while allowing provider-backed Q&A and moderation.

**If the provider returns 429:** allow its quota/cooldown to recover. The app honors `Retry-After`, keeps deliveries running and falls back to local match answers. When a provider is configured but moderation is unavailable, chat returns HTTP 503 until moderation can run. Request budgets do not override a provider's token/day limits. `/api/status` shows configuration mode and cooldown; `ai: "llm"` alone does not prove a successful provider call.

## Verification

| Command | Purpose |
| --- | --- |
| `npm test` | Core, API, persistence, replay, role, scoring, AI fixture and backup tests |
| `npm run build` | Compile the frontend |
| `npm run test:load` | Isolated 50-client delivery fan-out and latency measurement |
| `npm run test:reconnect` | Disconnect, replay missed deliveries, then verify live updates |
| `npm run test:e2e` | Build and run desktop/mobile browser checks |
| `npm run test:provider` | Optional real-provider validation using the configured credentials |

Core, local load/reconnect and browser tests use isolated storage and do not call the real AI provider. Browser tests use installed Windows Chrome/Edge when available; otherwise run `npx playwright install chromium`. `BROWSER_EXECUTABLE` can select another Chromium executable.

Provider validation is separate: it requires credentials and makes ten provider requests on a successful run. It fails if local fallback masks a failed provider feature. Run it only when account quota is available.

Recorded verification before submission:

- **48/48 core tests** and the frontend build passed on 2026-12-27.
- **10/10 desktop/mobile browser checks** passed locally on 2026-12-25.
- Local load test: **50 clients, 500/500 deliveries**, no duplicates or ordering errors; p95 34 ms and maximum 37 ms.
- Local reconnect test passed with missed deliveries replayed in order.
- Six real Groq feature checks passed on 2026-12-25; sustained provider use remains unverified after a later quota cooldown.
- Public homepage, health and status endpoints returned HTTP 200 on 2026-12-26. Public browser and load/reconnect verification remain pending.

[GitHub Actions](https://github.com/rajnesh34698/krikbuzz-project/actions) runs core, load/reconnect, build and browser checks without provider credentials. Local latency results do not establish public-network performance.

To check a deployed instance in PowerShell:

```powershell
$env:LOAD_TEST_URL = 'https://krikbuzz-live-kwa6.onrender.com'
npm run test:load
npm run test:reconnect
Remove-Item Env:LOAD_TEST_URL
```

Remote latency measurements require synchronized client/server clocks. `LOAD_CLIENTS` and `LOAD_BALLS` override the load test's counts.

## Free Render deployment

The published demo uses the single-service [render.yaml](render.yaml) configuration. To deploy your own copy:

1. Open [Deploy to Render](https://render.com/deploy?repo=https://github.com/rajnesh34698/krikbuzz-project), sign in and select the repository's `main` branch if prompted.
2. Review the Blueprint: one **Node Web Service**, **Free** plan, no disk or separate database. Use a name such as `krikbuzz-demo` for the Blueprint.
3. Keep the supplied build command (`npm ci --include=dev && npm run build`), start command (`npm start`) and health path (`/api/health`). `NODE_ENV=production` selects the compiled runtime; hosting remains Free.
4. Deploy and wait for **Live**, then open the assigned `onrender.com` URL. No AI key is required for the initial demo.
5. For real AI, add only your private `LLM_API_KEY` under the service's **Environment Variables**, then **Save and deploy**. The template already supplies the Groq base URL and model. See [Render's environment-variable guide](https://render.com/docs/configure-environment-variables).

For the existing project service, use **Manual Deploy → Deploy latest commit** when app changes need to go live; creating a second service is unnecessary. Code pushes do not automatically redeploy this template. Leave `ALLOWED_ORIGINS` unset unless configuring a custom frontend origin.

**Free hosting is temporary:** the service sleeps after 15 minutes without inbound traffic and can take about a minute to wake. SQLite accounts, scores and chat reset on restart, redeploy or sleep. Free services cannot attach a persistent disk. Usage limits apply; payment-enabled accounts can incur bandwidth/build overages. See [Render's free-service limits](https://render.com/docs/free). Use disposable demo accounts.

## Project structure

```text
client/             React interface, API client and reconnect state
server/             Express API, scoring, SQLite, authentication, AI and WebSockets
public/             App icon, manifest and offline service worker
scripts/            Development, admin, backup, verification and packaging commands
tests/              Node tests and Playwright browser scenarios
.github/workflows/  Continuous integration
.env.example        Credential-free local settings
render.yaml         Free Render demo configuration
Dockerfile          Optional container recipe
README.md           Setup, demo, testing and deployment guide
architecture.md     Design, data model, API and scaling tradeoffs
```

## Backup and submission package

`npm run db:backup` creates an online, integrity-checked SQLite backup under ignored `backups/`. It includes committed WAL data and refuses to overwrite an existing destination. Keep backups private: they contain accounts and sessions. To restore, stop the app, preserve the existing database, copy the backup to a **new filename**, and update `DATABASE_PATH` before restarting.

To create a clean source/build submission ZIP on Windows:

```powershell
npm run build
powershell -NoProfile -File scripts/package-release.ps1
```

The archive is written to `releases/`. It includes source, the compiled client, tests, deployment files and these two guides. It excludes credentials, accounts, databases, backups, dependencies, Git metadata, generated test reports and local working notes. Recipients still need Node.js and `npm ci`. Submit the generated archive or the GitHub repository rather than compressing your entire working directory.

## Scope and limitations

- Simulation provides the match data; integrating an official cricket feed is future work.
- SQLite storage and WebSocket rooms support **one server instance**. Redis/shared database scaling is not implemented.
- The simulator covers common scoring cases, not every cricket dismissal or rule variation.
- AI answers are restricted to supported stored facts, and provider quota can limit availability.
- Voice input and foreground wicket notifications depend on browser support and permission. Their controls are stub-tested; real microphone/OS notification validation remains pending.
- The optional Docker recipe is supplied but has not been built in the development environment.

See [architecture.md](architecture.md) for data flow, API details and the changes a larger deployment would require.
