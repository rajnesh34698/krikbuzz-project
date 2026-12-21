# Working on Krikbuzz Live

- Read `TASKS.md` and `README.md` when starting or resuming work.
- Keep `TASKS.md` current as tasks are implemented and verified. Preserve unfinished tasks and add a concrete handoff before stopping.
- Do not mark real-provider AI validation, public deployment, Redis scaling or bonus features complete without verifying them.
- Use Node 22.19+; the server uses built-in SQLite. Never overwrite the user's `.env`, database, or existing accounts.
- Keep secrets out of source control and logs. Public signup always creates a fan. Admin creation is a local operator action.
- Scores, prediction locks, roles and statistics must be server-owned. Commit deliveries before broadcasting. Keep AI work off the delivery path.
- Run meaningful core tests with `npm test`; run `npm run build` for client changes. Browser and load test commands are documented in README.
