# Building Stage Floor

Use Node.js 22.18 or newer for built-in SQLite and TypeScript support. Install pnpm 9 or newer. Run commands from the repository root.

## Web app

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm preview --open
```

Use `pnpm dev --open` for hot reload. The build writes the production app to `dist/`. The offline worker caches only build output. Test it over HTTPS or localhost after a successful first visit. The separate GitHub Pages guide lives in `docs/`.

After a production build, run the layout checks against the guide and sandbox. They load local files in disposable browser contexts, mock clipboard responses and block external traffic. The checks in `tests/live.mjs` connect the studio to a small T3 Code stand-in on 127.0.0.1 (`tests/t3-stand-in.mjs`). They send it updates and look at the screen and at the messages that come back.

```sh
pnpm exec playwright-core install --only-shell chromium
pnpm test:layout
```

`pnpm test:size` compares the build with the size limits in `tests/size.mjs`. Raise a limit only in the change that needs the room.

To run the studio with local services, use `pnpm studio`. See [server addresses and configuration](USAGE.md#run-local-services). Run `pnpm studio --help` for launcher options. Use `pnpm hive:http` for the local HTTP API, `pnpm hive:mcp` for standard input and output, or `pnpm hive:configs` for client configuration examples.

## Windows x64

Install the Rust MSVC toolchain, Visual Studio C++ Build Tools, the Windows SDK and WebView2. Use the Tauri CLI installed by pnpm.

```sh
pnpm tauri:build
```

The EXE and MSI are in `src-tauri/target/release/bundle/nsis/` and `src-tauri/target/release/bundle/msi/`. The installer keeps the existing `Stage-Floor` product identifier for upgrades. Use `STAGEFLOOR_NODE_BIN` to point to Node.js if the desktop app cannot find it for Hive.

To try an optimized app without waiting for the full release build, use the `fast` profile. It skips the installers and link-time optimization.

```sh
pnpm tauri build --no-bundle -- --profile fast
```

The program is `src-tauri/target/fast/stage-floor.exe`. It is about 1 MB larger than the released one. After a change in the Rust code, a build takes about one minute instead of six. The first build saves little time, because it compiles every dependency either way.

Before opening a pull request, run the checks CI runs on Windows. They do not need `dist/` or a running dev server.

```sh
cd src-tauri
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
cargo build --locked
```

### Release builds

Pushing a tag such as `v1.2.0` starts the `release` workflow. You can also run it by hand from the Actions tab. It stops if `package.json`, `tauri.conf.json`, `Cargo.toml`, `CHANGELOG.md` and the tag do not agree on the version. It then builds the EXE and MSI from that commit and saves them with a source zip and `SHA256SUMS.txt` as the `stage-floor-release` artifact. Nothing is published. On a clean machine, it installs the EXE, starts the app twice and saves a picture of the window as `stage-floor-window`. Download the artifact, try the installers, then attach the files to the release.

For a tag, the workflow also records where the files were built. Anyone can check a download with the GitHub CLI:

```sh
gh attestation verify Stage-Floor_1.2.0_x64-setup.exe --repo Real-Fruit-Snacks/stage-floor
```

The installers are not code signed, so Windows SmartScreen may warn about them.

## Android ARM64

Install Rust, JDK 17, the Android SDK and NDK. Set `JAVA_HOME`, `ANDROID_HOME` and `NDK_HOME` to those installations. Initialize the generated Android project once in a fresh checkout.

```sh
rustup target add aarch64-linux-android
pnpm tauri android init
pnpm tauri:android
```

The build prepares launcher, adaptive and notification icons, splash art and system bar insets. It declares camera and notification permissions and allows local HTTP and WebSocket connections. Use encrypted transport for remote sessions.

Find the release APK under `src-tauri/gen/android/app/build/outputs/apk/`. A local unsigned build is for development. Android requires the same signing certificate to update an existing installation. Keep signing materials outside the repository. Before distributing an update, verify its alignment, package ID, version code and certificate, then test installation over the previous release.

## Artwork

The app and guide share `docs/icon.svg`, the exported icons and the local fonts under `docs/assets/`. Vite stages web assets during development and build. Keep generated caches out of source control. The Windows installer uses the four bitmap files in `src-tauri/installer/`.

To rebuild the README covers and social preview, use Python 3.11+ and the [RFS cover renderer](https://github.com/Real-Fruit-Snacks/rfs-brand) in a sibling checkout. Set `RFS_BRAND_DIR` if that checkout lives elsewhere. The artwork source is `docs/assets/operator.svg`.

```sh
python scripts/cover.py
node scripts/installer-art.mjs
```

The installer renderer uses the same headless Chromium as the layout tests. It draws the sidebar and header bitmaps from the cover panel, operator and product icon. It never runs the installer.

For tour updates, take 1280 × 850 screenshots in a fresh sandbox with sample projects. Capture the five views in both themes. Avoid live paths, account names, pairing data and private projects.

## Source map

| Directory | Responsibility |
| --- | --- |
| `src/app/` | Studio state, user actions and the views that arrange the components |
| `src/components/` | Project directory, studio canvas, inbox, terminal and dialogs |
| `src/engine/` | Layout, sprites, timing, local preferences and startup |
| `src/transport/` | T3 Code, sandbox and Hive connections |
| `src/styles/` | Shared tokens, controls and responsive layouts |
| `server/hive-mcp/` | SQLite store, local HTTP API and MCP tools |
| `src-tauri/` | Rust shell, tray, installer art and bundle settings |
| `tests/` | Protocol, UI, storage, launcher and packaging checks |
| `docs/` | Public guide and repository documentation |
