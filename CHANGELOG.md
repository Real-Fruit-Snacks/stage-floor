# Changelog

All notable changes to `stage-floor` are documented in this file.

## 0.1.0 (2026-12-06)

### Studio Floor & Visual Engine
- Added Building Directory HQ grouping active `t3code` repositories into color-coded floors with live miniature studio cutaways, right-click floor renaming, and elevator navigation.
- Built a `16x16` pixel-art 2D studio canvas with `60x34` A* obstacle pathfinding, 6 bullpen desks, 6 War-Room overflow seats, automatic multi-wing scaling for 13+ agents, Hide Settled filter, and four architectural studio themes (`Cyclorama Studio`, `Starbridge Deck`, `Broadcast Control`, `Alabaster Loft`).
- Added recessed architectural studio windows with time-of-day sky gradients (dawn, day, dusk, night), silhouette skylines, and enlarged `14x13` integer-scaled agent headshot portraits.
- Built a two-column Character & Thread Builder (`+ Spawn`) with live sprite/portrait previews, hair/skin/shirt/pants/accent swatches, gear toggles, presets, and per-thread persisted custom appearances.

### T3 Code Protocol & Native Agent Workflow
- Implemented `T3CodeTransport` over Effect-RPC v2 (`/ws`) with bearer-to-`wsTicket` authentication, shell/thread/terminal stream subscriptions, live server catalog hydration (`server.getConfig`, `tools.list`, `scheduledTasks.subscribe`), and capped reconnect backoff.
- Wired interactive `user_input_request` cards (`runtime-request.respond`, `thread.user-input.dismiss`) across Thread Timeline, Approval Inbox, and Classic Split.
- Added Plan Mode (`thread.interaction-mode.set`) with structured `todo_list` and `proposed_plan` cards (`Approve & Implement Plan` via `sourcePlanRef` and `Request Changes`).
- Added `/` skill & Studio command autocomplete plus `@file` workspace mention search (`projects.searchEntries`) across all composers.
- Added mid-thread Model, Thinking effort, and Supervision mode switching (`thread.model-selection.set`, `thread.runtime-mode.set`) and Git Diff preview with durable checkpoints.

### Operator Console, Hive MCP & Packaging
- Added Studio and Classic Split layouts, `@xterm/xterm` Terminal Deck with ANSI handling, Unified Approval Inbox, Director Role Tiers with 429 soft-cap failover, Tasks Kanban, and local Field Capture attachments.
- Added `stagefloor-hive` local SQLite FTS5 + WAL server exposing 15 Stdio MCP tools (`pin_fact`, `search_facts`, `list_facts`, `list_tasks`, `create_task`, `claim_task`, `advance_task`, `edit_task`, `delete_task`, `post_handoff`, `read_inbox`, `ack_handoff`, `report_status`, `record_cron_run`, `get_recent_runs`) and a hardened localhost HTTP API with Host, CORS, `Content-Type: application/json`, and payload-size guards.
- Packaged Windows x64 installer (Tauri v2), Android ARM64 APK, and installable offline PWA with explicit `LX 263` dark default and opt-in `LX 512` light mode.
