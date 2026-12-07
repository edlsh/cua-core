# @edlsh/cua-core

Host-neutral macOS desktop automation core backed by the [cua-driver](https://github.com/trycua/cua) `CuaDriver.app` daemon (`@trycua/cua-driver` 0.64.2), shared by `@edlsh/pi-cua` and `@edlsh/omp-cua`.

## What lives here

- `driver`: shared daemon connection management, automatic reconnect and stale-cache clearing, dynamic `listToolsJson()` schema/session discovery, `since` diff snapshot reconciliation, and macOS `/usr/bin/sips` JPEG screenshot compression.
- `render`: compact accessibility tree normalization, AppKit custom-action collapsing, `AXSecureTextField` + `is_password` redaction, range-value injection, menu-bar folding, diff rendering, `health_report` formatting, and context screenshot pruning.
- `schema`: strict Zod input schemas for `desktop_observe`, `desktop_act`, and `desktop_driver`.
- `jev`: privacy-filtered desktop candidate extraction, multi-chunk tournament targeting, hedged Vercel AI Gateway chooser, and Cloudflare Workers AI chooser.
- `config`: declarative `<agentDir>/cua.json` loader with `"!command"` credential resolvers.
- `desktop`: host-neutral `createDesktopCore(adapter, options)` tool/command/event registration factory.

## Development

```bash
bun install --frozen-lockfile --ignore-scripts
bun run check   # typecheck, unit tests, dist build, and package verification
```

To compare both hosts against their locked core and this checkout, run `bash bench/compare.sh` on macOS.
See [the cua-bench method and results](bench/README.md) for prerequisites, scope and per-trial data.
