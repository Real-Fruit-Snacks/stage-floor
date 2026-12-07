# Development Guide

## Prerequisites

- **Node.js 22.18+** (required for built-in `node:sqlite` and unflagged TypeScript test execution used by `stagefloor-hive` and the test suite)
- **pnpm 9+**
- **Optional (Desktop/Mobile builds):** Rust toolchain (`rustup`), Tauri CLI (`@tauri-apps/cli`), Visual Studio C++ Build Tools (Windows), and Android SDK + NDK (`aarch64-linux-android`) for APK builds.

## Common Commands

```sh
pnpm install      # install frontend dependencies
pnpm dev          # Vite dev server on http://127.0.0.1:5174
pnpm hive:http    # stagefloor-hive HTTP API on http://127.0.0.1:3774
pnpm studio       # run both Hive HTTP API and Vite dev server
pnpm typecheck    # tsc --noEmit
pnpm test         # run Node test suite (tests/stage-floor.test.ts)
pnpm build        # typecheck + production Vite bundle into dist/
```

## Native Builds (Tauri v2)

### Windows x64 Installer
```sh
pnpm tauri:build
```
Produces the NSIS installer under `src-tauri/target/release/bundle/nsis/`.

### Android ARM64 APK
```sh
pnpm tauri:android
```
Produces the ARM64 APK under `src-tauri/gen/android/app/build/outputs/apk/universal/release/`.

## Repository Layout

```text
src/
  App.tsx                  Main shell, Studio & Classic Split views, transport wiring
  components/              Canvas floor, Thread/Diff views, TerminalDeck, Modals, Question/Plan cards
  engine/                  A* collision grid, pixel sprites, worlds/windows, suites, persistence, composer assist
  transport/               Effect-RPC v2 T3CodeTransport, MockTransport, Hive HTTP client, types
  styles/                  Cyclorama Dawn design tokens (rfs.css) and app styles (app.css)
server/hive-mcp/           Local SQLite FTS5 DB, Stdio MCP server, hardened HTTP API
src-tauri/                 Tauri v2 Rust desktop/Android shell and bundle configuration
tests/stage-floor.test.ts  Unit and protocol regression tests
docs/                      GitHub Pages site and repository documentation
```
