// Manage Lurk users (no auth; demo tooling).
//   pnpm users                         list users
//   pnpm users archive anna bence      hide users from the app, bot and checks (data kept)
//   pnpm users restore anna            bring them back
//   pnpm users add "Name"              add a team member (they link Telegram with /iam Name)
import "./env";
import { inArray } from "drizzle-orm";
import { closeDb, getDb, schema } from "../src/server/db";
import { newId, nowIso } from "../src/server/ids";

const [cmd, ...args] = process.argv.slice(2);
const db = await getDb();
const all = await db.select().from(schema.users);
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const pick = (names: string[]) =>
  names.map((n) => {
    const u = all.find((x) => x.id === n || x.id === `usr_${norm(n)}` || norm(x.name) === norm(n));
    if (!u) throw new Error(`No user "${n}". Users: ${all.map((x) => x.name).join(", ")}`);
    return u.id;
  });

if (cmd === "archive") {
  const ids = pick(args);
  await db.update(schema.users).set({ archivedAt: nowIso(), telegramChatId: null }).where(inArray(schema.users.id, ids));
} else if (cmd === "restore") {
  await db.update(schema.users).set({ archivedAt: null }).where(inArray(schema.users.id, pick(args)));
} else if (cmd === "add") {
  const name = args.join(" ").trim();
  if (!name) throw new Error('Usage: pnpm users add "Name"');
  await db.insert(schema.users).values({ id: newId("usr"), name, persona: null, about: null, telegramChatId: null, createdAt: nowIso() });
}
for (const u of await db.select().from(schema.users).orderBy(schema.users.createdAt))
  console.log(`${u.archivedAt ? "archived" : "active  "}  ${u.id.padEnd(22)} ${u.name}${u.telegramChatId ? "  (Telegram linked)" : ""}`);
await closeDb();
