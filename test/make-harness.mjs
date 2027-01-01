// Writes test/.harness.html: test/harness.html with dist/ui.html embedded, to open straight from disk.
import { readFileSync, writeFileSync } from "node:fs";
const here = new URL(".", import.meta.url);
const ui = readFileSync(new URL("../dist/ui.html", here), "utf8");
const page = readFileSync(new URL("harness.html", here), "utf8").replace('/*UI_HTML*/""', () => JSON.stringify(ui).replace(/<\/script/gi, "<\\/script"));
writeFileSync(new URL(".harness.html", here), page);
console.log("wrote test/.harness.html");
