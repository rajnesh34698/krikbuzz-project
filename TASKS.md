# Krikbuzz Live — build checklist

Last updated: 2026-12-26 (Asia/Kolkata)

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
- [x] Limit shared AI requests, reserve interactive capacity, and honor provider 429 cooldown without blocking deliveries (controlled-clock and local-provider tests).
- [x] M7: Responsive live scoreboard, delivery feed, prediction card, leaderboard, chat, Ask the match, and auth UI.
- [x] M7: Loading/empty/error states, keyboard support, labels, live announcements, offline and reconnect status.
- [x] Contract, scoring, prediction boundary, moderation, auth/roles and replay tests.
- [x] 50-client fan-out verification with measured delivery latency.
- [x] Production build and end-to-end smoke checks.
- [x] README: setup, API contract, credentials setup, architecture, replay, AI guardrails, scale limitations, deployment, walkthrough.
- [x] Harden slow moderation, shutdown and malformed WebSocket handling; verify regression tests.
- [x] Add and verify consistent SQLite backup and standalone reconnect commands.
- [x] Prepare Windows launcher, release packaging, CI workflow and hosting template (current Render target: free demo; cloud execution remains unverified).
- [x] Configure Render Free without a paid disk or required provider key, document temporary storage and step-by-step deployment, and rerun core tests/build.

## Optional enhancements

- [ ] G1: Redis pub/sub across two instances (only mark complete with a verified shared-storage topology).
- [x] G2: Persisted innings summary with 3 grounded highlights (local and Groq-ranked stored highlights verified on 2026-12-25).
- [x] Bonus: Offline scorecard via PWA/service worker.
- [ ] Bonus: Browser voice input for Ask the match (where supported).
- [ ] Bonus: Opt-in wicket notifications while the app is open.
- [ ] Deferred by user (2026-12-26): deploy to a WebSocket-capable public host with persistent storage. The requested free Render demo uses temporary SQLite storage and does not satisfy this earlier requirement.

## External validation / delivery

- [x] Add an isolated `npm run test:provider` workflow and verify it against a local HTTP provider fixture, including rejection of fallback and invalid outputs. This is preparation, not real-provider validation.
- [x] Configure a real LLM key and verify commentary, moderation, and Q&A against the provider (Groq, `openai/gpt-oss-120b`, six checks passed on 2026-12-25).
- [x] Deliver a credential-free source/build ZIP and smoke-test its extracted server and production assets.
- [ ] Verify sustained real-provider use after the account quota recovers (provider cooldown observed during final checks).
- [ ] Deploy the requested free development/demo to Render and verify public browser flows. Accept disposable hosted data; persistent hosting is deferred above.
- [ ] Repeat fan-out and reconnect verification against the public URL.

## Architecture decisions

- Local full-stack repository. React/Vite frontend; Node 22.19+ with Express and `ws`; built-in SQLite (WAL) for a single-instance deployment.
- Server owns all scores, roles, deadlines, prediction settlement, and event sequences.
- Every delivery is committed before broadcast. WebSocket replay and live subscription are serialized on the same event loop.
- SQLite is appropriate for a demonstrable single-instance service. Horizontal deployment requires shared durable storage and pub/sub; do not claim multi-instance readiness without that work.
- LLM credentials are environment variables only. Local fallbacks keep the demo functional but are not represented as live LLM calls.

## Handoff

Status: Required local features are implemented and verified. The production build is available in `dist/`. Public deployment is still pending. Source repository: https://github.com/rajnesh34698/krikbuzz-project.

Current scope (2026-12-26): the user explicitly requested free development/demo hosting and step-by-step instructions, superseding the earlier paid/persistent Render proposal. `render.yaml` now selects `plan: free`, has no disk, uses `./data/krikbuzz.sqlite`, and requires no LLM key. Background provider requests default to zero in this template. Local deterministic AI keeps the demo usable without provider calls. `NODE_ENV=production` is retained for the optimized hosted runtime, not a paid plan. README and START-HERE now explain deployment, idle sleep, temporary accounts/data, usage limits and optional provider configuration. Free Render does not satisfy persistent hosting or continuous availability; those claims remain unverified/deferred. The local `.env`, database and accounts were not changed.

