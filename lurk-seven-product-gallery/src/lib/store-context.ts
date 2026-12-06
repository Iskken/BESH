import { createContext } from "react";

import type {
  Goal,
  NudgeKind,
  Plan,
  Profile,
  Purchase,
  SavingsState,
  WishlistItem,
} from "./demo-data";

// The context lives in its own module so hot reload of store.tsx doesn't create a second context
// (which made components throw "useStore must be used inside StoreProvider" during development).

export interface Store {
  items: WishlistItem[];
  profile: Profile;
  /** First load finished (successfully or not). */
  loaded: boolean;
  /** Last error talking to the Lurk app, if any. */
  error: string | null;
  /** Not signed in: the app shows "Sign in with Telegram" instead of data. */
  needsSignIn: boolean;
  /** The Lurk extension on this site: checking, not installed, installed with nothing saved yet, or ready. */
  extension: "checking" | "none" | "empty" | "ready";
  /** Called after a successful sign-in or sign-out. */
  onAuthChange: () => void;
  refresh: () => Promise<void>;
  addItem: (item: WishlistItem) => void;
  updateItem: (id: string, patch: Partial<WishlistItem>) => void;
  /** Swaps the whole item, so optional fields can be cleared. */
  replaceItem: (item: WishlistItem) => void;
  removeItem: (id: string) => void;
  moveItem: (id: string, toIndex: number) => void;
  /** Move an item to another section (priority, deals, later, upcoming). */
  moveToSection: (id: string, section: "priority" | "deals" | "later" | "upcoming") => void;
  updateProfile: (patch: Partial<Profile>) => Promise<void>;
  /** Search the stores again (fresh), or rebuild the item's page from what was already found. */
  research: (id: string, fresh: boolean) => void;
  addOpen: boolean;
  openAdd: () => void;
  closeAdd: () => void;
  /** Confirmed purchases (every one, also of items removed from the list): the savings bar's data. */
  purchases: Purchase[];
  /** Goals and nudge dismissals/snoozes. */
  savings: SavingsState;
  /** "Demo data" mode: synthetic records in this browser, kept apart from the real account. */
  demo: boolean;
  /** Confirm or edit a purchase; resolves to the short confirmation to show. */
  markPurchased: (id: string, paid: number) => Promise<string>;
  saveGoal: (goal: Goal) => void;
  removeGoal: (goalId: string) => void;
  skipGoalPrompt: () => void;
  dismissNudge: (id: string, kind: NudgeKind) => void;
  /** Hide the item's nudge until `until`; `remindAt` also asks the agent for a Telegram reminder. */
  snoozeNudge: (id: string, until: string, remindAt: string | null) => void;
  /** "Not true" on something the agent learned: removed now and never asserted again. */
  rejectLearned: (statement: string) => void;
  /** Ask the agent to look at the user again now (the result arrives with a later refresh). */
  refreshLearned: () => void;
  /** The agent's purchasing plan across the wishlist (null until it has made one). */
  plan: Plan | null;
  /** Ask the agent to redo the plan now (the result arrives with a later refresh). */
  refreshPlan: () => void;
  leaveDemo: () => void;
  restartDemo: () => void;
}

export const StoreContext = createContext<Store | null>(null);
