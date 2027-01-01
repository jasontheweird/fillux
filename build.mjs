// Builds the plugin into dist/ (code.js + ui.html), which manifest.json points at.
// ui.html is the editor's page (editor/index.html) with the plugin's CSS and the whole editor bundle inside it: Figma
// loads the plugin window from one HTML string, with no server to fetch files from.
import * as esbuild from "esbuild";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), at = (p) => resolve(here, p);
mkdirSync(at("dist"), { recursive: true });

await esbuild.build({
  entryPoints: [at("plugin/code.ts")],
  outfile: at("dist/code.js"),
  bundle: true,
  format: "iife",
  target: "es2017",   // the plugin sandbox runs modern JS, but not every newest syntax
  logLevel: "error",
});

const ui = await esbuild.build({
  entryPoints: [at("plugin/ui.ts")],
  bundle: true,
  write: false,
  format: "iife",
  minify: true,
  target: "es2020",
  alias: { paper: at("node_modules/paper/dist/paper-core.js") },
  logLevel: "error",
});

// every build carries the licences of the code inside it
const NOTICES = [["Fillux", "LICENSE"], ["hairline", "LICENSE-hairline.txt"], ...[["opentype.js", "LICENSE"], ["paper", "LICENSE.txt"], ["paperjs-offset", "LICENSE"], ["polygon-clipping", "LICENSE.md"], ["earcut", "LICENSE"]]
  .map(([lib, file]) => [lib, `node_modules/${lib}/${file}`])];
const licences = NOTICES.map(([lib, file]) => `Includes code from ${lib}.\n${readFileSync(at(file), "utf8").trim()}`).join("\n\n").replace(/\*\//g, "* /").replace(/<\/script/gi, "<\\/script");
const js = `/*! ${licences} */\n` + ui.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");

const page = readFileSync(at("editor/index.html"), "utf8")
  .replace("</head>", () => `<style>${readFileSync(at("plugin/plugin.css"), "utf8")}</style></head>`)
  .replace(/<\/body>\s*<\/html>\s*$/, () => `<script>${js}</script>\n</body></html>\n`);
if (!page.includes(js.slice(0, 200))) throw new Error("could not put the editor in its page (no </body></html> at the end of editor/index.html)");
writeFileSync(at("dist/ui.html"), page);

for (const f of ["code.js", "ui.html"]) console.log(`built dist/${f} (${(statSync(at(`dist/${f}`)).size / 1024).toFixed(1)} KB)`);
