# Changelog

All notable changes to `stage-floor` are documented in this file.

## 1.2.1 (2026-12-26)

- Typing and thread updates redraw only the parts of the studio that changed. With 60 threads in six projects, typing one letter in a room used to redraw 121 parts of the page and now redraws 8. With a conversation of 40 messages open beside the room it was 243 and is also 8.
- An open context menu keeps the keyboard focus on the item it has reached when an update arrives.
- In a context menu, Enter runs the item that has the focus. Before, it ran the item under the mouse, even when the focus was on another one. Tab stays in the menu.
- A context menu closes when something that its items name or use is removed or changes, such as the text of a fact, the title of a task or the name of an agent. Before, Enter could still send a stop for a removed thread, or put an old text in a message.
- A question such as "Delete this fact?" can no longer be answered with yes when what it asks about has changed meanwhile. It says so, and you ask again.
- When someone else renames a task while you edit its title, you see the new title and choose whether yours replaces it. Before, saving replaced it without a word. When the card moves meanwhile, it no longer takes the keyboard focus from another field.
- When other project rules arrive from Hive while you edit them, your text stays and you choose which rules to keep. Before, your text was lost.
- The question before you drop a worktree names the folder that is removed.
- When you close a context menu with Escape or a choice, the keyboard focus goes back to where it was. When a menu closes by itself, the focus goes to the page, so that Enter does not press what was behind the menu, such as **Approve Once**. A click that was on its way to the menu does not press it either.
- Screen readers say which permission an agent has.
- Before you delete a fact that only the search in Hive Memory finds, the question shows its text. It used to show its id.
- The search in Hive Memory also shows its results while other agents keep adding facts. Before, every update started a slow search anew. A fact that was corrected during a search keeps its new text.
- With reduced motion, the glow at a desk ends on time and the sky follows the hour, also when nothing else changes.
- The Windows app keeps its normal window size when you close it maximized, also when the screen has become smaller since. A window that is larger than its screen opens smaller. It also gets its old size back on a screen with another scale.
- The Windows app sometimes took a busy Hive for another program on its port. It no longer does. A Hive that has been silent for half a minute, and does not answer when asked twice more, no longer counts as running, and a silent program on the port holds up the start for less time.
- A note about a changed tier policy now reaches Hive.
- The guide loads its light sky only when you switch to the light theme.

## 1.2.0 (2026-12-25)

- Tasks and facts you add while Hive is down are now kept and sent when it answers again, also after a reload or from another tab. If you change the Hive address first, they wait for the address they were made for.
- Hive now answers only the Windows and Android apps and the web studio on port 5174 of this computer. If you open the studio on another port or at a network address, list it in `STAGEFLOOR_HIVE_ALLOWED_ORIGINS`. **Settings** shows the exact value.
- `STAGEFLOOR_HIVE_HOST` now needs `STAGEFLOOR_HIVE_TOKEN`. Enter the same token in **Settings**.
- The studio and the Windows app show whether Hive is really running and why it stopped. The studio reconnects by itself. Hive also works at IPv6 addresses.
- The Windows app opens where you left it and no longer grows a little at every start.
- One finger scrolls the terminal on touch screens. Opening a floor from the command palette works from every view.
- The background pictures and the Windows program are smaller. Updated the terminal and other dependencies, including those with published advisories.
- The Windows installers are built on GitHub from the tagged source. `gh attestation verify` checks a download. Android remains on the signed v1.0.1 build.

## 1.1.1 (2026-12-21)

- Kept controls and captions in place when switching studio views, designer tabs and preview tools. Moved the jump to the latest output into the thread toolbar so it no longer covers messages.
- Fixed missing toolbar and project icons when reopening the web app offline.
- Updated the Windows installers, studio tour and README artwork. Added still covers for reduced motion and a compact view picker on small screens. Android remains on the signed v1.0.1 build.

## 1.1.0 (2026-12-14)

