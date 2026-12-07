# Contributing

Bug reports, protocol fixes, and small focused pull requests are welcome.

## Development Setup

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm build
```

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for Tauri desktop and Android build requirements.

## Guidelines

- Keep `stage-floor` a thin, local-first client: never embed cloud telemetry, external font CDNs, or personal hostnames/IPs in source defaults.
- Add or update unit tests in `tests/stage-floor.test.ts` when changing pathfinding, transport protocol codecs, persistence, or Hive MCP handlers.
- Preserve both `LX 263` dark default and `LX 512` light opt-in contrast (`>= 4.5:1` WCAG AA) across desktop (`1440x900`) and mobile (`390x844`) layouts.
- Keep commit messages factual and concise.
