# Contributing

## Development setup

Use Node.js 22.19.0 or newer and Bun 1.4.5.

```bash
bun install --frozen-lockfile --ignore-scripts
bun run check
```

## Verification

- `bun run typecheck`: strict TypeScript checks for source and tests.
- `bun run test`: unit tests.
- `bun run build`: compile `src/` to `dist/`, the only runtime code the package ships.
- `bun run check:package`: verify `npm pack --dry-run` file allowlist, lazy `@trycua/cua-driver` loading, and Node ESM import of `dist/index.js`.

`pi-cua` and `omp-cua` depend on the published `@edlsh/cua-core` package. Cut a release here before bumping either host.

## Releases

Releases are cut by release-please from Conventional Commit messages (`fix:` for patch, `feat:` for minor while below 1.0) and published via npm trusted publishing (OIDC). Do not overwrite published versions or move release tags.
