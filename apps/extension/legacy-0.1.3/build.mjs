import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const out = path.resolve(import.meta.dirname, "dist");
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

await build({
  entryPoints: [path.resolve(import.meta.dirname, "src/popup.ts")],
  bundle: true,
  minify: true,
  format: "iife",
  target: "chrome120",
  outfile: path.join(out, "popup.js"),
  logLevel: "info",
});

await build({
  entryPoints: ["content", "background"].map((name) =>
    path.resolve(import.meta.dirname, `src/${name}.ts`),
  ),
  bundle: true,
  minify: true,
  format: "iife",
  target: "chrome120",
  outdir: out,
  logLevel: "info",
});

for (const f of ["manifest.json", "src/popup.html", "src/popup.css"]) {
  fs.copyFileSync(
    path.resolve(import.meta.dirname, f),
    path.join(out, path.basename(f)),
  );
}
fs.cpSync(path.resolve(import.meta.dirname, "icons"), path.join(out, "icons"), {
  recursive: true,
});
console.log(
  `Extension built → ${out} (load it unpacked from chrome://extensions)`,
);
