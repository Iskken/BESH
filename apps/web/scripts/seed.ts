import "./env";
import { closeDb } from "../src/server/db";
import { seedDatabase } from "../src/server/seed";
import { dbPath } from "../src/server/paths";

const r = seedDatabase();
console.log(`Seeded ${r.offers} offers from ${r.file} into ${dbPath()}`);
if (r.placeholder) console.warn("WARNING: placeholder offers loaded — not real data.");
closeDb();
