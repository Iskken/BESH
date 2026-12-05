import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import { demoItems, demoProfile, type Profile, type WishlistItem } from "./demo-data";

// Single seam for data. Today it holds demonstration data in memory; to go live, load
// `items` and `profile` from the existing backend here and send each action to it.
export type AddMode = "link" | "photo" | "describe";

interface Store {
  items: WishlistItem[];
  profile: Profile;
  addItem: (item: WishlistItem) => void;
  updateItem: (id: string, patch: Partial<WishlistItem>) => void;
  /** Swaps the whole item, so optional fields can be cleared. */
  replaceItem: (item: WishlistItem) => void;
  removeItem: (id: string) => void;
  moveItem: (id: string, toIndex: number) => void;
  updateProfile: (patch: Partial<Profile>) => void;
  addOpen: boolean;
  addMode: AddMode;
  openAdd: (mode?: AddMode) => void;
  closeAdd: () => void;
}

const StoreContext = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<WishlistItem[]>(demoItems);
  const [profile, setProfile] = useState<Profile>(demoProfile);
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>("link");

  const addItem = useCallback((item: WishlistItem) => setItems((prev) => [item, ...prev]), []);
  const updateItem = useCallback(
    (id: string, patch: Partial<WishlistItem>) =>
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i))),
    [],
  );
  const replaceItem = useCallback(
    (item: WishlistItem) => setItems((prev) => prev.map((i) => (i.id === item.id ? item : i))),
    [],
  );
  const removeItem = useCallback(
    (id: string) => setItems((prev) => prev.filter((i) => i.id !== id)),
    [],
  );
  const moveItem = useCallback((id: string, toIndex: number) => {
    setItems((prev) => {
      const from = prev.findIndex((i) => i.id === id);
      const item = prev[from];
      if (!item) return prev;
      const next = prev.filter((i) => i.id !== id);
      next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, item);
      return next;
    });
  }, []);
  const updateProfile = useCallback(
    (patch: Partial<Profile>) => setProfile((prev) => ({ ...prev, ...patch })),
    [],
  );
  const openAdd = useCallback((mode: AddMode = "link") => {
    setAddMode(mode);
    setAddOpen(true);
  }, []);
  const closeAdd = useCallback(() => setAddOpen(false), []);

  const value = useMemo(
    () => ({
      items,
      profile,
      addItem,
      updateItem,
      replaceItem,
      removeItem,
      moveItem,
      updateProfile,
      addOpen,
      addMode,
      openAdd,
      closeAdd,
    }),
    [
      items,
      profile,
      addItem,
      updateItem,
      replaceItem,
      removeItem,
      moveItem,
      updateProfile,
      addOpen,
      addMode,
      openAdd,
      closeAdd,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useStore must be used inside StoreProvider");
  return store;
}
