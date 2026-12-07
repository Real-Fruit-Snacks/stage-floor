# Security Policy

## Scope

`stage-floor` runs locally on your machine or private mesh network (such as NetBird or WireGuard) and connects directly to a user-operated `t3code` server and optional local `stagefloor-hive` SQLite HTTP/MCP server.

Key local boundaries:
- `stagefloor-hive` HTTP API binds to `127.0.0.1` only, enforces `Host` header allowlists, restricts CORS to explicit localhost/Tauri origins, enforces strict `Content-Type: application/json` (`415`) on state-changing writes, and caps request bodies at `1 MiB`.
- `T3CodeTransport` exchanges bearer credentials for short-lived `wsTicket` tokens over HTTP before opening WebSockets and fails closed when authentication is rejected.
- Tauri desktop builds enforce an explicit Content Security Policy in `src-tauri/tauri.conf.json` and run `stagefloor-hive` strictly on loopback.

## Reporting a Vulnerability

Do not open a public issue for security vulnerabilities. Report them privately through [GitHub Security Advisories](https://github.com/Real-Fruit-Snacks/stage-floor/security/advisories/new) with reproduction steps and affected versions.
