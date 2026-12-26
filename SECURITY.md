# Reporting a security issue

Keep sensitive details private. Leave identifying information, logs and attachments out of public issues and pull requests.

Open the affected repository’s **Security** tab and choose [**Report a vulnerability**](https://github.com/Real-Fruit-Snacks/stage-floor/security/advisories/new) if it’s available. Otherwise, [request a private contact](https://github.com/Real-Fruit-Snacks/.github/issues/new?template=contact.yml). That request is public, so leave out the details.

Once you have a private channel, include the affected version, operating system and steps to reproduce with sample data. Keep real credentials, pairing links, screenshots of private work and database contents out of reports.

Expect an acknowledgement within seven days. Once the issue is confirmed, the maintainer will explain the planned fix or mitigation.

## What stays on the device

Stage Floor stores preferences, sandbox state and saved server profiles on the device. Paired profiles can include session tokens. Protect the browser profile or Windows account that runs the app. Removing a saved profile does not revoke an existing session on the server. Revoke access there if a device is lost.

The production web app caches static assets for offline use. Hive stores tasks, notes and handoffs in a local SQLite database. Treat the database and its backups as private.

## What connects to a server

T3 Code manages worktrees, terminals and model providers. A connected session can send prompts, files and tool results to that server and its configured providers. Review those settings and the requested action before granting approval.

Hive defaults to `127.0.0.1`. Its HTTP interface checks the host, accepts only the studio’s own origins, validates JSON writes and limits request bodies to 1 MiB. Other pages on the same computer are refused unless you [list them](docs/USAGE.md#pages-that-can-use-hive). Keep it local. It refuses to listen beyond this computer without a token, which the app stores with your other settings. The launcher’s `--lan` option makes the web app and a newly started T3 Code server reachable from the network.

Only pair with servers you trust. The Android client permits plain HTTP and WebSocket connections for local compatibility. Use HTTPS and secure WebSockets for remote access. Camera and notification permissions are optional.
