// Types for the data the screens read. The data itself comes live from the Lurk app
// (apps/web, /api/ui/*): see src/lib/store.tsx. There is no built-in demo data any more.
export type StatusKind = "deal" | "watching" | "deadline" | "later" | "alternative" | "saved";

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
}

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
}


export const emptyProfile: Profile = {
  name: "",
  email: "",
  monthlyBudget: null,
  country: "Hungary",
  currency: "HUF",
  preferences: [],
  retailers: [],
  notifications: { deals: true, deadlines: true, weekly: false },
  learned: [],
  memory: [],
};
