import fs from "node:fs";
import path from "node:path";

// Next.js loads .env.local itself; tsx scripts don't, so load it here (Node ≥ 21).
for (const f of [".env.local", ".env"]) {
  const p = path.resolve(import.meta.dirname, "..", f);
  if (fs.existsSync(p)) process.loadEnvFile(p);
}
