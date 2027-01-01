// Bundles every test/*.test.ts into .test-out/ and runs them with Node's own test runner.
import { spawnSync } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), out = resolve(root, ".test-out");
rmSync(out, { recursive: true, force: true });
const tests = readdirSync(resolve(root, "test")).filter((f) => f.endsWith(".test.ts"));
await esbuild.build({
  absWorkingDir: root, entryPoints: tests.map((f) => `test/${f}`), outdir: out, outExtension: { ".js": ".mjs" },
  bundle: true, platform: "node", format: "esm", alias: { paper: resolve(root, "node_modules/paper/dist/paper-core.js") }, external: ["jsdom", "canvas"],
  banner: { js: 'import { createRequire as __cr } from "module"; const require = __cr(import.meta.url);' }, logLevel: "warning",
});
process.exit(spawnSync(process.execPath, ["--test", ...tests.map((f) => resolve(out, f.replace(/\.ts$/, ".mjs")))], { stdio: "inherit" }).status ?? 1);
