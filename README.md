# Stage Floor

Manage T3 Code agents in a pixel art studio

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/assets/cover-dark.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/assets/cover-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/cover-dark.svg">
  <img alt="Stage Floor. A pixel art robot in orange headphones works by a mountain lake at sunrise." src="docs/assets/cover-light.svg" width="100%">
</picture>

[Take the tour](https://real-fruit-snacks.github.io/stage-floor/#surfaces) · [Windows installers](https://github.com/Real-Fruit-Snacks/stage-floor/releases/latest) · [Android v1.0.1](https://github.com/Real-Fruit-Snacks/stage-floor/releases/tag/v1.0.1)

## Try the sandbox

With Git, Node.js 22.18+ and pnpm 9+ installed, run these commands in a terminal.

```sh
git clone https://github.com/Real-Fruit-Snacks/stage-floor.git
cd stage-floor
pnpm install --frozen-lockfile
pnpm dev --open
```

The sandbox uses sample projects. Choose **Sandbox** in the header to pair your own T3 Code server.
The signed Android build still uses the earlier interface.

## Inside the studio

- Open a project floor and select an agent to follow its thread.
- Review proposed changes, questions and commands in one inbox.
- Create a character for each agent and switch between Studio and Split views.
- Share tasks and notes across local tools with the optional SQLite Hive.

## Guides

[Setup and shortcuts](docs/USAGE.md) · [Architecture](docs/ARCHITECTURE.md) · [Development](docs/DEVELOPMENT.md)

[Changes](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Report an issue](https://github.com/Real-Fruit-Snacks/stage-floor/issues)

## License

[MIT](LICENSE)
