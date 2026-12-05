import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

// Which Lurk app the extension talks to: local dev by default, production with
//   LURK_API=https://lurk-omega.vercel.app node build.mjs
const api = (process.env.LURK_API ?? "http://localhost:3000").replace(/\/$/, "");
const out = path.resolve(import.meta.dirname, "dist");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

await build({
  entryPoints: ["content", "background", "popup"].map((n) => path.resolve(import.meta.dirname, `src/${n}.js`)),
  bundle: true,
  format: "iife",
  target: "chrome120",
  outdir: out,
  define: { __LURK_API__: JSON.stringify(api) },
  logLevel: "info",
});

const manifest = fs.readFileSync(path.resolve(import.meta.dirname, "manifest.json"), "utf8").replaceAll("__LURK_API__", api);
fs.writeFileSync(path.join(out, "manifest.json"), manifest);
for (const f of ["src/popup.html", "src/popup.css"]) {
  fs.copyFileSync(path.resolve(import.meta.dirname, f), path.join(out, path.basename(f)));
}
fs.cpSync(path.resolve(import.meta.dirname, "icons"), path.join(out, "icons"), { recursive: true });
console.log(`Extension built for ${api} → ${out} (load it unpacked from chrome://extensions)`);
