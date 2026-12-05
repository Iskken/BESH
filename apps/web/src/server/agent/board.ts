import type { AgentContext, Bucket, WishItem } from "./context";
import { cheapestSame, savedOffer } from "./context";

/** View model for the priorities board. All money comes from offer data (integer HUF; null = unknown). */
export interface BoardCard {
  missionId: string;
  title: string;
  comment: string | null;
  savedAt: string;
  bucket: Bucket;
  reason: string | null;
  deadline: string | null;
  setBy: "agent" | "user" | null;
  savedTotal: number | null;
  savedPrice: number | null;
  savedRetailer: string | null;
  best: { retailer: string; total: number; condition: string } | null;
  /** Saved total minus the cheapest identical offer's total, when both are fully known. */
  saving: number | null;
  atLow: boolean;
  alternatives: number;
  /** Added by talking to the agent (no product page). */
  fromChat: boolean;
}

export interface Board {
  userName: string;
  cards: BoardCard[];
  sortedAt: string | null;
}

export function toCard(i: WishItem): BoardCard {
  const saved = savedOffer(i);
  const best = cheapestSame(i);
  const saving = saved?.total != null && best?.total != null && best.id !== saved.id && best.total < saved.total ? saved.total - best.total : null;
  return {
    missionId: i.missionId,
    title: i.title,
    comment: i.comment,
    savedAt: i.savedAt,
    bucket: i.priority?.bucket ?? "unsorted",
    reason: i.priority?.reason ?? null,
    deadline: i.priority?.deadline ?? null,
    setBy: i.priority?.setBy ?? null,
    savedTotal: saved?.total ?? null,
    savedPrice: saved?.price ?? null,
    savedRetailer: saved?.retailer ?? null,
    best: best && best.total != null && best.id !== saved?.id ? { retailer: best.retailer, total: best.total, condition: best.condition } : null,
    saving,
    atLow: i.offers.some((o) => o.kind !== "substitute" && !!o.stats?.isNew60Low),
    alternatives: i.offers.filter((o) => o.kind !== "saved").length,
    fromChat: !!saved?.url.startsWith("lurk://chat/"),
  };
}

export function toBoard(ctx: AgentContext, sortedAt: string | null): Board {
  return { userName: ctx.userName, cards: ctx.items.map(toCard), sortedAt };
}
