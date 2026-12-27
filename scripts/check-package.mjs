import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

// Run after `bun run build`: the tarball ships dist/, which only the build produces.
const packed = JSON.parse(execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
  encoding: "utf8",
}));
// npm 11 and older print an array of tarballs; npm 12 prints an object keyed by package name.
const [tarball] = Array.isArray(packed) ? packed : Object.values(packed);
const modules = ["config", "desktop", "driver", "index", "jev", "render", "schema", "verify"];
const expectedFiles = [
  "LICENSE",
  "README.md",
  "package.json",
  "skills/desktop/SKILL.md",
  ...modules.flatMap(name => [`dist/${name}.js`, `dist/${name}.d.ts`]),
];
assert.deepEqual(tarball.files.map(({ path }) => path).sort(), expectedFiles.sort());

// Hosts load the entry point at startup whether or not desktop tools are ever used, so @trycua/cua-driver loads on first use.
for (const name of modules) {
  const source = readFileSync(new URL(`../dist/${name}.js`, import.meta.url), "utf8");
  const eager = /^import\s(?!type\b)[^;]*?from\s+["']@trycua\/cua-driver["']/m.exec(source);
  assert.equal(eager, null, `dist/${name}.js imports @trycua/cua-driver at load; import it dynamically where first used`);
}

// Verify the compiled entry point loads cleanly under Node ESM (catches lingering .ts import specifiers).
const entry = await import(new URL("../dist/index.js", import.meta.url).href);
assert.ok(Object.keys(entry).length > 0, "dist/index.js exports nothing");
console.log(`Package contents verified: ${tarball.files.length} files (${tarball.size} bytes packed); entry point loads with ${Object.keys(entry).length} exports`);
