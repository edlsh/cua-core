#!/usr/bin/env bash
# Compare the hosts' locked core with a tarball of this checkout, without changing either host.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/cua-bench-work.XXXXXX")
trap 'rm -rf "$work"' EXIT
out=$(mktemp -d "${TMPDIR:-/tmp}/cua-bench-results.XXXXXX")
printf 'Results: %s\n' "$out"

mkdir -p "$work/cua-core/bench"
cp "$root"/bench/{widgets.py,policy.mjs,Window.swift} "$work/cua-core/bench/"
for host in pi omp; do
  src="$root/../$host-cua"
  dst="$work/$host-cua"
  mkdir "$dst"
  cp -R "$src"/{src,package.json,bun.lock} "$dst/"
  (cd "$dst" && bun install --frozen-lockfile --ignore-scripts)
done

(cd "$root" && bun run build)
tarball=$(cd "$root" && npm pack --ignore-scripts --pack-destination "$work" --silent)
for phase in before after; do
  if [[ "$phase" == after ]]; then
    for host in pi omp; do
      pkg="$work/$host-cua/node_modules/@edlsh/cua-core"
      mv "$pkg" "$work/$host-locked-core"
      mkdir "$pkg"
      tar xzf "$work/$tarball" -C "$pkg" --strip-components=1
    done
  fi
  CUA_TELEMETRY=0 uv run --python 3.12 --script "$work/cua-core/bench/widgets.py" "$@" | tee "$out/$phase.jsonl"
done
printf 'Results: %s/{before,after}.jsonl\n' "$out"
