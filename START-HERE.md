# Use Krikbuzz Live

The local project is ready. It includes live simulated cricket, accounts, predictions, leaderboard, chat, match Q&A, commentary, innings summaries and an offline scorecard.

## Open it on this computer

If `npm run dev` is already running, open **http://127.0.0.1:5173**.

For a fresh start on Windows:

1. Install Node.js **22.19 or newer** if it is not installed.
2. Extract the release ZIP if using the packaged copy.
3. Double-click **Start-Krikbuzz.cmd**. It installs missing packages, builds the app and starts the server. Keep its window open.
4. Open **http://127.0.0.1:3001**. Choose **Join the stands** to create a fan account.

If port 3001 is already in use by this project, use the running app or stop that server with Ctrl+C before using the launcher. Changing `PORT` in `.env` changes the production URL. Development uses port 5173.

Your existing `.env`, accounts and database are preserved. A shared release excludes them. On a new computer the launcher copies `.env.example` only if `.env` is absent. The app works in local mode without an API key.

## What has passed

- 48 core/contract tests, including scoring, authentication, predictions, chat, AI quota handling, lifecycle, backup and Render origin checks.
- 10 desktop/mobile browser checks, including signup, chat, predictions, offline reload and reconnect.
- 50 simultaneous clients: 500/500 deliveries, no duplicates, maximum local latency 37 ms.
- Reconnect command: missed deliveries replayed in order and matched persisted scores.
- Production build. Earlier real Groq feature validation passed all six checks on 2026-12-25.
- GitHub Actions passed on 2026-12-26 for application commit `e1aeabc`, including the core, load/reconnect and browser/build checks on Ubuntu.

These are local results. Browser voice/notification permissions were tested with stubs; actual microphone recognition and operating-system alerts still need device testing.

## If AI shows 429 or chat is temporarily unavailable

The provider is limiting requests. The app now respects its cooldown and limits background calls. Scoring and local match answers continue; chat waits for moderation to become available. During final checks the configured Groq account was still returning a cooldown, so sustained live-provider operation is not marked complete.

Wait for the provider quota to reset or review your account's limits. To save quota, you may set `LLM_BACKGROUND_REQUESTS_PER_MINUTE=0` in your private `.env`, then restart. This keeps commentary local and reserves calls for interactive features. Never paste your API key into source files or public chat.

## Sharing and hosting

The ZIP is a source/build delivery; dependencies install on the recipient's computer. See [README.md](README.md) for setup, backup, APIs and deployment.

The requested hosting target is a **free development/demo on Render**. Follow [the step-by-step deployment guide](README.md#free-render-demo-step-by-step). `render.yaml` selects Free, creates no paid disk and needs no AI key. Your Render account is ready; public deployment and public load/reconnect verification remain pending.

The free service sleeps when idle, and its hosted accounts and match data reset on restart, redeploy or sleep. Use it for disposable demonstrations. Your local database remains separate. Persistent hosting is deferred; optional Redis scaling is unfinished and unnecessary for this single-instance demo.

The current checklist and exact next steps are in [TASKS.md](TASKS.md).
