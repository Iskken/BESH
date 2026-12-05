import "./env";
import { closeDb, dbLabel } from "../src/server/db";
import { seedDatabase } from "../src/server/seed";

const r = await seedDatabase();
console.log(`Seeded ${r.offers} offers from ${r.file} into ${dbLabel()}`);
if (r.placeholder) console.warn("WARNING: placeholder offers loaded — not real data.");
await closeDb();
