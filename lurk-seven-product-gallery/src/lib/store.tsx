import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { StoreContext, type Store } from "./store-context";

import {
  emptyProfile,
  emptySavings,
  type Goal,
  type NudgeKind,
  type Plan,
  type Profile,
  type Purchase,
  type SavingsState,
  type WishlistItem,
} from "./demo-data";
import { demoCall, isDemo, resetDemo as reseedDemo, setDemo } from "./demo-api";
import { purchaseMessage } from "./savings";

// Single seam for data: everything is loaded from, and every action is sent to, the Lurk app
// (apps/web) and its Neon database. The same agent that runs the Telegram bot sorts the list.
export const API =
  (import.meta.env["VITE_LURK_API"] as string | undefined) ?? "http://localhost:3000";
const POLL_MS = 5000;

/** Which Lurk user to act as: ?user=usr_… once (remembered in this browser), else the app's default user. */
/** The session token from "Sign in with Telegram", kept in this browser. No token = not signed in. */
const SESSION_KEY = "lurk_session";
export function getSession(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}
export function setSession(token: string | null) {
  try {
    if (token) window.localStorage.setItem(SESSION_KEY, token);
    else window.localStorage.removeItem(SESSION_KEY);
    window.localStorage.removeItem("lurk_user"); // old, insecure way of picking a user
  } catch {
    // storage blocked: the user will be asked to sign in again
  }
}
function userHeader(): Record<string, string> {
  const token = getSession();
  return token ? { "X-Lurk-Session": token } : {};
}

export class NotSignedIn extends Error {}

async function call<T>(path: string, body?: unknown): Promise<T> {
  // Demo data mode answers from this browser, never from (or to) a real account.
  if (isDemo()) return demoCall(path, body) as T;
  const init: RequestInit =
    body === undefined
      ? { cache: "no-store", headers: userHeader() }
      : {
          method: "POST",
          headers: { "Content-Type": "application/json", ...userHeader() },
          body: JSON.stringify(body),
          cache: "no-store",
        };
  const res = await fetch(`${API}${path}`, init);
  const json = await res.json().catch(() => ({}));
  if (res.status === 401) throw new NotSignedIn(json?.error?.message ?? "Not signed in");
  if (!res.ok) throw new Error(json?.error?.message ?? `Lurk app answered ${res.status}`);
  return json as T;
}

type State = {
  items: WishlistItem[];
  profile: Profile;
  userId?: string;
  purchases?: Purchase[];
  savings?: SavingsState;
  plan?: Plan | null;
};

/**
 * "Sign out of this browser" is remembered here, so the extension doesn't sign the site straight back in.
 * Signing in on purpose (Open my wishlist, the extension's link, Telegram) clears it.
 */
const SIGNED_OUT_KEY = "lurk_signed_out";
function signedOut(): boolean {
  try {
    return window.localStorage.getItem(SIGNED_OUT_KEY) === "1";
  } catch {
    return false;
  }
}
/**
 * The first-run guide was shown in this browser: when the first item arrives, the wishlist celebrates it once
 * ("Saved! 🎉" and what happens next) before showing the list.
 */
const ONBOARDING_KEY = "lurk_onboarding";
export function startOnboarding() {
  try {
    window.localStorage.setItem(ONBOARDING_KEY, "1");
  } catch {
    // private mode: no celebration, the wishlist shows directly
  }
}
export function finishOnboarding() {
  try {
    window.localStorage.removeItem(ONBOARDING_KEY);
  } catch {
    // nothing stored
  }
}
export function onboardingPending(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_KEY) === "1";
  } catch {
    return false;
  }
}

/** Whether this browser was signed out on purpose (the sign-in screen offers "Open my wishlist" then). */
export const isSignedOut = signedOut;
function setSignedOut(on: boolean) {
  try {
    if (on) window.localStorage.setItem(SIGNED_OUT_KEY, "1");
    else window.localStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // private mode: nothing to remember
  }
}

/** The Lurk extension on this site: checking, not installed, installed with nothing saved yet, or ready. */
export type ExtensionStatus = "checking" | "none" | "empty" | "ready";

