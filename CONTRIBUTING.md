# Contributing to Stage Floor

For a bug report, include your app version, platform, theme, steps and expected result. A small example using the sandbox is often enough. Remove private data from screenshots and logs. Use [private reporting](SECURITY.md) for security concerns.

## Before opening a pull request

Use Node.js 22.18+ and pnpm 9+. See the [build guide](docs/DEVELOPMENT.md) for native prerequisites.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

- Keep changes focused. Add a regression test for fixes to state, rendering, shortcuts, transport or Hive.
- Use the sandbox and temporary databases. Never commit local instructions, credentials, databases, signing keys, recordings or build output.
- Check desktop and phone layouts, dark and light themes, keyboard navigation and reduced motion. Keep body text contrast at least 4.5 to 1.
- Bundle fonts and artwork locally. Keep real server addresses out of source defaults.
- If you change a user workflow, update the [guide](docs/USAGE.md) and both themes of any affected tour screenshots.
