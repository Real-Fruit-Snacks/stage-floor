# Usage Guide

`stage-floor` runs in Sandbox mode out of the box with interactive demo agents, and switches cleanly to any local or private-mesh `t3code` server once paired.

## Quick Start

### Desktop / Web Studio
```sh
pnpm install
pnpm studio
```
`pnpm studio` starts the `stagefloor-hive` localhost SQLite HTTP API (`127.0.0.1:3774`), the Vite web client (`127.0.0.1:5174`), and automatically attaches to or launches a local headless `t3code` daemon on `127.0.0.1:3773` if T3 Code is installed. Pass `--lan` to bind `t3code` and Vite for private-mesh devices, or configure ports/paths via `T3CODE_PORT`, `T3CODE_INSTALL_DIR`, `STAGEFLOOR_HIVE_PORT`, and `STAGEFLOOR_UI_PORT`.

### Prebuilt Binaries
Download the Windows x64 installer (`Stage-Floor_0.4.0_x64-setup.exe` or `Stage-Floor_0.4.0_x64_en-US.msi`) or Android ARM64 APK (`Stage-Floor_0.4.0_android-arm64.apk`) from [GitHub Releases](https://github.com/Real-Fruit-Snacks/stage-floor/releases/latest) and verify against `SHA256SUMS.txt`.

## Connecting a `t3code` Server

1. Click the top-header connection status badge to open **CONNECT TO T3CODE SERVER** (or open **Settings → Server Profiles**).
2. Enter your `t3code` WebSocket URL (for example `ws://127.0.0.1:3773/ws` locally or `ws://192.0.2.10:3773/ws` over a NetBird/WireGuard mesh) or paste a T3 Code pairing link/code.
3. `stage-floor` exchanges bearer credentials for a short-lived `wsTicket`, hydrates live repositories, threads, providers, models, skills, and scheduled tasks, and strips demo placeholders automatically.
4. Enable **Auto-Connect Saved Server on Launch** in **Settings** to reconnect silently on future launches.

## Navigating Floors & Layouts

- **Building Directory HQ (`F1`):** Displays every active repository as a live miniature floor cutaway with running/gated counts and clickable crew portraits.
- **Right-click Floor Renaming:** Right-click any floor header (`F2`, `F3`, ...) in the left sidebar or Building Directory to assign a custom display name (persisted locally).
- **Studio vs. Classic Split:** Switch between the full-stage 2D Studio + dedicated views and Classic Split (live floor directory on the left, PTY/Turns/Diff/Inbox command center on the right).
- **Hybrid Floor Scaling:** Each repository floor seats up to 6 agents at bullpen desks plus 6 overflow seats in the War Room (`12` visible per wing). At 13+ agents, `stage-floor` opens additional navigable wings automatically and prioritizes active/gated agents first. Toggle **Hide Settled** to focus on active threads.

## Native T3 Code Agent Workflows

- **Ask-User-Question (`user_input_request`):** Structured single-select, multi-select, and custom-answer cards render directly inside Thread Timeline, Approval Inbox, and Classic Split.
- **Plan Mode (`Build | Plan`):** Toggle Plan Mode from `+ Spawn`, the 2D Floor Composer, or the Thread Timeline toolbar. Review structured `todo_list` checklists and `proposed_plan` cards, then click **Approve & Implement Plan** to transition back to Build Mode with `sourcePlanRef` attached.
- **`/` Skills & `@file` Mentions:** Type `/` in any composer to pick live skills from `tools.list` or Studio commands (`/plan`, `/build`, `/diff`, `/terminal`, `/clear`). Type `@` to search files in the thread's workspace via `projects.searchEntries`.
- **Mid-Thread Switching:** Change Model, Thinking effort, or Supervision mode (`full-access` hands-off, `supervised` / `auto-accept-edits`, or `approval-required` strict gate) inline without restarting the thread.

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+K` | Open Command Palette (switch views, floors, layouts, worlds, or themes) |
| `Alt+Enter` | Approve top pending gate (when focus is outside an input or dialog) |
| `1` – `9` | Focus agent bay `1`–`9` (when focus is outside an input or dialog) |
| `Enter` / `Shift+Enter` | Send composer message / insert newline |
| `Esc` | Close active modal, popover, or autocomplete |
| `Ctrl+Shift+Space` | Summon / focus desktop window (Tauri desktop app) |

## Shared Hive MCP (`stagefloor-hive`)

Open **MCP & Cron** in `stage-floor` to copy ready-to-paste `stagefloor-hive` Stdio MCP config blocks for **Claude Code**, **Codex CLI**, **Antigravity / Gemini**, and **OpenCode**, or run:

```sh
pnpm hive:configs
```
