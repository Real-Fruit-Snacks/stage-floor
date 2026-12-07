# stage-floor

2D pixel-art studio floor and agent console for T3 Code

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/cover-dark.svg">
  <img alt="stage-floor data pipeline cover: T3 Code Effect-RPC v2 WebSocket streams threads, PTYs, and plans into the 2D studio floor and local Hive MCP, rendering a 6+6 bay floor and operator console across Web, Windows, and Android" src="docs/assets/cover-light.svg" width="100%">
</picture>

```sh
pnpm install
pnpm studio
```

- **Thin local-first client:** Connects over WebSocket (`/ws`) to a local or private-mesh `t3code` server using Effect-RPC v2 and bearer-to-ticket auth. `t3code` retains ownership of all PTYs, worktrees, and provider credentials; zero telemetry leaves your machine.
- **2D studio floor + multi-repo directory:** Renders a `16x16` pixel-art studio per repository (`60x34` A* pathfinding, recessed architectural windows, custom character builder, hover Baseball Cards, 6 bullpen + 6 War-Room bays with auto-overflow wings) alongside a live Building Directory HQ and Classic Split layout.
- **Native T3 Code agent workflow:** Full Thread Timeline with structured `todo_list` checklists, `proposed_plan` cards (`Approve & Implement Plan`), interactive `user_input_request` cards, `/` skill & `@file` workspace autocomplete, mid-thread model/thinking/supervision switching, Git Diffs with checkpoints, `@xterm/xterm` Terminal Deck, and Unified Approval Inbox.
- **Shared Hive MCP & Director routing:** Ships with `stagefloor-hive` (local SQLite FTS5 blackboard + Kanban over Stdio MCP and localhost HTTP API) for Claude Code, Codex CLI, Gemini, and OpenCode, plus role-tier 429 failover and local cron/MCP breakers.
- **Similar to:** T3 Code's web interface or an agent mission-control dashboard, adding a visual multi-repo studio floor, local SQLite Hive MCP, and desktop/Android packaging.
- **Platforms:** Web/PWA (desktop & mobile), Windows x64 installers (`.exe` & `.msi`), and Android ARM64 APK (`.apk`) on [Releases](https://github.com/Real-Fruit-Snacks/stage-floor/releases/latest).

## Documentation

- [Project Page](https://real-fruit-snacks.github.io/stage-floor/)
- [Usage, Pairing, Shortcuts & Mobile PWA](docs/USAGE.md)
- [Architecture, Effect-RPC v2 & Hive MCP](docs/ARCHITECTURE.md)
- [Development, Testing & Tauri Builds](docs/DEVELOPMENT.md)
- [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)
- [Issues](https://github.com/Real-Fruit-Snacks/stage-floor/issues): questions and bug reports

## License

Free to use, modify, and share under the [MIT License](LICENSE).