- Redesigned the studio, project directory and mobile navigation around the headset character. Updated browser, Windows and Android artwork, the installer and the public guide.
- Improved keyboard focus, touch targets, reduced motion, theme contrast and confirmation dialogs. Holding an approval shortcut now acts only once.
- Fixed the replay panel in Split view and on phones. Timeline markers and playback now use the same clock.
- Fixed a deleted sandbox floor returning through a staff assignment. Tasks and shared notes stay intact.
- Made pairing and Hive sync explicit. Changing a server address discards outdated results. Choosing the sandbox pauses reconnect.
- Cached the production app and terminal for offline use. Split the terminal from the initial download.
- Added launcher help, port validation and clearer errors for local services.

## 1.0.1 (2026-12-11)

### Reliability, Security & Multi-Host Hardening
- **Multi-Host Fleet Mesh Isolation & Routing:** Namespaced secondary host entities (`fleet:<hostId>::<rawId>`) to eliminate cross-host thread/project/gate ID collisions, unscope wire RPCs cleanly back to the owning host (`FleetManager.resolveTransportForAgent` / `resolveTransportForGate` / `resolveTransportForProject`), forward live streaming/PTY/diff/question/gate events, merge secondary host pinned and archived floors (`Pin` / `Archive` / `Restore` / `Delete`), parse pairing URLs cleanly when mounting secondary hosts, and tear down failed or unmounted connections cleanly.
- **Mission Control, Stream Interleaving & Director Swarm Lifecycle:** Eliminated Mission Control `setWatchedThreads` re-subscribe churn and Live Preview `preview.list` input overwrites via stable refs, reconciled watched vs. active streams in `T3CodeTransport` (`openThreadStream` / `unsubscribeThread`) with rAF coalescing and `plan.updated` / `runtime-request.updated` / `checkpoint.captured` handling, awaited `initialMessage` dispatch in `createThread` (with 25s worktree timeout), prevented premature Director Swarm `"launching"` false-settles, marked all-failed runs `"failed"` without spawning a Verifier, and generated run-unique worktree branch stamps.
- **Live Preview Security & Custom Floor Pipeline:** Added `frame-src 'self' http: https:;` to Tauri CSP, blocked non-`http(s):` preview schemes (`src/engine/preview-url.ts`), dropped `allow-same-origin` from the preview iframe sandbox, updated preview annotation copy to accurately describe Viewport Region Overlays, wired custom bullpen desk layouts end-to-end through `collision.ts`, `suites.ts`, and `StudioFloorCanvas` (including Focus Cam coordinate mapping and printer-bay clearance), and sanitized persisted `floorLayouts` and `skyMode` with a 60s local-clock sky ticker.
- **Session DVR, Pocket Triage & Notifications:** Hardened `stagefloor-hive` DVR SQLite storage with timestamp bounds, newest-500 chronological retrieval, enum/length validation, bounded session/event pruning, SSE `"dvr"` live broadcasts, separated live recording vs. historical replay state, and Markdown table/fence escaping. Hardened `PocketTriageDeck` against `pointercancel`, mid-swipe gate drift, and double-submit races, guarded Tauri notification permissions (`isPermissionGranted` / `requestPermission`), and added StrictMode listener disposal guards.

### Desktop, Tablet & Phone UX, Accessibility & Brand Polish
- **WCAG AA Contrast & Cyclorama Dawn Geometry:** Upgraded all disabled buttons (`.rfs-btn:disabled` and primary/horizon/steel/beacon/fault variants) to solid opaque calibrated tokens (`>= 6.48:1` in LX 263 Dark and `>= 7.45:1` in LX 512 Light), fixed `.rfs-btn-primary:hover` contrast, replaced remaining `999px` pill radii and circular `50%` `.rfs-live-dot` indicators with 4px terminal-badge / 2px square geometry, removed undefined `--rfs-surface-1` references, and fixed `.rfs-jump-latest` overlap over the live activity bar.
- **Responsive Layout & Touch Ergonomics (`1440×900`, `768×1024`, `390×844`):** Fixed `.rfs-btn-sm` responsive cascade ordering and promoted touch targets across Tablet and Phone viewports (`0` tiny touch controls, `0px` horizontal overflow, `0` dialog overflows across all screens). Auto-collapsed the studio sidebar into the 58px icon rail on Tablet (`721..960px`), stacked Split Mode cleanly via flex-column, stretched Tablet Live Preview to fill vertical space, wrapped quick-prompt chips and narrow composers cleanly, reset main viewport scroll on page navigation, and compacted the Phone topbar to a single 48px row while suppressing duplicate Director composers on Floor/Director Thread views.
- **View & Modal Refinements:** Made Thread Timeline's identity header and Desktop right rail (`THREAD FAMILY` + `CHECKPOINTS`) sticky, deduplicated the top pending gate between `PocketTriageDeck` and the `Approval Inbox` list with unified action labels and styles, aligned `StudioDesignerModal` swatches with default crew palettes and added schematic room outlines to the floor blueprint, aligned `Settings` supervision selects and symmetrical HQ suite footers, replaced fallback roster glyphs with monospace `[sub]`/`[fork]` tags, and ordered Command Palette `[bay N]` items numerically.

