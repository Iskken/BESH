import "./env";
import fs from "node:fs";
import { closeDb } from "../src/server/db";
import { seedDatabase } from "../src/server/seed";
import { dbPath } from "../src/server/paths";

// Full reset: delete the DB file (and WAL files), then migrate + seed from scratch.
const p = dbPath();
for (const f of [p, `${p}-wal`, `${p}-shm`]) if (fs.existsSync(f)) fs.rmSync(f);
const r = seedDatabase();
console.log(`Reset ${p}: ${r.offers} offers from ${r.file}`);
if (r.placeholder) console.warn("WARNING: placeholder offers loaded — not real data.");
closeDb();
