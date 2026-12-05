import { createContext } from "react";

import type { Profile, WishlistItem } from "./demo-data";

// The context lives in its own module so hot reload of store.tsx doesn't create a second context
// (which made components throw "useStore must be used inside StoreProvider" during development).
export type AddMode = "link" | "photo" | "describe";

export interface Store {
  items: WishlistItem[];
  profile: Profile;
  /** First load finished (successfully or not). */
  loaded: boolean;
  /** Last error talking to the Lurk app, if any. */
  error: string | null;
  /** Not signed in: the app shows "Sign in with Telegram" instead of data. */
  needsSignIn: boolean;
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
  updateProfile: (patch: Partial<Profile>) => void;
  /** Search the stores again (fresh), or rebuild the item's page from what was already found. */
  research: (id: string, fresh: boolean) => void;
  addOpen: boolean;
  addMode: AddMode;
  openAdd: (mode?: AddMode) => void;
  closeAdd: () => void;
}


export const StoreContext = createContext<Store | null>(null);