## 1.0.0 (2026-12-11)

### Director Swarm, Mission Control Wall, Multi-Host Fleet Mesh, Session DVR, Living Floor 2.0, Live Preview & Pocket Director
- **Autonomous Director Swarm (`ORCH-01`):** Added `src/engine/director-swarm.ts` and the Director Swarm control plane in `Director Swarm` (plus `!swarm <brief>` command parsing). High-level briefs decompose into isolated Git worktree subtasks (`orchestration.launchThread` with `useWorktree: true`) mapped across configured Role Tiers with automatic 429/soft-cap failover, Hive Memory handoffs, live worker reconciliation, optional auto-spawning of a Verifier thread once implementation builders settle, and synchronized 2D floor choreography.
- **Mission Control 2×2 Wall & Floor Firehose:** Upgraded `T3CodeTransport` with bounded concurrent `orchestration.subscribeThread` streams (`setWatchedThreads`, up to 4 live streams in parallel) and added `MissionControlView` (`src/components/MissionControlView.tsx`) featuring a 2×2 tiled live transcript wall with per-tile agent pickers, inline Approve/Deny/Steer/Stop controls, and a chronological Floor Firehose with `All | Gates | Tools | Turns | Errors` filter pills and search.
- **Multi-Host Fleet Mesh:** Added `FleetManager` (`src/transport/fleet-manager.ts`) to mount multiple T3 Code machines concurrently into one unified Building Directory HQ with per-host status/latency badges, Tower filtering, `+ Mount to Fleet Mesh` in `ConnectModal`, and transparent agent/gate action routing back to the owning host.
- **Time-Travel Session DVR & Post-Mortem Export:** Extended `stagefloor-hive` SQLite (`dvr_sessions`, `dvr_events`) and HTTP REST API (`/api/hive/dvr/*`) with client-side localStorage fallback (`src/engine/dvr.ts`) and `SessionDvrBar` (`src/components/SessionDvrBar.tsx`), providing live recording, Replay Mode with `1x` / `4x` / `16x` playback, colored event timeline markers, synchronized 2D floor state reconstruction, and 1-click Markdown session post-mortem export.
- **Living 2D Studio Floor 2.0 & Interactive Designer:** Upgraded `StudioFloorCanvas` with smooth **Focus Cam** zoom/pan following the selected agent, real-time desk monitor telemetry glow keyed to active tool type, floating micro-tickers (`spawnTicker`), local-clock automatic sky lighting (`resolveEffectiveWorldId`), collision-validated custom bullpen desk layouts (`src/engine/floor-layout.ts`), and `StudioDesignerModal` (`src/components/StudioDesignerModal.tsx`) for drag-and-drop floor layouts and live pixel-art Crew Wardrobe customization.
- **Embedded Live App Preview & Click-to-Annotate:** Wired T3 Code `preview.list`, `preview.open`, `preview.resize`, and `preview.close` RPCs (with local iframe fallback) into `LivePreviewView` (`src/components/LivePreviewView.tsx`), complete with Desktop (`1440px`) / Tablet (`768px`) / Mobile (`390px`) viewport switching and an interactive Box/Arrow annotation overlay that composites an annotated PNG snapshot directly into the active agent's thread.
- **Android Pocket Director, Swipe-to-Triage & Actionable Notifications:** Added `PocketTriageDeck` (pointer/touch swipe-right Approve, swipe-left Deny card stack in Approval Inbox) and mobile `PocketDirectorBar` (push-to-talk voice bar aimed directly at `ORCH-01`), and wired `@tauri-apps/plugin-notification` channels (`stagefloor-gates`) and actionable `Approve` / `Deny` notification actions (`registerActionTypes` + `onAction`).

