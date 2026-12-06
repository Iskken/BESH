import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

// Which Lurk app the extension talks to: local dev by default, production with
//   LURK_API=https://lurk-omega.vercel.app node build.mjs
const api = (process.env.LURK_API ?? "http://localhost:3000").replace(/\/$/, "");
// The Lurk website the extension signs in automatically (no registration).
const web = (process.env.LURK_WEB ?? "http://localhost:8080").replace(/\/$/, "");
const out = path.resolve(import.meta.dirname, "dist");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

await build({
  // No toolbar button: the extension works through the Save to Lurk button on product pages.
  entryPoints: ["content", "background"].map((n) => path.resolve(import.meta.dirname, `src/${n}.js`)),
  bundle: true,
  format: "iife",
  target: "chrome120",
  outdir: out,
  define: { __LURK_API__: JSON.stringify(api), __LURK_WEB__: JSON.stringify(web) },
  logLevel: "info",
});

// A local build gets its own name, so it can sit next to the deployed extension on chrome://extensions.
const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)/.test(api);
const manifestJson = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "manifest.json"), "utf8").replaceAll("__LURK_API__", api));
if (isLocal) manifestJson.name = `${manifestJson.name} (local)`;
const manifest = JSON.stringify(manifestJson, null, 2);
fs.writeFileSync(path.join(out, "manifest.json"), manifest);
fs.cpSync(path.resolve(import.meta.dirname, "icons"), path.join(out, "icons"), { recursive: true });
console.log(`Extension built for ${api} (website ${web}) → ${out} (load it unpacked from chrome://extensions)`);

// The website's download (CI): LURK_ZIP_OUT=…/public/Lurk-Extension.zip zips the build into one folder.
const zipOut = process.env.LURK_ZIP_OUT;
if (zipOut) {
  const { execFileSync } = await import("node:child_process");
  const version = JSON.parse(manifest).version;
  const folder = path.join(path.dirname(out), `Lurk-Extension-${version}`);
  fs.rmSync(folder, { recursive: true, force: true });
  fs.cpSync(out, folder, { recursive: true });
  fs.rmSync(path.resolve(zipOut), { force: true });
  execFileSync("zip", ["-qr", path.resolve(zipOut), path.basename(folder)], { cwd: path.dirname(folder) });
  fs.rmSync(folder, { recursive: true, force: true });
  console.log(`Zipped v${version} → ${zipOut}`);
}