export function StoreProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [profile, setProfile] = useState<Profile>(emptyProfile);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [savings, setSavings] = useState<SavingsState>(emptySavings);
  const [demo, setDemoOn] = useState(false);
  const [extension, setExtension] = useState<ExtensionStatus>("checking");
  /** This site's account (from the API) and the extension's account (from its content script). */
  const siteUser = useRef<string | null | undefined>(undefined);
  const extensionUser = useRef<string | null | undefined>(undefined);
  const switching = useRef(false);
  const [addOpen, setAddOpen] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const removed = useRef(new Set<string>());
  // While the user is editing, polls don't overwrite what they're typing.
  const editingUntil = useRef(0);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const apply = useCallback((s: State) => {
    setItems(s.items);
    setProfile({ ...emptyProfile, ...s.profile });
    setPurchases(s.purchases ?? []);
    setPlan(s.plan ?? null);
    setSavings({ ...emptySavings, ...s.savings });
  }, []);

  const refresh = useCallback(async () => {
    try {
      setDemoOn(isDemo());
      if (!getSession() && !isDemo()) {
        siteUser.current = null;
        setNeedsSignIn(true);
        setItems([]);
        return;
      }
      const s = await call<State>("/api/ui/state");
      siteUser.current = s.userId ?? null;
      if (Date.now() >= editingUntil.current) apply(s);
      setNeedsSignIn(false);
      setError(null);
    } catch (e) {
      if (e instanceof NotSignedIn) {
        siteUser.current = null;
        setSession(null);
        setNeedsSignIn(true);
        setItems([]);
        setError(null);
        return;
      }
      setError(
        `Can't reach the Lurk app at ${API}. Is \`pnpm dev\` running? (${(e as Error).message})`,
      );
    } finally {
      setLoaded(true);
    }
  }, [apply]);

  useEffect(() => {
    // ?demo=1 turns Demo data mode on in this browser, ?demo=0 turns it off.
    if (typeof window !== "undefined") {
      const flag = new URLSearchParams(window.location.search).get("demo");
      if (flag === "1" || flag === "0") setDemo(flag === "1");
    }
    void refresh();
    const t = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [refresh]);

  // Same account as the extension, without registration: the extension (its content script runs on this site)
  // says which account it uses; when this site is signed out or on another account, it hands over a one-time
  // code and the site switches. The extension's token never reaches the page.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const origin = window.location.origin;
    const post = (type: string) => window.postMessage({ type }, origin);
    const reconcile = () => {
      const ext = extensionUser.current;
      if (!ext || siteUser.current === undefined || switching.current || signedOut() || isDemo())
        return;
      if (ext !== siteUser.current) {
        switching.current = true;
        post("lurk:request-handoff");
      }
    };
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== origin) return;
      const d = e.data as { type?: string; userId?: string | null; code?: string | null };
      if (d?.type === "lurk:extension-ready") post("lurk:hello");
      if (d?.type === "lurk:account") {
        extensionUser.current = d.userId ?? null;
        setExtension(d.userId ? "ready" : "empty");
        reconcile();
      }
      if (d?.type === "lurk:handoff") {
        if (typeof d.code !== "string") {
          switching.current = false;
          return;
        }
        redeemHandoff(d.code)
          .then(() => refresh())
          .finally(() => {
            switching.current = false;
          });
      }
    };
    window.addEventListener("message", onMessage);
    post("lurk:hello");
    const t = window.setTimeout(() => setExtension((x) => (x === "checking" ? "none" : x)), 1500);
    const poll = window.setInterval(reconcile, POLL_MS);
    // Until the extension has an account (nothing saved yet), keep asking: the first Save creates it, and this
    // page then signs in and shows the item without a refresh.
    const ask = window.setInterval(() => {
      if (typeof extensionUser.current !== "string") post("lurk:hello");
    }, 2000);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(t);
      window.clearInterval(poll);
      window.clearInterval(ask);
    };
  }, [refresh]);

  /** Send an action; the server answers with the fresh state. */
  const send = useCallback(
    async (body: unknown) => {
      try {
        const s = await call<State>("/api/ui/actions", body);
        if (Date.now() >= editingUntil.current) apply(s);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [apply],
  );
  /** Debounced send for text fields (one request after typing stops). */
  const sendLater = useCallback(
    (key: string, body: unknown) => {
      editingUntil.current = Date.now() + 1500;
      const old = timers.current.get(key);
      if (old) clearTimeout(old);
      timers.current.set(
        key,
        setTimeout(() => {
          timers.current.delete(key);
          void send(body);
        }, 700),
      );
    },
    [send],
  );

  const addItem = useCallback(
    (item: WishlistItem) => {
      // Undo of a removal brings the same item back.
      if (removed.current.has(item.id)) {
        removed.current.delete(item.id);
        setItems((prev) => [item, ...prev.filter((i) => i.id !== item.id)]);
        void send({ action: "restore", id: item.id });
        return;
      }
      setItems((prev) => [item, ...prev]);
      void call("/api/ui/items", {
        name: item.name,
        url: item.url ?? null,
        brand: item.brand || null,
        price: item.price > 0 ? Math.round(item.price) : null,
        note: item.note || null,
        deadline: item.deadline ?? null,
      })
        .then(() => refresh())
        .catch((e) => setError((e as Error).message));
    },
    [refresh, send],
  );

  const updateItem = useCallback(
    (id: string, patch: Partial<WishlistItem>) => {
      const before = itemsRef.current.find((i) => i.id === id);
      setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...patch } : i)));
      if (!before) return;
      if (patch.note !== undefined)
        sendLater(`note:${id}`, { action: "note", id, note: patch.note });
      if (patch.priority !== undefined && patch.priority !== before.priority) {
        setItems((prev) =>
          prev.map((i) =>
            i.id === id ? { ...i, bucket: patch.priority ? "priority" : "deals" } : i,
          ),
        );
        void send({ action: "priority", id, on: patch.priority });
      }
      if (
        patch.status !== undefined &&
        (patch.status === "later") !== (before.status === "later")
      ) {
        setItems((prev) =>
          prev.map((i) =>
            i.id === id ? { ...i, bucket: patch.status === "later" ? "later" : "deals" } : i,
          ),
        );
        void send({ action: "later", id, on: patch.status === "later" });
      }
      if (patch.deadline !== undefined && patch.deadline !== before.deadline)
        void send({ action: "deadline", id, deadline: patch.deadline });
      if (patch.targetPrice !== undefined)
        sendLater(`target:${id}`, {
          action: "meta",
          id,
          targetPrice: Math.round(patch.targetPrice),
        });
      if (patch.occasion !== undefined)
        sendLater(`occasion:${id}`, { action: "meta", id, occasion: patch.occasion });
    },
    [send, sendLater],
  );

  const replaceItem = useCallback(
    (item: WishlistItem) => {
      const before = itemsRef.current.find((i) => i.id === item.id);
      setItems((prev) => prev.map((i) => (i.id === item.id ? item : i)));
      if (!before) return;
      if (before.deadline && !item.deadline)
        void send({ action: "deadline", id: item.id, deadline: null });
      if (before.targetPrice != null && item.targetPrice == null)
        void send({ action: "meta", id: item.id, targetPrice: null });
      if (before.occasion && !item.occasion)
        void send({ action: "meta", id: item.id, occasion: null });
      if ((before.status === "later") !== (item.status === "later"))
        void send({ action: "later", id: item.id, on: item.status === "later" });
    },
    [send],
  );

  const removeItem = useCallback(
    (id: string) => {
      removed.current.add(id);
      setItems((prev) => prev.filter((i) => i.id !== id));
      void send({ action: "remove", id });
    },
    [send],
  );

  const moveItem = useCallback(
    (id: string, toIndex: number) => {
      const prev = itemsRef.current;
      const from = prev.findIndex((i) => i.id === id);
      const item = prev[from];
      if (!item) return;
      const next = prev.filter((i) => i.id !== id);
      next.splice(Math.max(0, Math.min(toIndex, next.length)), 0, item);
      setItems(next);
      void send({ action: "order", ids: next.map((i) => i.id) });
    },
    [send],
  );

  const moveToSection = useCallback(
    (id: string, section: "priority" | "deals" | "later" | "upcoming") => {
      setItems((prev) =>
        prev.map((i) =>
          i.id === id
            ? {
                ...i,
                bucket: section,
                priority: section === "priority",
                status: section === "later" ? "later" : i.status === "later" ? "saved" : i.status,
              }
            : i,
        ),
      );
      void send({ action: "bucket", id, bucket: section });
    },
    [send],
  );

  const updateProfile = useCallback(
    async (patch: Partial<Profile>) => {
      // Learned data and connection flags are read-only (the agent and Telegram set them).
      const {
        learned: _l,
        memory: _m,
        telegramConnected: _tc,
        telegramBotUsername: _tb,
        ...rest
      } = patch;
      if (!Object.keys(rest).length) return;
      editingUntil.current = Number.POSITIVE_INFINITY;
      try {
        const state = await call<State>("/api/ui/actions", { action: "profile", patch: rest });
        apply(state);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
        throw e;
      } finally {
        editingUntil.current = Date.now();
      }
    },
    [apply],
  );

  const research = useCallback(
    (id: string, fresh: boolean) => {
      // Show the loading state at once; the server answers with the fresh state.
      setItems((prev) =>
        prev.map((i) =>
          i.id === id
            ? {
                ...i,
                search: {
                  state: "searching",
                  startedAt: new Date().toISOString(),
                  understood: false,
                  outcome: i.search?.outcome ?? null,
                },
              }
            : i,
        ),
      );
      void send({ action: "research", id, fresh });
    },
    [send],
  );

  /** Confirm (or edit) a purchase with what the user paid; the bar updates at once. Returns the confirmation. */
  const markPurchased = useCallback(
    async (id: string, paid: number): Promise<string> => {
      const item = itemsRef.current.find((i) => i.id === id);
      if (!item) throw new Error("Item not found");
      const at = new Date().toISOString();
      const record: Purchase = {
        id,
        name: item.name,
        priceWhenSaved: item.priceWhenSaved ?? null,
        currency: item.currency ?? null,
        paid,
        at,
      };
      setItems((prev) =>
        prev.map((i) => (i.id === id ? { ...i, status: "bought", purchase: { paid, at } } : i)),
      );
      setPurchases((prev) => [...prev.filter((p) => p.id !== id), record]);
      const s = await call<State>("/api/ui/actions", { action: "purchase", id, paid });
      apply(s);
      return purchaseMessage(item.name, record.priceWhenSaved, paid, item.currency ?? "HUF");
    },
    [apply],
  );

  /** Goals and nudge state: changed here at once, then stored (server or demo). */
  const changeSavings = useCallback(
    (next: (s: SavingsState) => SavingsState, body: unknown) => {
      setSavings((s) => next(s));
      void send(body);
    },
    [send],
  );
  const saveGoal = useCallback(
    (g: Goal) =>
      changeSavings(
        (s) => ({
          ...s,
          goals: s.goals.some((x) => x.id === g.id)
            ? s.goals.map((x) => (x.id === g.id ? g : x))
            : [...s.goals, g],
        }),
        { action: "goal", goal: g },
      ),
    [changeSavings],
  );
  const removeGoal = useCallback(
    (goalId: string) =>
      changeSavings((s) => ({ ...s, goals: s.goals.filter((g) => g.id !== goalId) }), {
        action: "goal_remove",
        goalId,
      }),
    [changeSavings],
  );
  const skipGoalPrompt = useCallback(
    () => changeSavings((s) => ({ ...s, goalPromptSkipped: true }), { action: "goal_prompt_skip" }),
    [changeSavings],
  );
  const dismissNudge = useCallback(
    (id: string, kind: NudgeKind) =>
      changeSavings(
        (s) => ({
          ...s,
          dismissed: { ...s.dismissed, [id]: [...new Set([...(s.dismissed[id] ?? []), kind])] },
        }),
        { action: "nudge_dismiss", id, kind },
      ),
    [changeSavings],
  );
  const snoozeNudge = useCallback(
    (id: string, until: string, remindAt: string | null) =>
      changeSavings((s) => ({ ...s, snoozed: { ...s.snoozed, [id]: until } }), {
        action: "nudge_snooze",
        id,
        until,
        remindAt,
      }),
    [changeSavings],
  );
  const rejectLearned = useCallback(
    (statement: string) => {
      setProfile((p) =>
        p.agentProfile
          ? {
              ...p,
              agentProfile: {
                ...p.agentProfile,
                traits: p.agentProfile.traits.filter((t) => t.statement !== statement),
                upcoming: p.agentProfile.upcoming.filter((u) => u.what !== statement),
                summary: p.agentProfile.summary === statement ? "" : p.agentProfile.summary,
              },
            }
          : p,
      );
      void send({ action: "profile_reject", statement });
    },
    [send],
  );
  const refreshLearned = useCallback(() => {
    void send({ action: "profile_refresh" });
    // The agent takes a few seconds: pick up its result.
    window.setTimeout(() => void refresh(), 15_000);
    window.setTimeout(() => void refresh(), 35_000);
  }, [send, refresh]);
  const refreshPlan = useCallback(() => {
    void send({ action: "plan_refresh" });
    // The agent takes a little while: pick up its plan.
    window.setTimeout(() => void refresh(), 20_000);
    window.setTimeout(() => void refresh(), 45_000);
  }, [send, refresh]);
  const leaveDemo = useCallback(() => {
    setDemo(false);
    setDemoOn(false);
    void refresh();
  }, [refresh]);
  const restartDemo = useCallback(() => {
    reseedDemo();
    void refresh();
  }, [refresh]);

  const openAdd = useCallback(() => {
    setAddOpen(true);
  }, []);
  const closeAdd = useCallback(() => setAddOpen(false), []);

  const value = useMemo(
    () => ({
      items,
      profile,
      loaded,
      error,
      needsSignIn,
      extension,
      onAuthChange: () => void refresh(),
      refresh,
      addItem,
      updateItem,
      replaceItem,
      removeItem,
      moveItem,
      moveToSection,
      updateProfile,
      research,
      addOpen,
      openAdd,
      closeAdd,
      purchases,
      savings,
      demo,
      markPurchased,
      saveGoal,
      removeGoal,
      skipGoalPrompt,
      dismissNudge,
      snoozeNudge,
      leaveDemo,
      restartDemo,
      rejectLearned,
      refreshLearned,
      plan,
      refreshPlan,
    }),
    [
      plan,
      refreshPlan,
      rejectLearned,
      refreshLearned,
      purchases,
      savings,
      demo,
      markPurchased,
      saveGoal,
      removeGoal,
      skipGoalPrompt,
      dismissNudge,
      snoozeNudge,
      leaveDemo,
      restartDemo,
      items,
      profile,
      loaded,
      error,
      needsSignIn,
      extension,
      refresh,
      addItem,
      updateItem,
      replaceItem,
      removeItem,
      moveItem,
      moveToSection,
      updateProfile,
      research,
      addOpen,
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

/** One turn with the real agent (same rules and memory as the Telegram bot). */
export async function askAgent(message: string) {
  return call<{
    reply: string;
    showItems: string[];
    remembered: string[];
    learned: string[];
    moved: string[];
    rejected: string[];
    fallbackUsed: boolean;
  }>("/api/ui/chat", { message });
}

export interface ChatLine {
  id: string;
  role: "user" | "agent";
  text: string;
  channel: "telegram" | "web";
  createdAt: string;
}

/** The shared conversation with the agent: Telegram and this website, oldest first. */
export async function loadConversation() {
  return call<{ messages: ChatLine[] }>("/api/ui/chat");
}

/** Clear the conversation on the website and in Telegram (memory and preferences stay). */
export async function clearConversation() {
  return call<{ messages: number; telegramDeleted: number; telegramTooOld: number }>(
    "/api/ui/chat/clear",
    {},
  );
}

/** Sign in with Telegram, step 1: the bot sends a code to that Telegram account. */
export async function startSignIn(username: string) {
  return call<{ sentTo: string }>("/api/auth/start", { username });
}

/** Step 2: exchange the code for a session kept in this browser. */
export async function finishSignIn(username: string, code: string) {
  const r = await call<{ token: string; userId: string; name: string }>("/api/auth/verify", {
    username,
    code,
    client: "web",
  });
  setSignedOut(false);
  setSession(r.token);
  return r;
}

/** The extension's one-time code (handed over on this site, or a /connect link): this browser's own session. */
export async function redeemHandoff(code: string) {
  const r = await call<{ token: string; userId: string }>("/api/auth/handoff/redeem", { code });
  setSignedOut(false);
  setSession(r.token);
  return r;
}

/** "Connect Telegram": a one-time t.me link whose Start button links the chat to this account. */
export async function connectTelegram() {
  return call<{ url: string }>("/api/telegram/link", {});
}

/** The packaged extension for this site's API: the production build talks to the deployed app. */
export const EXTENSION = {
  // Built by the deploy workflow (or `bun run extension:zip` locally) for this site's API.
  file: "Lurk-Extension.zip",
  version: (import.meta.env["VITE_EXTENSION_VERSION"] as string | undefined) ?? "latest",
};

export async function signOut() {
  setSignedOut(true);
  try {
    await call("/api/auth/logout", {});
  } finally {
    setSession(null);
  }
}

/** "Open my wishlist" after signing out: sign this site in to the extension's account again. */
export function continueWithExtension() {
  setSignedOut(false);
  window.postMessage({ type: "lurk:hello" }, window.location.origin);
}