Free-demo verification (2026-12-26): `npm test` passed 48/48, exit 0; `npm run build` passed, exit 0. Reviewed the template against Render's current free-service and Blueprint documentation. Confirmed the server honors injected `PORT`, creates the SQLite parent directory and exposes provider-independent `/api/health`. No application code changed. No Render API validation or public deployment has occurred. The deployment instructions use the published repository's Blueprint link; no cloud resources are created by this local change.

Deployment preparation (2026-12-26): the user confirmed their Render account is ready. The Render connector was found but was not yet connected; a connection prompt was supplied. The app now uses Render's assigned `RENDER_EXTERNAL_URL` when `ALLOWED_ORIGINS` is absent, avoiding a guessed hostname during first deployment. An explicit origin list still takes priority. HTTP and WebSocket integration tests verify both cases and rejection of unrelated origins. `npm test` passed 48/48, exit 0. No client code changed in this follow-up. The GitHub remote was checked at `dae6d45` before publication, matching the local base; the 48 source candidates passed checks for private runtime paths and configured secret values. The local `.env` and accounts were preserved. The December 25 ZIP remains the earlier release snapshot; GitHub now carries the deployment update.

Publication verified (2026-12-26): pushed application/deployment commit `e1aeabccff9df1d856f649d80262f73dd787ea42` to `origin/main`. [GitHub Actions run 51937558052](https://github.com/rajnesh34698/krikbuzz-project/actions/runs/51937558052) completed successfully, including dependency installation, core tests, load/reconnect checks, production build and desktop/mobile browser tests on Ubuntu. This following documentation-only handoff commit uses `[skip ci]`; no application changes follow that verified code commit. The local server was not reachable at port 3001 during the final check, so start it before local viewing. Public deployment remains unverified.

Connection update (2026-12-26): the user confirmed Render is connected in ChatGPT, and the plugin directory reports Render installed. However, the current IDE session still exposes no Render deployment tools. Do not repeat the earlier claim that the user has not connected Render or ask them to connect again. The README includes a direct deployment link using the published repository's `render.yaml`. Follow the current free-demo instructions, then obtain the public URL for verification here. No Render service, workspace, deployment or billing action has been inspected or created from this IDE session.

Earlier delivery request: finish the project and deliver it. Added `Start-Krikbuzz.cmd`, `START-HERE.md`, an online SQLite backup command, public-compatible reconnect verification, a GitHub Actions workflow, a Render deployment template, and a script that packages source/build files without credentials or runtime data. Delivered archive: `releases/Krikbuzz-Live-20261225-155728.zip`. This archive predates the current free-host configuration; use GitHub for deployment.

Verified changes on 2026-12-25:

- Fixed chat admission for moderation that takes longer than ten seconds: in-flight requests retain unique reservations, denied messages free only their own slot, and successful messages use their completion timestamp.
- Made application shutdown idempotent and prevented pending authentication/moderation from using closed storage. Startup now handles occupied ports. Malformed WebSocket URLs return 400 instead of throwing out of the upgrade handler.
- Fixed voice input remaining in a listening state when recognition ends immediately; microphone startup and notification permission failures now display recoverable messages.
- Added SQLite online backup with exclusive destinations and integrity/foreign-key verification. Tests prove committed WAL data is included, source writes continue, existing backups are unchanged and invalid sources do not leave a misleading backup.
- Added reconnect verification against either an isolated local server or a public URL. The load script also rejects out-of-order arrivals and uses local AI in isolated mode.

Verification:

- `npm test`: 47/47 tests passed (35 top-level and 12 subtests), exit 0. Covers scoring/auth/roles, prediction races/locks, moderation, restart recovery, replay, AI budgets/provider fixtures, lifecycle and backups. Core fan-out: 500/500 deliveries, worst local latency 27 ms.
- `npm run test:load`: 50 clients, 500/500 deliveries, no duplicates or sequence errors; median 18 ms, p95 34 ms, max 37 ms at the default 2.5-second simulator cadence. Local measurement only.
- `npm run test:reconnect`: passed; disconnected across two deliveries, replayed both, then received live updates with no gaps/duplicates. Six received deliveries matched persisted scores.
- `npm run test:e2e`: 10/10 passed in installed Chrome, desktop and mobile viewports, exit 0 in 41.8 seconds. Includes signup, predictions, two-tab chat, abuse rejection, grounded Q&A/refusal, scorecard/filter controls, keyboard dismissal, responsive width, offline reload/reconnect and browser permission failure handling. This command also passed the production build with Vite 6.4.6. Screenshots were inspected. An earlier sandboxed run passed eight tests but required cleanup of its isolated server; the final run exited cleanly outside the sandbox.
- Running development frontend and API health both returned HTTP 200. Existing `.env`, accounts and persistent database were not overwritten; their simulator remains active.
- Release packaging passed: 53 files; no private runtime paths or configured secret values. The extracted package served its health endpoint, production HTML/JavaScript and a correct scored delivery with isolated in-memory storage, using the installed workspace dependencies. `git diff --check` passed. `TASKS.md` inside the archive is synchronized with this handoff.
- Earlier on 2026-12-25, `npm run test:provider` passed 6/6 against real Groq `openai/gpt-oss-120b`, exit 0, using isolated in-memory storage. All six commentary selections were stored as `llm`; the provider ranked exactly three stored summary highlights; Q&A selected the correct fact; friendly chat was accepted; harassment was blocked with 422; unsupported external questions were refused.
- The running Groq account was observed in provider cooldown during final checks (831 seconds remaining at observation). Sustained real-provider use is therefore NOT verified. Do not repeatedly run feature validation during cooldown or claim the quota issue is eliminated. Shared 8-total/4-background request budgets and Retry-After handling passed controlled-clock/local-provider tests; provider token/day quotas remain external.

Remaining work and exact next steps:

1. Use the free deployment link and step-by-step guide in README, verify the review shows Free with no paid resources, deploy, and obtain the public URL. If Render tools become available here, inspect existing services before creating anything. The user already connected Render in ChatGPT; tool availability in this IDE session remains the limitation. Keep the service single-instance and leave the AI key unset initially. Do not provision paid compute/storage under the current request.
2. After deployment, verify public signup, scoreboard, predictions, chat and Q&A, then set `LOAD_TEST_URL` and run `npm run test:load` and `npm run test:reconnect`. Record the public URL and measurements before checking off those tasks. The free service's filesystem resets on redeploy/restart/sleep; explain recreating demo accounts instead of claiming persistence. Durable hosting needs a separate future decision.
3. After the provider account quota recovers, stop competing instances and recheck real AI features and sustained usage. `LLM_BACKGROUND_REQUESTS_PER_MINUTE=0` can reserve provider quota for interactive features; the user's `.env` was intentionally left unchanged.
4. Optional: verify real microphone recognition and actual OS notification delivery on a supported device. Controls are implemented and stub-tested, but those device results are not claimed. Redis/shared durable storage remains unimplemented and is not required for this single-instance release.

Docker is unavailable here, so the Docker recipe remains unbuilt. The GitHub Actions workflow passed on the published application commit. Real-device bonuses, Redis scaling and public-network latency must remain unchecked.

Run locally: start `npm run dev`, then open http://127.0.0.1:5173. For a production-style local run, double-click `Start-Krikbuzz.cmd` and open http://127.0.0.1:3001. Stop any existing server on that port before launching another. See START-HERE.md and README.md.
