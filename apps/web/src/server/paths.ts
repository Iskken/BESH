import fs from "node:fs";
import path from "node:path";

/** Walk up from cwd to the repo root (the folder holding pnpm-workspace.yaml). */
export function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Could not find repo root (pnpm-workspace.yaml) above ${process.cwd()}`);
}

/**
 * The web app's folder. In a Vercel function the cwd is the app folder and pnpm-workspace.yaml isn't
 * shipped, so prefer the cwd when it holds the migrations.
 */
export function webRoot(): string {
  if (fs.existsSync(path.join(process.cwd(), "drizzle", "meta"))) return process.cwd();
  return path.join(repoRoot(), "apps", "web");
}
export const migrationsDir = () => path.join(webRoot(), "drizzle");
export const fixturesDir = () => path.join(webRoot(), "..", "..", "data", "fixtures");

