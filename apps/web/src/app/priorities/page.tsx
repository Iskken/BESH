import { currentUserId } from "@/server/user";
import { loadContext } from "@/server/agent/context";
import { toBoard } from "@/server/agent/board";
import { chooseProvider } from "@/server/llm";
import { PriorityBoard } from "@/components/priority-board";

export const dynamic = "force-dynamic";

export default async function PrioritiesPage() {
  const ctx = await loadContext(await currentUserId());
  const board = toBoard(ctx, null);
  const ai = chooseProvider();
  return <PriorityBoard initial={board} aiLabel={ai.provider === "fake" ? "simple rules (no AI key)" : ai.provider} />;
}
