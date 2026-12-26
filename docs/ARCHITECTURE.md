# How Stage Floor works

Stage Floor is a React client for T3 Code. A canvas shows project activity, while the timeline, terminal and approvals use the same underlying threads. The sandbox uses a local adapter with sample data. Live repositories, worktrees, terminals and provider access stay under T3 Code’s control.

## Starting a session

On a fresh browser visit there is no automatic connection to local services. The Windows app and `pnpm studio` can initialize a local session. An explicitly saved connection takes priority when reconnect is enabled. Choosing the offline sandbox pauses automatic connections.

The browser stores preferences and sandbox data under `stage-floor:workspace:v1`. Saved profiles can include access tokens. The service worker caches the app shell and its static assets. It does not cache API responses or open socket connections.

## T3 Code transport

`src/transport/t3code-adapter.ts` opens and reopens the connection to `/ws`, with authentication and short-lived WebSocket tickets. Secondary connections use host-specific identifiers so actions return to the correct server.

What is sent over the connection is in `src/transport/t3/rpc/`. `session.ts` numbers the Effect-RPC v2 requests, matches the answers and gives up on late ones. `shell-mirror.ts` keeps the local copy of projects and threads, and `thread-streams.ts` follows the open thread, the threads on the wall and running commands. The other files hold one group of requests each: `turns.ts`, `threads.ts`, `projects.ts`, `git.ts`, `previews.ts`, `terminal.ts` and `server.ts`.

The parts that need no open connection are in `src/transport/t3/`: `wire.ts` (message shapes and frames), `connection.ts` (addresses, pairing and tokens), `shell.ts` (projects, threads, models, usage and schedules), `timeline.ts`, `diffs.ts` and `previews.ts`.

| Domain | RPC / Command Tags |
|---|---|
| Discovery & Live Catalog | `server.getConfig`, `server.getUsageSummary`, `tools.list`, `scheduledTasks.subscribe`, `scheduledTasks.upsert`, `scheduledTasks.setEnabled`, `scheduledTasks.runNow`, `scheduledTasks.delete` |
| Shell & Thread Streams | `orchestration.subscribeShell`, `orchestration.subscribeThread` |
| Turn & Mode Dispatch | `thread.create`, `thread.stop`, `message.dispatch` (with `sourcePlanRef`), `thread.interaction-mode.set`, `thread.model-selection.set`, `thread.runtime-mode.set` |
| Approvals & Questions | `runtime-request.respond` (`decision` or `answers`), `thread.user-input.dismiss` |
| Workspace & Git | `projects.searchEntries`, `review.getDiffPreview`, `git.runStackedAction`, `checkpoint.rollback`, `vcs.removeWorktree` |
| PTY Streaming | `terminal.attach`, `terminal.write` / live stream chunks mapped into `@xterm/xterm` |

## State and views

`src/App.tsx` puts the screen together. What it shows is in `src/app/`:

- `studio-state.ts` calls the state hooks in order: navigation, dialogs, workspace, threads, connection, services and the lists worked out from them (`studio-model.ts`). `transport-events.ts` has one function for each message from a server.
- `actions/` holds what a user can do, grouped by subject. The functions keep their identity between renders and always act on the current state.
- `views/` has one file for each page, bar and group of dialogs. They receive the state as `studio` and the functions as `actions`.
- `composer.tsx` keeps the message being written, and `notices.ts` the toast and the last event. Only the views that read them are drawn when they change.

Large and repeated views are drawn again only when something they show has changed. Give them values and functions that stay the same: `useStableActions` for handlers, `useSame` for lists that are worked out again after every message. The browser tests fail if typing one letter draws much more than the composer, if an update from the server does not reach the screen, or if an update for another room paints the open one.

## Studio rendering

- `collision.ts` maps a 480 × 272 pixel room to a 60 × 34 navigation grid. Characters use A* to walk around furniture.
- `sprites-tall.ts` draws the crew, seated poses and portraits. `worlds.ts` handles the four studio environments, mountain scene and changing light.
- `suites.ts` groups projects and adds another wing after twelve seats. `canvas-clock.ts` manages redraws, visibility and reduced motion.
- The terminal view loads separately. The production build includes its chunk in the offline cache.

## Local Hive

`server/hive-mcp/db.mjs` uses Node’s built-in SQLite, write-ahead logging and FTS5. The default database is `~/.stage-floor/hive.db`. Set `STAGEFLOOR_HIVE_DB` for an isolated database.

The studio uses the HTTP service on `127.0.0.1:3774` by default. External MCP clients use JSON-RPC over standard input and output. Both can work with the same local database.

The 15 MCP tools are grouped by purpose.

| Purpose | Tools |
| --- | --- |
| Notes | `pin_fact`, `search_facts`, `list_facts` |
| Tasks | `list_tasks`, `create_task`, `claim_task`, `advance_task`, `edit_task`, `delete_task` |
| Handoffs | `post_handoff`, `read_inbox`, `ack_handoff` |
| Activity | `report_status`, `record_cron_run`, `get_recent_runs` |

## Native clients

The Tauri shell shares the production web interface. Windows adds a tray menu, desktop shortcuts, notifications and local service management. Android uses a separate launcher and pairs with an existing server. See [native build steps](DEVELOPMENT.md) and [the data boundary](../SECURITY.md).
