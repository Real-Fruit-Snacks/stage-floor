# Using Stage Floor

[Studio tour](https://real-fruit-snacks.github.io/stage-floor/#surfaces) · [Downloads](https://real-fruit-snacks.github.io/stage-floor/#install) · [Build from source](DEVELOPMENT.md)

## Choose a starting point

**Windows x64** — On the [release page](https://github.com/Real-Fruit-Snacks/stage-floor/releases/latest), choose the EXE installer or the MSI. Compare the SHA-256 hash with `SHA256SUMS.txt` from that release. The app runs from the system tray. Use **Show Stage Floor** to bring it back or **Quit Stage Floor** to exit.

**Android ARM64** — The [signed v1.0.1 APK](https://github.com/Real-Fruit-Snacks/stage-floor/releases/download/v1.0.1/Stage-Floor_1.0.1_android-arm64.apk) uses the earlier interface. Check it against [the v1.0.1 checksums](https://github.com/Real-Fruit-Snacks/stage-floor/releases/download/v1.0.1/SHA256SUMS.txt). Use a server address your phone can reach. On a phone, `127.0.0.1` points to the phone itself.

**Web** — In a checkout of this repository, install Node.js 22.18+ and pnpm 9+. Then run the following.

```sh
pnpm install --frozen-lockfile
pnpm dev --open
```

The first visit opens the sandbox with sample projects. The [project page](https://real-fruit-snacks.github.io/stage-floor/) is a guide with screenshots. The app runs from your checkout or your own deployment.

To use the production web app offline, run `pnpm build` and serve the `dist/` folder at the site root. For a local preview use `pnpm preview --open`. Open it online once over HTTPS or localhost, then use your browser’s install command if available. The cached interface and sandbox work offline. Live threads, terminals and Hive still need a connection. The development server does not install the offline cache.

## Connect a server

1. In T3 Code, open **Settings → Remote Access → Pair Device**.
2. In Stage Floor, choose **Sandbox** or the current server name in the header. Enter the WebSocket address. A local server typically uses `ws://127.0.0.1:3773/ws`. Use an encrypted connection for a remote server, for example `wss://studio.example/ws`.
3. Paste the pairing link or code. **Scan QR** is available on supported devices. Check the destination and choose **Connect**. **Check server** tests availability without starting a session.
4. Use **Add second server** to keep the first server connected. Open **Settings → Server profiles** to manage saved connections.

Paired sessions are saved on this device. Use **Reconnect on launch** to control automatic connections. Choose **Offline Sandbox** to disconnect, pause reconnect and turn off Hive sync. Review [local storage and privacy](../SECURITY.md) before using a shared machine.

### Run local services

Run `pnpm studio` in the checkout to start the web studio and local Hive. The launcher also looks for an installed T3 Code server. The Windows app can start local services when reconnect is on. Local Hive requires Node.js 22.18 or newer.

| Service | Default address | Change the port |
| --- | --- | --- |
| Web studio | `http://127.0.0.1:5174` | `STAGEFLOOR_UI_PORT` |
| T3 Code | `ws://127.0.0.1:3773/ws` | `T3CODE_PORT` |
| Hive | `http://127.0.0.1:3774` | `STAGEFLOOR_HIVE_PORT` |

An occupied port is skipped. Confirm the service before connecting. If needed, set `T3CODE_INSTALL_DIR` to the installation folder. Keep the studio on loopback unless you intend to allow network access. The optional `--lan` flag exposes the web studio and a newly started T3 Code server to the network.

## Explore a project

- **Project floors** — The directory is floor `F1`. Select a project to see its agents. The first six take desks and the next six use the meeting table. Larger projects add wings. Select the Stage Floor logo to go back.
- **Characters** — Choose **Spawn**. Pick a project, appearance, model and supervision level. The character’s appearance is stored locally.
- **Studio and Split** — Use Studio to follow a project on the canvas. Split keeps the directory beside the selected view. On a phone, use the bottom navigation and open the menu for more views.
- **Designer** — Open a floor and choose Designer. In Crew Wardrobe, pick an agent and save its appearance. In Floor Layout & Sky, reposition desks and choose Save Layout.
- **Live preview** — Switch between desktop, tablet and phone widths. Select Box or Arrow to mark a region. Review the target agent and note before choosing Send overlay.
- **Timeline** — Start with a plan or send a task. Type `@` to find workspace files and `/` to explore available commands. Use the timeline to follow progress, then inspect the Git changes.
- **Approvals** — Review each request in context. An answer to a question is separate from permission to run a command. You can change the thread’s supervision level, including `approval-required`, `auto-accept-edits` or `full-access` where supported.

## Review a session

Open a project floor and choose **Replay**. The panel shows whether live event recording is on. Choose **Start replay** to inspect earlier events. Use the slider, the left and right arrow keys or **Previous** and **Next**. Choose **Play** to advance automatically at 1×, 4× or 16× speed. **Live** returns to the latest activity.

**Export Markdown** creates a session report. Review it for private details before sharing it. The panel also shows saved sessions when connected to a Hive that supports them.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` or `Cmd+K` | Open or close the command palette |
| `1` to `9` | Focus a seat outside inputs, menus and dialogs |
| `Enter` | Send a message |
| `Shift+Enter` | Insert a new line |
| `Alt+Enter` | Approve the first pending request outside inputs, menus and dialogs. Review it first. |
| `Esc` | Close the current dialog, menu or suggestions |
| `Ctrl+Shift+Space` | Show the Windows app |

## Share tasks with Hive

In **Settings**, set **Hive server address** or leave it blank for local Hive. Choose **Sync** to share tasks and notes. Editing the address pauses sync until you confirm it. **Disconnect** stops updates without deleting the database.

To connect other local tools, open **MCP & schedules** or run the following command.

```sh
pnpm hive:configs
```

Choose the configuration for your client. The snippets contain local paths. Keep them out of public issue reports. See [Hive and storage](ARCHITECTURE.md#local-hive) for the 15 available tools.

### Pages that can use Hive

Hive answers the Windows and Android apps, and the web studio on port 5174 of `localhost` or `127.0.0.1`. It refuses every other page, including other apps on the same computer. `pnpm studio` passes a changed `STAGEFLOOR_UI_PORT` on to Hive.

Earlier versions accepted a page on any local port. If you open the studio from another port, such as a `dist/` folder on port 8080, or from your own domain, list the full origin before you start Hive. Separate several with commas.

```sh
STAGEFLOOR_HIVE_ALLOWED_ORIGINS=http://localhost:8080 pnpm hive:http
```

In PowerShell, set `$env:STAGEFLOOR_HIVE_ALLOWED_ORIGINS` first. When Hive refuses the studio, **Settings** shows the value to set, and Hive prints the origin. Command-line tools and MCP clients are not affected.

A studio opened at a network address is another page too, even on port 5174. If you use `pnpm studio --lan` and open `http://192.168.1.20:5174` on a phone, list `http://192.168.1.20:5174`.

### Use Hive from another device

Hive listens on this computer only. To reach it from another device on a network you trust, set `STAGEFLOOR_HIVE_HOST` and a long random `STAGEFLOOR_HIVE_TOKEN`. Hive stops with an error if the token is missing. Earlier versions started without one.

```sh
STAGEFLOOR_HIVE_HOST=0.0.0.0 STAGEFLOOR_HIVE_TOKEN=<your token> pnpm hive:http
```

On the other device, enter the address and the same **Hive token** in **Settings** and choose **Sync**. The Windows app and `pnpm studio` read the same two variables when they start Hive, so enter the token there as well. If that device opens the studio at a network address, [list that address as well](#pages-that-can-use-hive). If it reaches Hive by a name instead of a number, put the name in `STAGEFLOOR_HIVE_ALLOWED_HOSTS`. Hive uses plain HTTP, which others on the network can read. Put it behind an HTTPS proxy when that matters.
