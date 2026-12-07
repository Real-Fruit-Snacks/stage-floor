# Architecture

`stage-floor` is a local-first thin client paired with an optional local SQLite FTS5 Hive MCP daemon.

```text
  t3code Server (local or private mesh)
    ├── HTTP Auth (/oauth/token + /api/auth/websocket-ticket/rpc -> wsTicket)
    └── Effect-RPC v2 WebSocket (/ws)
          │
          ▼
  stage-floor (React 19 + Canvas 2D + @xterm/xterm + Tauri v2)
    ├── Transport Layer (src/transport/t3code-adapter.ts)
    ├── 2D Studio Engine (src/engine/collision.ts, sprites-tall.ts, worlds.ts, suites.ts)
    ├── Operator Views (Thread, Diffs, PTY, Inbox, Routing, Kanban, Hive, Settings)
    └── Local Storage Persistence (appearance presets, floor labels, server profiles)
          │
          ▼ (127.0.0.1:3774 HTTP + Stdio MCP)
  stagefloor-hive (server/hive-mcp/)
    └── SQLite WAL + FTS5 (~/.stage-floor/hive.db)
```

## Transport Layer (`src/transport/t3code-adapter.ts`)

`T3CodeTransport` speaks T3 Code's Effect-RPC v2 framing (`Request`, `Chunk`, `Exit`, `Ack`, `Interrupt`) directly over `/ws`:

| Domain | RPC / Command Tags |
|---|---|
| Discovery & Live Catalog | `server.getConfig`, `server.getUsageSummary`, `tools.list`, `scheduledTasks.subscribe`, `scheduledTasks.upsert`, `scheduledTasks.setEnabled`, `scheduledTasks.runNow`, `scheduledTasks.delete` |
| Shell & Thread Streams | `orchestration.subscribeShell`, `orchestration.subscribeThread` |
| Turn & Mode Dispatch | `thread.create`, `thread.stop`, `message.dispatch` (with `sourcePlanRef`), `thread.interaction-mode.set`, `thread.model-selection.set`, `thread.runtime-mode.set` |
| Approvals & Questions | `runtime-request.respond` (`decision` or `answers`), `thread.user-input.dismiss` |
| Workspace & Git | `projects.searchEntries`, `review.getDiffPreview`, `git.runStackedAction`, `checkpoint.rollback`, `vcs.removeWorktree` |
| PTY Streaming | `terminal.attach`, `terminal.write` / live stream chunks mapped into `@xterm/xterm` |

## 2D Studio Engine (`src/engine/`)

- **`collision.ts`:** Defines the `60x34` navigation grid (`8x8 px` A* cells across the `480x272` virtual canvas; `16x16 px` pixel-art floor tiles = `30x17` base tiles), 6 bullpen desks, 6 War-Room overflow seats, solid furniture bounds, and A* pathfinding for autonomous crew choreography (coffee, server rack, conference table, water cooler).
- **`sprites-tall.ts`:** Renders tall multi-part pixel-art crew sprites across 4 directions, seated desk occlusion, and integer-scaled `14x13` portrait headshots (`28/56/84/112px`).
- **`worlds.ts`:** Draws four distinct studio palettes (`Cyclorama Studio`, `Starbridge Deck`, `Broadcast Control`, `Alabaster Loft`) and recessed architectural windows with time-of-day sky gradients (`dawn`, `day`, `dusk`, `night`) and skyline silhouettes.
- **`suites.ts`:** Computes per-repo floor directories, hybrid wing pagination (`12` seats per wing), and live miniature cutaways.

## Local Hive MCP (`server/hive-mcp/`)

- **Database (`db.mjs`):** Node built-in `node:sqlite` (`DatabaseSync`) with WAL journaling and an FTS5 index over pinned blackboard facts, Kanban tasks, and agent dispatches.
- **Stdio MCP (`mcp-protocol.mjs`):** JSON-RPC 2.0 server exposing 15 tools: `pin_fact`, `search_facts`, `list_facts`, `list_tasks`, `create_task`, `claim_task`, `advance_task`, `edit_task`, `delete_task`, `post_handoff`, `read_inbox`, `ack_handoff`, `report_status`, `record_cron_run`, and `get_recent_runs`.
- **Hardened HTTP API (`http-api.mjs`):** Loopback-only (`127.0.0.1`) API enforcing `Host` allowlists, explicit localhost/Tauri CORS origins, strict `Content-Type: application/json` (`415`) checks on write requests, UTF-8 validation, and `1 MiB` body limits.

## Desktop & Mobile Packaging (`src-tauri/`)

- **Windows x64:** Tauri v2 desktop wrapper with automatic local `stagefloor-hive` sidecar management, native notifications, and explicit CSP.
- **Android ARM64:** Tauri v2 Android APK plus installable PWA (`public/manifest.webmanifest`, `public/sw.js`) designed for `390x844` mobile viewports with zero horizontal overflow.