## 0.5.0 (2026-12-10)

### Full Git Control Panel, Chat QOL & Desktop Polish
- **Full Git Control Panel (`vcs.*`):** Added live branch status (`vcs.refreshStatus` showing ahead/behind counts and clickable PR status badge), interactive branch switcher (`vcs.listRefs` + `vcs.switchRef`), inline `+ New Branch` creator (`vcs.createRef` with checkout), and `Pull` (`vcs.pull`) right inside the `Git & Diffs` header.
- **Multiline Composer, Templates & Voice Dictation:** Upgraded Thread Timeline's composer to an auto-sizing multiline `<textarea>` (`Enter` sends, `Shift+Enter` newline), added persisted 1-tap **Quick Prompt Templates** (`src/components/QuickPromptBar.tsx`) across Floor, Split, and Thread composers, and added optional microphone **Voice Dictation** (`src/engine/voice.ts`) via the Web Speech API with automatic cleanup.
- **Message Copy, In-Thread Search & Earlier History:** Added 1-click `Copy` buttons on transcript turn cards, a toggleable `Find` (`Ctrl+F`) transcript filter bar in Thread Timeline, and `Load earlier messages` (`orchestration.getThreadProjection`) when T3 Code signals `hasMoreHistory: true`.
- **Desktop Link Opener, Window Geometry & Auth Prompt:** Added native `open_external_url` Tauri command so Markdown and PR `http(s)://` links open in the user's default system browser rather than a bare WebView popup, added monitor-validated `window-state.json` persistence for Desktop window size/position/maximized state, and added `auth_required` probe detection so unauthenticated `remote-reachable` T3 Code servers surface a clear pairing prompt instead of a generic unreachable error.

## 0.4.0 (2026-12-10)

### Live Transcript Engine & Streaming Parity
- **Incremental `text-delta` & Full Turn-Item Coverage:** Enabled `acceptTextDeltas: true` on `orchestration.subscribeThread` with rAF-coalesced `text-delta` patching across messages, turn items, and plans, and added full rendering for T3 Code `dynamic_tool` (MCP, read, edit, and bash tools), `subagent` (live status, prompt, progress, result, and 1-click jump to child thread), `compaction`, `handoff`, and `notification` turn items.
- **Live Command Output & On-Demand Detail Expansion:** Automatically subscribes to `orchestration.subscribeCommandOutput` for running `command_execution` items so build and test stdout/stderr streams live inside expanded tool cards, and wires `orchestration.getTurnItem` (`Load Full Output`) for compacted tool payloads.
- **Rich Markdown, Smart Auto-Collapse & Sticky Follow:** Added a zero-dependency, XSS-safe Cyclorama Dawn Markdown renderer (`src/engine/markdown.ts`, `src/components/RfsMarkdown.tsx`) supporting headings, lists, tables, blockquotes, inline code, safe `http(s)://` links, and syntax-highlighted fenced code blocks (including unclosed mid-stream fences) with 1-click Copy buttons. Added smart auto-collapsing tool cards (auto-expanded while running or failed, 1-line summary pills once completed), sticky auto-scroll with a floating `Jump to latest` / `Live output` pill, and a live running activity bar with elapsed timer and inline `Stop` control.
- **Floor + Chat Always Together:** Upgraded Classic Split to default to the full rich `chat` tab (`chat | pty | family | diff | inbox`), added a collapsible **Live Chat** drawer directly beside the 2D Studio Floor on Desktop (and stacked cleanly on Tablet/Mobile), and wired automatic live thread subscriptions across Thread Timeline, Split Chat, and the Floor Live Chat drawer.

