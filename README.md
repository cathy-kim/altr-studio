# ALTR Studio

ALTR Studio is a desktop studio for making story packs (`.ocpack`): characters, worlds, scenes and pictures,
put together with the help of AI models you connect yourself and of plugins that run on your machine.

This repository is the open-source edition of the studio. It is published from a private repository
by an export tool, so its history starts at the first public release.

## Build

You need Node.js 22 or later and pnpm (the version is pinned in `package.json` as `packageManager`).

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm desktop:dev   # run the desktop studio in development mode
```

## npm packages

The pack SDK and the plugin contract are published to npm for plugin authors and tools: `npm install @brnd-corp/altr-pack @brnd-corp/altr-plugin-api`.
`@brnd-corp/altr-world-format` is not published yet: it stays private until its release is approved.
Maintainers build them with `pnpm packages:build`, check the tarballs with `pnpm packages:check`, and publish with `pnpm publish` only
(it swaps `exports` for `publishConfig.exports` and `workspace:^` for version ranges; `npm publish` is refused).

## Licenses

This repository holds code and documents under different licenses:

| Part | License |
|---|---|
| The studio application (everything not listed below) | AGPL-3.0-only, see [LICENSE](LICENSE) |
| The packages listed under "Apache-2.0 packages" below (pack SDK, plugin contract, world format) | Apache-2.0, see the `LICENSE` file in each package |
| The `.ocpack` format specification and example packs (`docs/ocpack-spec`) | CC-BY-4.0, see [docs/ocpack-spec/LICENSE](docs/ocpack-spec/LICENSE) |
| Format specification (`docs/world-format-spec`) | CC-BY-4.0, see [docs/world-format-spec/LICENSE](docs/world-format-spec/LICENSE) |
| Third-party dependencies and bundled code | their own licenses, see [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES) |

Apache-2.0 packages:

- `packages/pack`
- `packages/plugin-api`
- `packages/world-format`

The names and logos of ALTR Studio and ALTR are trademarks and are not covered by these licenses.
See [TRADEMARKS.md](TRADEMARKS.md) before you publish a fork.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first: every contributor signs the
[Contributor License Agreement](CLA.md) once, from the pull request.

## Security

Please do not report security problems in public issues. See [SECURITY.md](SECURITY.md).
