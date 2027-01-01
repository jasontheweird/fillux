// Makes release/fillux-plugin.zip: the built plugin, ready to import in Figma without Node.js. Run `npm run pack`.
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), out = resolve(here, "release"), folder = resolve(out, "Fillux");
rmSync(out, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
for (const f of ["manifest.json", "dist/code.js", "dist/ui.html", "LICENSE", "LICENSE-hairline.txt"]) cpSync(resolve(here, f), resolve(folder, f));
writeFileSync(resolve(folder, "INSTALL.txt"), `Install Fillux

1. Move this Fillux folder somewhere it can stay, such as Documents. Figma reads the plugin from it.
2. Open the Figma desktop app and any design file.
3. Choose Plugins > Development > Import plugin from manifest...
4. Pick manifest.json in this folder.

Run it any time from Plugins > Development > Fillux.

To update: download the new version, replace the files in this folder, then close Fillux and open it again.
Guide: https://github.com/jasontheweird/fillux/blob/main/docs/guide.md
`);
const made = spawnSync("zip", ["-rqX", "fillux-plugin.zip", "Fillux"], { cwd: out, stdio: "inherit" });
if (made.status !== 0) throw new Error("could not make the zip (is the zip command installed?)");
console.log("made release/fillux-plugin.zip");