## 0.3.0 (2026-12-07)

### Live Subagent Family Tree & Floor Delegation Links
- **T3 Code Lineage & `orchestration.getThreadFamily`:** Added native `T3ThreadShell.lineage` (`parentThreadId`, `rootThreadId`, `relationshipToParent`, `sideChat`) and `pendingBackgroundTasks` parsing alongside `orchestration.getThreadFamily` RPC support (`T3CodeTransport.getThreadFamily` and `openFamilyThread`) with cycle-safe tree construction (`src/engine/family.ts`), deterministic sibling ordering, and on-demand hydration of omitted idle subagents with automatic ephemeral cleanup on navigation and disconnect.
- **Thread Timeline & Classic Split Family Tree:** Added the reusable `ThreadFamilyTree` component in Thread Timeline's right rail (stacked cleanly above durable Git Checkpoints) and as a dedicated `family` tab in Classic Split's Command Center (`pty | turns | family | diff | inbox`), complete with `[root]` / `[subagent]` / `[fork]` / `[side]` badges, clickable `[subagent] parent` and `[family] N threads` header jump pills, and `↳` / `⑂` indicators in sidebar roster and agent strip cards.
- **2D Studio Floor Delegation Signal Arcs:** Rendered live curved dashed signal arcs with animated pulse dots between parent and child desks on the same floor wing in `StudioFloorCanvas` (Steel Blue for subagents, Emerald for forks, Beacon Orange when selected or hovered) plus `[subagent]` / `[fork]` badges on agent hover cards.

## 0.2.1 (2026-12-07)

### Reliability, State Consistency & Mobile Hardening
- **Project-ID Floor Targeting & Zero-Thread Suites:** Keyed live T3 Code suites and floor Pin/Archive/Restore/Delete actions by `projectId` (`suiteKey`) so duplicate project basenames never collide or target the wrong project, preserved unarchived/restored floors with zero active shell threads under `omitOlderSettled: true`, preserved POSIX path case sensitivity, and expanded the Delete Floor confirmation dialog to display workspace path and total thread count.
- **Classic Split & Inbox Parity:** Brought Classic Split HQ and floor headers to full Pin/Archive/Restore/Delete + Archived shelf parity, unified archived-floor filtering (`filterVisibleStudioInbox`) across Studio, Split Inbox, Footer telemetry, Terminal Deck, Tasks Kanban, Hive Memory, and `+ Spawn` (`repoChoices`), and re-indexed floor labels (`F2`, `F3`, ...) cleanly after archiving.
- **T3 Code Protocol & Thread Lifecycle Fixes:** Fixed `setThreadSettled`/`unsettle` clearing `activityRunStatus` and `snoozedUntil`, retained opened archived search hits across snapshot rebuilds/tab switches while releasing cleanly on navigation (`releaseSearchedThread`) and scoping `unsubscribeThread(expectedThreadId)` against React effect races, ensured `subscribeThread` re-hydrates cached mirrors, made `Steer` without an active run ID fall back honestly to `queue_after_active` without `deliveryIntent: "steer"`, rolled back pending questions/diffs on server-side `Interrupt` failures, aligned checkpoint turn diffs to `appRunOrdinal`, and cleared `pendingTags` + server state cleanly on timeouts and `disconnect()`.
- **Touch Action Sheets, QR Scanner & Folder Browser:** Replaced per-render touch closures with ref-backed `useLongPressController` (cancels cleanly across re-renders and suppresses ghost clicks), fixed mobile bottom-sheet scrolling inside `RfsContextMenu` and backdrop dismissal tap-through, eliminated async `getUserMedia` camera stream/interval leaks in `ConnectModal`, preserved `https://` and reverse-proxy subpaths in pairing links while rejecting token-less URLs/QRs, fixed remote `filesystem.browse` `Up` reaching POSIX `/`, sanitized persisted `archivedFloors`/`pinnedFloors`, moved background turn notifications out of React state updaters, and hardened `scripts/prepare-android.mjs` manifest patching.

## 0.2.0 (2026-12-07)

