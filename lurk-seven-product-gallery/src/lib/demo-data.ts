// Types for the data the screens read. The data itself comes live from the Lurk app
// (apps/web, /api/ui/*): see src/lib/store.tsx. There is no built-in demo data any more.
export type StatusKind =
  "deal" | "watching" | "deadline" | "later" | "alternative" | "saved" | "bought";

export interface Offer {
  retailer: string;
  price: number;
  delivery: string;
  availability: string;
  /** Live data: the product as listed at this store. */
  name?: string;
  url?: string | null;
  image?: string | null;
  inStock?: boolean | null;
  /** The listing the user saved (shown as the item itself, not as an option). */
  saved?: boolean;
  /** The item's own price at this store, without delivery (null when unknown). */
  itemPrice?: number | null;
  /** Delivery cost (0 = free), or null when the store doesn't show it. */
  shipping?: number | null;
  /** Checked to be the same model and variant as the saved item. */
  verified?: boolean;
}

export interface Alternative {
  name: string;
  brand: string;
  image: string | null;
  price: number;
  why: string;
  url?: string | null;
  retailer?: string;
  inStock?: boolean | null;
}

export interface WishlistItem {
  id: string;
  name: string;
  brand: string;
  image: string | null;
  /** Current best-known price. */
  price: number;
  /** Price when the item was saved. */
  savedPrice: number;
  note: string;
  status: StatusKind;
  priority: boolean;
  /** ISO date (YYYY-MM-DD). */
  deadline?: string;
  occasion?: string;
  targetPrice?: number;
  timing: string;
  recommendation: { title: string; reasoning: string };
  offers: Offer[];
  alternatives: Alternative[];
  /** Oldest to newest. */
  history: number[];
  /** Product page, when the item came from a shop link. */
  url?: string | null;
  /** The agent's bucket: urgent, planned, someday or unsorted. */
  bucket?: string;
  /** Prices come (partly) from simulated history. */
  simulated?: boolean;
  /** Whether Lurk is searching the stores for this item right now. */
  search?: ItemSearch;
  /** ISO 4217 currency of every amount on this item (HUF when absent). */
  currency?: string;
  /** When the item was saved (ISO). */
  savedAt?: string;
  /** The item's price recorded when it was saved, without delivery; null when the page showed none. */
  priceWhenSaved?: number | null;
  /** The user confirmed buying it (what they paid for the item, without delivery). */
  purchase?: { paid: number; at: string } | null;
}

/** A confirmed purchase. Counted once per item (confirming again replaces what was paid). */
export interface Purchase {
  id: string;
  name: string;
  /** The comparable price recorded when the item was saved (item only, without delivery), if any. */
  priceWhenSaved: number | null;
  currency: string | null;
  paid: number;
  at: string;
}

/** Something the user is saving for, to weigh a purchase against. */
export interface Goal {
  id: string;
  name: string;
  /** Estimated cost, if the user gave one. */
  cost: number | null;
  currency: string;
}

export type NudgeKind = "target" | "cheaper" | "goal" | "recent";

/** Goals and what the user did with nudges (stored per user, like the rest of the wishlist). */
export interface SavingsState {
  goals: Goal[];
  /** "Skip" on the add-a-goal prompt. */
  goalPromptSkipped: boolean;
  /** Item id → nudge kinds dismissed for it. */
  dismissed: Record<string, NudgeKind[]>;
  /** Item id → ISO time its nudges come back. */
  snoozed: Record<string, string>;
}

export const emptySavings: SavingsState = {
  goals: [],
  goalPromptSkipped: false,
  dismissed: {},
  snoozed: {},
};

export interface ItemSearch {
  state: "searching" | "ready" | "failed" | "idle";
  /** When the current search started (ISO), while searching. */
  startedAt: string | null;
  /** The agent has read the user's note for this search. */
  understood: boolean;
  /** What the last finished search found, or why it failed. */
  outcome?: SearchOutcome | null;
}

export interface SearchOutcome {
  status: "found" | "nothing" | "failed";
  at: string;
  sameStores: number;
  alternatives: number;
  pagesChecked: number;
  /** "ai_unavailable", "search_errors", "budget" */
  problems: string[];
  detail?: string;
}

export interface Profile {
  name: string;
  email: string;
  monthlyBudget: number | null;
  country: string;
  /** Language the assistant replies in (Telegram and the Assistant page). */
  language: string;
  currency: string;
  preferences: string[];
  retailers: string[];
  notifications: { deals: boolean; deadlines: boolean; weekly: boolean };
  /** What the agent learned (read-only). */
  learned?: { text: string; strength: number }[];
  /** What the agent remembers (read-only). */
  memory?: { kind: string; content: string; remindAt: string | null }[];
  telegramConnected?: boolean;
  telegramChatId?: string | null;
  telegramUsername?: string | null;
  telegramBotUsername?: string;
  /** What the agent has worked out about the user from what they do; null until it has looked. */
  agentProfile?: AgentProfile | null;
}

/** The agent's purchasing plan across the whole wishlist (apps/web agent/plan.ts). Amounts come from code. */
export type PlanDecision = "buy_now" | "buy_by" | "wait" | "consider_alternative" | "drop";
export interface PlanItem {
  missionId: string;
  title: string;
  rank: number;
  decision: PlanDecision;
  buyBy: string | null;
  reason: string;
  option: {
    offerId: string;
    title: string;
    store: string;
    total: number | null;
    url: string | null;
    kind: "saved" | "same" | "alternative";
    inStock: boolean | null;
    /** Total minus the listing they saved (negative = cheaper), when both are known. */
    vsSaved?: number | null;
  } | null;
  price: number | null;
}
export interface Plan {
  headline: string;
  items: PlanItem[];
  insights: { kind: string; text: string; missionIds: string[] }[];
  money: {
    plannedThisMonth: number;
    plannedCount: number;
    unknownPrices: number;
    budget: number | null;
    currency: string;
  };
  builtAt: string;
}

export interface AgentProfile {
  summary: string;
  traits: { statement: string; area: string; confidence: "high" | "medium" | "low" }[];
  brandsLiked: string[];
  brandsAvoided: string[];
  priceSensitivity: "low" | "medium" | "high" | "unknown";
  upcoming: { what: string; date: string | null }[];
  openQuestion: string | null;
  builtAt: string;
}

export const emptyProfile: Profile = {
  name: "",
  email: "",
  monthlyBudget: null,
  country: "Hungary",
  language: "English",
  currency: "HUF",
  preferences: [],
  retailers: [],
  notifications: { deals: true, deadlines: true, weekly: false },
  learned: [],
  memory: [],
};
