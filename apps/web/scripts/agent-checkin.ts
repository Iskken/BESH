// Run one proactive check-in now (ignores the rate limit) and print what the agent decided.
//   LURK_USER=usr_default pnpm agent:checkin
import "./env";
import { closeDb } from "../src/server/db";
import { checkIn } from "../src/server/agent/proactive";

const userId = process.env.LURK_USER?.trim() || "usr_default";
const r = await checkIn(userId, { force: true });
console.log(r.sent ? `SENT: ${r.message}\n(why: ${r.why})` : `QUIET: ${r.why}`);
await closeDb();