### T3 Code Native Workflow Suite
- **Per-Thread Lifecycle:** Added native `thread.pin`/`thread.unpin`, `thread.metadata.update` (inline Rename), `thread.settle`/`thread.unsettle`, `thread.archive`/`thread.unarchive`, and `thread.delete` (gated behind `DestructiveDialog`) in Thread Timeline headers and agent context menus.
- **Pin Favorite Floors & Active-Only Filter:** Added native `project.update { pinned: true | false }` floor pinning (pinned floors sort first with `[pin]` badges) and an **Active Only (`N`)** filter pill on Building Directory HQ to focus strictly on running, gated, or question-blocked floors.
- **Remote Host Folder Browser (`filesystem.browse`):** Added a `Browse...` directory navigator inside `+ Spawn -> + Add Folder` with parent (`Up`), subfolder drill-down, `Pick`, and `Use This Folder` controls so new projects can be registered cleanly from phones or remote browsers without typing full host paths.
- **Server-Wide History Search (`orchestration.searchThreads`):** Added **Search All Server History** in the sidebar and live server history results inside `Ctrl+K` Command Palette so older settled threads can be located and opened on demand without hydrating thousands of historical threads upfront.
- **Queue & Steer Mid-Turn Prompts:** Added **Queue Next** (`dispatchMode: "queue_after_active"` + `explicitQueue: true`) and **Steer** (`dispatchMode: "steer_active"` + `deliveryIntent: "steer"`) composer actions whenever a live agent is mid-turn.
- **Isolated Git Worktree Launch & Checkpoint Diff Preview:** Added an **Isolated Git Worktree** toggle (with configurable `baseRef`) in `+ Spawn` backed by `orchestration.launchThread`, plus inline **Diff** previews on Thread Timeline checkpoints backed by `orchestration.getTurnDiff`.

### Mobile, Notifications & Packaging QOL
- **One-Tap Paste & Camera QR Pairing:** Added **Paste Link** (`navigator.clipboard.readText()`) and **Scan QR** (`getUserMedia` + native `BarcodeDetector`) inside `ConnectModal`.
- **Desktop & Android Notifications:** Expanded `tauri-plugin-notification` + Web Notification alerts (`src/engine/notify.ts`) to cover pending approval gates, `user_input_request` questions, and background turn completions.
- **Mobile Long-Press Action Sheets & Android Build Hook:** Added touch long-press (`src/engine/touch.ts`) on Building Directory floor cards and mobile drawer thread rows opening a responsive bottom-sheet `RfsContextMenu`, and added `scripts/prepare-android.mjs` automatically invoked by `pnpm tauri:android` to ensure `usesCleartextTraffic = "true"`, `CAMERA`, and `POST_NOTIFICATIONS` permissions on fresh Android builds.

## 0.1.4 (2026-12-07)

### Floor Archiving (Settle), Restore & Delete
- Wired T3 Code's native `projects.mutate` `project.update` (`{ archived: true | false }`) and `project.delete` (`{ force: true }`) RPCs into `T3CodeTransport` (`setProjectArchived` and `deleteProject`), preserving archived project metadata and thread counts while hiding settled floors and their threads from the active workspace until restored.
- Auto-restores an archived project cleanly if the same workspace folder is re-added via `+ Spawn`.
- Added touch-friendly **Archive** and **Delete** controls to every Building Directory HQ floor card, every open Floor Suite header, and desktop right-click floor context menus, gated behind the branded `DestructiveDialog` (confirming local repository files on disk stay untouched).
- Added a collapsible **Archived (`N`) / Settled Floors** shelf in Building Directory HQ and the mobile `Crew & Suites` drawer with one-tap **Restore** and **Delete...** actions (with local persistence in Offline Sandbox mode as well).

### Android LAN & Private-Mesh Pairing
- Enabled cleartext LAN/private-mesh traffic (`usesCleartextTraffic = "true"`) in Android release builds so the signed ARM64 APK pairs and connects cleanly to local and WireGuard/NetBird/Tailscale `http://` and `ws://` T3 Code servers.

## 0.1.3 (2026-12-07)

