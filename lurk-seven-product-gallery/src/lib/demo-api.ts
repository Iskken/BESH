// "Demo data" mode: a stand-in for the Lurk app's /api/ui/* endpoints that lives in this browser only. The
// wishlist runs its normal flow against it, so nothing here ever touches a real account. Synthetic USD
// records (mock register, architecture doc §12); the UI labels the mode "Demo data" while it's on.
import {
  emptyProfile,
  emptySavings,
  type Goal,
  type NudgeKind,
  type Profile,
  type Purchase,
  type SavingsState,
  type WishlistItem,
} from "./demo-data";

const MODE_KEY = "lurk_demo_mode";
const DATA_KEY = "lurk_demo_data";

export interface DemoData {
  items: WishlistItem[];
  /** Items removed from the wishlist view (a bought one still counts in savings). */
  hidden: string[];
  purchases: Purchase[];
  savings: SavingsState;
  profile: Profile;
}

export function isDemo(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(MODE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setDemo(on: boolean) {
  try {
    if (on) window.localStorage.setItem(MODE_KEY, "1");
    else {
      window.localStorage.removeItem(MODE_KEY);
      window.localStorage.removeItem(DATA_KEY);
    }
  } catch {
    // private mode: the demo still runs, it just isn't remembered
  }
}

const HOUR = 3_600_000;

function item(
  id: string,
  name: string,
  brand: string,
  price: number,
  savedHoursAgo: number,
  bucket: string,
): WishlistItem {
  return {
    id,
    name,
    brand,
    image: null,
    price,
    savedPrice: price,
    priceWhenSaved: price,
    currency: "USD",
    savedAt: new Date(Date.now() - savedHoursAgo * HOUR).toISOString(),
    note: "",
    status: "saved",
    priority: false,
    bucket,
    timing: "Demo item",
    recommendation: { title: "Demo item.", reasoning: "Synthetic demo data." },
    offers: [],
    alternatives: [],
    history: [],
    url: null,
    simulated: true,
  };
}

/** The seeded demo: three bought items ($105 saved of $600) and a recently saved $480 chair. */
export function seedDemo(now = Date.now()): DemoData {
  const bought = (i: WishlistItem, paid: number, daysAgo: number): WishlistItem => ({
    ...i,
    status: "bought",
    purchase: { paid, at: new Date(now - daysAgo * 24 * HOUR).toISOString() },
  });
  const items = [
    item("demo_chair", "Lounge chair", "Demo", 480, 2, "deals"),
    bought(item("demo_headphones", "Headphones", "Demo", 120, 24 * 40, "deals"), 100, 30),
    bought(item("demo_jacket", "Jacket", "Demo", 180, 24 * 30, "later"), 145, 20),
    bought(item("demo_monitor", "Monitor", "Demo", 300, 24 * 20, "priority"), 250, 10),
  ];
  return {
    items,
    hidden: [],
    purchases: items
      .filter((i) => i.purchase)
      .map((i) => ({
        id: i.id,
        name: i.name,
        priceWhenSaved: i.priceWhenSaved ?? null,
        currency: "USD",
        paid: i.purchase!.paid,
        at: i.purchase!.at,
      })),
    savings: {
      ...emptySavings,
      goals: [{ id: "goal_trip", name: "Weekend trip", cost: 450, currency: "USD" }],
    },
    profile: { ...emptyProfile, name: "Demo", currency: "USD", country: "Demo" },
  };
}

export function loadDemo(): DemoData {
  try {
    const raw = window.localStorage.getItem(DATA_KEY);
    if (raw) return JSON.parse(raw) as DemoData;
  } catch {
    // fall through to a fresh seed
  }
  const d = seedDemo();
  saveDemo(d);
  return d;
}

function saveDemo(d: DemoData) {
  try {
    window.localStorage.setItem(DATA_KEY, JSON.stringify(d));
  } catch {
    // nothing to remember in private mode
  }
}

export function resetDemo() {
  saveDemo(seedDemo());
}

function state(d: DemoData) {
  return {
    items: d.items.filter((i) => !d.hidden.includes(i.id)),
    profile: d.profile,
    userId: "demo",
    purchases: d.purchases,
    savings: d.savings,
  };
}

type Body = {
  action?: string;
  id?: string;
  name?: string;
  brand?: string | null;
  price?: number | null;
  note?: string | null;
  on?: boolean;
  bucket?: string;
  title?: string;
  deadline?: string | null;
  targetPrice?: number | null;
  occasion?: string | null;
  ids?: string[];
  patch?: Partial<Profile>;
  paid?: number;
  goal?: Goal;
  goalId?: string;
  kind?: NudgeKind;
  until?: string;
};

/** What the Lurk app would answer, from this browser's demo data. */
export function demoCall(path: string, body?: unknown): unknown {
  const d = loadDemo();
  const b = (body ?? {}) as Body;
  const at = (id: unknown) => d.items.find((i) => i.id === id);
  const patch = (id: unknown, p: Partial<WishlistItem>) => {
    d.items = d.items.map((i) => (i.id === id ? { ...i, ...p } : i));
  };
  /** Set an optional field, or clear it when the value is null. */
  const setOptional = <K extends "deadline" | "targetPrice" | "occasion">(
    id: unknown,
    key: K,
    value: WishlistItem[K] | null | undefined,
  ) => {
    d.items = d.items.map((i) => {
      if (i.id !== id) return i;
      const next = { ...i };
      if (value == null) delete next[key];
      else next[key] = value;
      return next;
    });
  };

  if (path === "/api/ui/items" && body) {
    const price = typeof b.price === "number" && b.price > 0 ? Math.round(b.price) : 0;
    const added = item(
      `demo_${Date.now().toString(36)}`,
      String(b.name ?? "Item"),
      String(b.brand ?? ""),
      price,
      0,
      "unsorted",
    );
    d.items.unshift({ ...added, note: String(b.note ?? ""), priceWhenSaved: price || null });
  } else if (path === "/api/ui/actions" && body) {
    switch (b.action) {
      case "remove": {
        const i = at(b.id);
        if (i?.purchase) d.hidden.push(i.id);
        else d.items = d.items.filter((x) => x.id !== b.id);
        break;
      }
      case "restore":
        d.hidden = d.hidden.filter((h) => h !== b.id);
        break;
      case "priority":
        patch(b.id, { priority: Boolean(b.on), bucket: b.on ? "priority" : "deals" });
        break;
      case "later":
        patch(b.id, { bucket: b.on ? "later" : "deals", status: b.on ? "later" : "saved" });
        break;
      case "bucket":
        patch(b.id, { bucket: String(b.bucket), priority: b.bucket === "priority" });
        break;
      case "note":
        patch(b.id, { note: String(b.note ?? "") });
        break;
      case "rename":
        patch(b.id, { name: String(b.title ?? "") });
        break;
      case "deadline":
        setOptional(b.id, "deadline", b.deadline);
        break;
      case "meta":
        if (b.targetPrice !== undefined) setOptional(b.id, "targetPrice", b.targetPrice);
        if (b.occasion !== undefined) setOptional(b.id, "occasion", b.occasion || null);
        break;
      case "order": {
        const ids = b.ids ?? [];
        const pos = new Map(ids.map((id, n) => [id, n]));
        d.items.sort((x, y) => (pos.get(x.id) ?? -1) - (pos.get(y.id) ?? -1));
        break;
      }
      case "profile":
        d.profile = { ...d.profile, ...b.patch };
        break;
      case "purchase": {
        const i = at(b.id);
        const paid = Number(b.paid);
        if (!i || !Number.isInteger(paid) || paid < 0)
          throw new Error("Enter what you paid, in whole units.");
        const when = new Date().toISOString();
        patch(i.id, { status: "bought", purchase: { paid, at: when } });
        // One record per item: confirming again replaces it.
        d.purchases = [
          ...d.purchases.filter((p) => p.id !== i.id),
          {
            id: i.id,
            name: i.name,
            priceWhenSaved: i.priceWhenSaved ?? null,
            currency: i.currency ?? null,
            paid,
            at: when,
          },
        ];
        break;
      }
      case "goal": {
        const g = b.goal;
        if (!g) break;
        const id = g.id || `goal_${Date.now().toString(36)}`;
        const next = { id, name: g.name, cost: g.cost ?? null, currency: g.currency };
        d.savings.goals = d.savings.goals.some((x) => x.id === id)
          ? d.savings.goals.map((x) => (x.id === id ? next : x))
          : [...d.savings.goals, next];
        break;
      }
      case "goal_remove":
        d.savings.goals = d.savings.goals.filter((g) => g.id !== b.goalId);
        break;
      case "goal_prompt_skip":
        d.savings.goalPromptSkipped = true;
        break;
      case "nudge_dismiss": {
        const cur = d.savings.dismissed[String(b.id)] ?? [];
        if (b.kind) d.savings.dismissed[String(b.id)] = [...new Set([...cur, b.kind])];
        break;
      }
      case "nudge_snooze":
        d.savings.snoozed[String(b.id)] = String(b.until);
        break;
    }
  }
  saveDemo(d);
  return state(d);
}
