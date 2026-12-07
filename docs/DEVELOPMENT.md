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
pnpm studio       # run Hive HTTP API, Vite dev server, and local headless t3code (:3773) if installed (supports --lan)
pnpm typecheck    # tsc --noEmit
pnpm test         # run Node test suite (tests/stage-floor.test.ts)
pnpm build        # typecheck + production Vite bundle into dist/
```

## Native Builds (Tauri v2)

### Windows x64 Installers (`.exe` & `.msi`)
```sh
pnpm tauri:build
```
Produces the NSIS installer under `src-tauri/target/release/bundle/nsis/` and the MSI package under `src-tauri/target/release/bundle/msi/`.

### Android ARM64 APK
On a fresh clone (`src-tauri/gen/` is gitignored), initialize the Android project and apply the cleartext private-mesh patch (`usesCleartextTraffic="true"` for local/mesh `ws://` connections) before building and signing:
```sh
pnpm tauri android init
node scripts/patch-android-gen.mjs
pnpm tauri:android
```
The unsigned release APK is emitted under `src-tauri/gen/android/app/build/outputs/apk/` (`universal/release/` or `arm64/release/`). Align and sign it with Android Build Tools (`zipalign -p 4` followed by `apksigner sign --ks <your.keystore>`) before sideloading via `adb install -r`.

### Studio Launcher Environment Variables
`pnpm studio` (`scripts/launch-studio.mjs`) accepts `--lan` (binds Vite and headless `t3code` on LAN/private-mesh interfaces) and optional env overrides: `T3CODE_PORT`, `T3CODE_INSTALL_DIR`, `STAGEFLOOR_HIVE_PORT`, and `STAGEFLOOR_UI_PORT`.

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