### Live T3 Code v0.1.15 Protocol Parity
- Added required `createdBy: "user"` and `creationSource: "web"` fields to `thread.create` and `message.dispatch` (`sendTurn` and `implementPlan`), and passed the resolved thread workspace `cwd` into `terminal.attach` for live host PTY sessions.
- Wired `projects.mutate` (`project.create`) into `T3CodeTransport` and exposed a `WORKSPACE FOLDER PATH (NEW PROJECT)` / `+ Add Folder` flow inside `+ Spawn` (`NewAgentModal`) so operators can register local workspaces directly on fresh or existing T3 Code servers and immediately spawn live threads.
- Fixed `orchestration.subscribeShell` handling for T3 Code's async `resolvedRepositoryIdentityRoots` enrichment snapshots (`threads: []`) so partial project-identity refreshes merge projects cleanly without wiping live threads or sibling repos, and added live `thread.patched` delta merging.
- Silenced expected `Exit -> Failure (Interrupt)` responses when intentionally unsubscribing thread streams (eliminating spurious `orchestration.subscribeThread` error toasts on view switches), awaited `thread.create` server `Exit` acknowledgement, and surfaced human-readable Effect-RPC failure reasons in warnings and toasts.

### High-Scale Server Performance & Classic Split Polish
- Subscribed to `orchestration.subscribeShell` with `{ omitIdleSubagents: true, omitOlderSettled: true }` (matching T3 Code's official client) and sorted active/recent threads ahead of older idle ones.
- Refactored `AgentPortrait` to render through a single shared offscreen canvas + bounded LRU `<img>` data-URL cache so heavy T3 Code servers with 1,800+ threads mount zero `<canvas>` contexts in the sidebar or `.agent-strip`.
- Added per-suite sidebar pagination (`10` default + `+ Show more`) and prioritized caps on `.agent-strip` (`24`), `Director Routing` (`30`), and agent selector dropdowns / `Ctrl+K` (`60`), and fixed Classic Split `.agent-strip` clicks so clicking an already-selected agent keeps it locked in the Command Center instead of reverting to `Director`.

## 0.1.2 (2026-12-07)

### Live T3 Code Protocol & Studio Parity
- Fixed `server.getUsageSummary` to send the required `{ sinceDay, untilDay, timeZone }` payload on both initial connect and manual `Refresh Usage` so live 5h provider usage buckets hydrate cleanly without RPC validation errors.
- Detected T3 Code pairing links (`/pair#token=...`) and uppercase one-time pairing codes in `extractPairingInput` so `connect()` exchanges them via `POST /oauth/token` before requesting a `wsTicket`, avoiding spurious pre-exchange `401` errors.
- Cleared Sandbox demo turns and PTY lines from the fallback `Director` (`ORCH-01`) when a live T3 Code server connects, synced `Director` and untouched Role Tier defaults to the server's live flagship model, and added a friendly empty-state hint popover when searching `@files` with no workspace thread attached.
- Updated `pnpm studio --lan` (`scripts/launch-studio.mjs`) to pass `--host 0.0.0.0` to Vite alongside headless `t3code` for private-mesh devices.

### Icons, Hive MCP, Packaging & GitHub Pages
- Rebuilt `docs/icon.svg` and `public/icon.svg` with full-bleed `64x64` chassis rects + separate hairline stroke, regenerated true full-bleed opaque `apple-touch-icon.png` and `icon-maskable-512.png`, synced crisp anti-aliased `icon-192/512.png` across `docs/`, `public/`, and `src-tauri/icons/`, and separated `"purpose": "any"` and `"purpose": "maskable"` in `public/manifest.webmanifest`.
- Wired `stagefloor-hive` MCP `initialize` to read `package.json` version dynamically, enforced strict fatal UTF-8 decoding (HTTP `400` on invalid UTF-8 bytes) in `server/hive-mcp/http-api.mjs`, and added `.gitattributes` (`* text=auto eol=lf`) so release source archives preserve LF line endings for POSIX shebangs.
- Polished GitHub Pages mobile and tablet layouts (stacked `data-label` protocol cards below `640px`, interactive desktop topology SVG hidden on narrow phones, edge-to-edge footer band, WCAG AA Horizon CTA gradient stops, `>= 44px` coarse-pointer tap targets, skip link, and filtered tablet trailing-card spans), updated covers to `15 MCP tools`, aligned docs with `.msi` installers and Android build steps, and upgraded CI workflows to Node-24-native SHA-pinned actions with Dependabot enabled.

## 0.1.1 (2026-12-07)

### Syntax Highlighting & Mobile Polish
- Added Cyclorama Dawn syntax highlighting (`src/engine/syntax.ts`, `RfsCodeBlock`) across MCP & Cron JSON/TOML snippets, Hive Memory markdown, Thread Timeline diffs/shell/plans, Approval gates, and inline code pills in both `LX 263` Dark and `LX 512` Light modes.
- Made JSON, TOML, and Shell tokenizers linear-time (`scanQuotedString`) with accurate language auto-detection for JSON arrays/objects, TOML tables/comments, Markdown headings, and diff headers.
- Tuned narrow `390x844` mobile layouts so segmented controls, breaker strips, status badges, and code blocks wrap cleanly with zero horizontal overflow, split approval badges cleanly on small screens, and removed the duplicate `STARTING MODE` field in the Spawn modal.

### T3 Code Protocol & State Synchronization
- Hardened `T3CodeTransport` question and plan handling: `todo_list` now reads `text ?? step` and maps `in_progress` to `running`; `runtimeRequests` resolve `id ?? requestId`; optimistic question answers and dismissals persist across stream updates and snapshots and roll back cleanly on `Exit -> Failure` for both active and background threads.
- Extracted `src/engine/question-sync.ts` to prune stale pending prompts on `shell_snapshot`, preserve hydrated options across summary merges and rollbacks, keep `turns[].userInputRequest` in sync, and retain active shell-summary prompts during partial thread hydrations.
- Mapped `"supervised"` bidirectionally to `"auto-accept-edits"` on `setRuntimeMode` and `createThread`, unified Floor Composer and context-menu Supervision state with `selectedAgent.permissionMode`, awaited transport success before mutating local mode/model/plan state, cleared stale `threadMirror` on stream switches and socket closes, resolved pending `projects.searchEntries` promises immediately on disconnect, and short-circuited disconnected `implementPlan` calls.
- Keyed Thread Timeline model options by `${providerId}::${id}`, preserved unlisted custom model IDs on Thinking effort changes, derived `ProposedPlanCard` completion/superseded badges reactively from `plan.status`, wrapped async card actions in `try/finally`, and fixed `ComposerAssist` synchronous file filtering and `/command` spacing.

### Documentation, Brand & Pages
- Switched the GitHub Pages topology SVG to adaptive CSS custom properties for WCAG AA contrast in Light mode, removed all `.innerHTML` usage from `docs/script.js`, completed ARIA tab/group wiring, updated `og:image` to `social-dark.png`, recaptured matched Dark and Light screenshots, synced docs with all 15 `stagefloor-hive` MCP tools and accurate keyboard shortcuts, and SHA-pinned `lychee-action` in `.github/workflows/links.yml`.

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
- Added Studio and Classic Split layouts, `@xterm/xterm` Terminal Deck with ANSI handling, Unified Approval Inbox, Director Role Tiers with 429 soft-cap failover, Tasks Kanban, and local image & file attachments.
- Added `stagefloor-hive` local SQLite FTS5 + WAL server exposing 15 Stdio MCP tools (`pin_fact`, `search_facts`, `list_facts`, `list_tasks`, `create_task`, `claim_task`, `advance_task`, `edit_task`, `delete_task`, `post_handoff`, `read_inbox`, `ack_handoff`, `report_status`, `record_cron_run`, `get_recent_runs`) and a hardened localhost HTTP API with Host, CORS, `Content-Type: application/json`, and payload-size guards.
- Packaged Windows x64 installer (Tauri v2), Android ARM64 APK, and installable offline PWA with explicit `LX 263` dark default and opt-in `LX 512` light mode.
