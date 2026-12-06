import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Bell,
  RotateCw,
  CalendarDays,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Globe2,
  Heart,
  Link2,
  Plus,
  Puzzle,
  Send,
  ShoppingBag,
  Sparkles,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/lurk/AppShell";
import { GlassSheet } from "@/components/lurk/GlassSheet";
import { Button } from "@/components/ui/button";
import type { Profile } from "@/lib/demo-data";
import { API, EXTENSION, connectTelegram, signOut, useStore } from "@/lib/store";
import { Switch } from "@/components/ui/switch";
import { formatDay, upcoming } from "@/lib/wishlist";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Profile — Lurk" },
      {
        name: "description",
        content: "Your budget, shopping preferences and what Lurk remembers.",
      },
    ],
  }),
  component: ProfilePage,
});

const COUNTRIES = new Intl.DisplayNames(["en"], { type: "region" });
const LANGUAGE_OPTIONS = ["English", "Hungarian", "German", "Russian", "Kyrgyz", "Kazakh", "Ukrainian", "Polish", "Spanish", "French", "Italian", "Turkish"];
const COUNTRY_OPTIONS =
  "AL AT AU BE BG BR CA CH CN CY CZ DE DK EE ES FI FR GB GE GR HK HR HU ID IE IL IN IS IT JP KR KG KZ LT LU LV MD ME MK MT MX MY NL NO NZ PH PL PT RO RS SE SG SI SK TH TR UA US UZ VN ZA"
    .split(" ")
    .map((code) => COUNTRIES.of(code)!)
    .sort();
const CURRENCY_OPTIONS = [
  "HUF",
  "EUR",
  "USD",
  "GBP",
  "CHF",
  "CAD",
  "AUD",
  "NZD",
  "JPY",
  "CNY",
  "KRW",
  "PLN",
  "CZK",
  "RON",
  "BGN",
  "SEK",
  "NOK",
  "DKK",
  "TRY",
  "UAH",
  "KGS",
  "KZT",
  "UZS",
  "GEL",
  "INR",
  "SGD",
  "HKD",
  "BRL",
  "MXN",
  "ZAR",
];

const PREFERENCES = [
  { name: "Free returns", hint: "Room to change your mind." },
  { name: "Buy to last", hint: "Quality over quick replacements." },
  { name: "Second-hand is fine", hint: "Pre-loved finds are welcome." },
  { name: "Local shops first", hint: "Keep good finds close to home." },
  { name: "Fast delivery", hint: "Less time waiting for your order." },
];
const input =
  "h-11 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm outline-none transition focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20 disabled:opacity-60";

function Panel({
  title,
  hint,
  icon,
  children,
  className,
}: {
  title: string;
  hint: string;
  icon: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "min-w-0 rounded-3xl border border-border/60 bg-surface p-5 shadow-soft sm:p-6",
        className,
      )}
    >
      <div className="mb-5 flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand">
          {icon}
        </span>
        <div>
          <h2 className="text-lg font-bold tracking-tight">{title}</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{hint}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

export function ProfilePage() {
  const { loaded, error, refresh } = useStore();
  const [hasProfile, setHasProfile] = useState(loaded && !error);
  useEffect(() => {
    if (loaded && !error) setHasProfile(true);
  }, [loaded, error]);
  return (
    <AppShell>
      <header className="mb-8 max-w-xl">
        <p className="mb-2 text-sm font-semibold text-brand">Your shopping, your rules</p>
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Make Lurk yours.</h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">
          Set your comfort zone and the things you care about. You can change them anytime.
        </p>
      </header>
      {!loaded ? (
        <p role="status" className="rounded-3xl bg-surface p-6 text-muted-foreground">
          Loading your preferences…
        </p>
      ) : hasProfile || !error ? (
        <>
          <ProfileSettings />
          <AccountSettings />
        </>
      ) : (
        <p className="rounded-3xl bg-surface p-6 text-muted-foreground">
          Your preferences couldn’t be loaded. Reconnect to edit them.
        </p>
      )}
      {error && (
        <Button variant="secondary" className="mt-4" onClick={() => void refresh()}>
          Retry connection
        </Button>
      )}
    </AppShell>
  );
}

function ProfileSettings() {
  const { profile, updateProfile } = useStore();
  const [country, setCountry] = useState(profile.country);
  const [currency, setCurrency] = useState(profile.currency);
  const [language, setLanguage] = useState(profile.language ?? "English");
  const [budget, setBudget] = useState(String(profile.monthlyBudget ?? ""));
  const [preferences, setPreferences] = useState(profile.preferences);
  const [retailers, setRetailers] = useState(profile.retailers);
  const [retailer, setRetailer] = useState("");
  const [retailerError, setRetailerError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const amount = budget.trim() === "" ? null : Number(budget);
  const budgetInvalid = amount !== null && (!Number.isSafeInteger(amount) || amount < 0);
  const dirty =
    country !== profile.country ||
    currency !== profile.currency ||
    language !== (profile.language ?? "English") ||
    budget !== String(profile.monthlyBudget ?? "") ||
    JSON.stringify(preferences) !== JSON.stringify(profile.preferences) ||
    JSON.stringify(retailers) !== JSON.stringify(profile.retailers);

  function discard() {
    setCountry(profile.country);
    setCurrency(profile.currency);
    setLanguage(profile.language ?? "English");
    setBudget(String(profile.monthlyBudget ?? ""));
    setPreferences(profile.preferences);
    setRetailers(profile.retailers);
    setRetailer("");
    setRetailerError("");
    setSaveError("");
  }
  function addRetailer(e: FormEvent) {
    e.preventDefault();
    const name = retailer.trim().replace(/\s+/g, " ");
    if (!name) return;
    if (retailers.some((r) => r.toLowerCase() === name.toLowerCase())) {
      setRetailerError("That shop is already on your list.");
      return;
    }
    if (retailers.length >= 30) {
      setRetailerError("You can save up to 30 retailers. Remove one to add another.");
      return;
    }
    if (name.length > 60) {
      setRetailerError("Use a shop name of 60 characters or fewer.");
      return;
    }
    setRetailers([...retailers, name]);
    setRetailer("");
    setRetailerError("");
  }
  async function save() {
    if (budgetInvalid || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await updateProfile({ monthlyBudget: amount, country, currency, language, preferences, retailers });
      setBudget(String(amount ?? ""));
      toast.success("Your shopping preferences are saved.");
    } catch {
      setSaveError("Couldn't save your changes. Your edits are still here—please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <fieldset disabled={saving} className="grid min-w-0 gap-5 md:grid-cols-2">
        <Panel
          title="Monthly budget"
          hint="A guide for your shopping, never a spending target."
          icon={<Wallet className="size-5" />}
        >
          <label htmlFor="budget" className="mb-2 block text-sm font-medium">
            Monthly shopping budget
          </label>
          <div className="relative">
            <input
              id="budget"
              inputMode="numeric"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="No limit set"
              aria-invalid={budgetInvalid}
              aria-describedby="budget-hint"
              className={cn(input, "pr-16 text-lg tabular-nums")}
            />
            <span className="pointer-events-none absolute right-4 top-3 text-sm font-semibold text-muted-foreground">
              {currency}
            </span>
          </div>
          <p
            id="budget-hint"
            className={cn(
              "mt-2 text-xs leading-relaxed",
              budgetInvalid ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {budgetInvalid
              ? "Enter a whole amount of 0 or more, or leave this empty."
              : "Optional. Leave empty to shop without a monthly budget."}
          </p>
        </Panel>
        <Panel
          title="Shopping region"
          hint="Choose where you shop, your budget currency and the language Lurk replies in."
          icon={<Globe2 className="size-5" />}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label htmlFor="country" className="grid gap-2 text-sm font-medium">
              Country
              <span className="relative block min-w-0">
                <select
                  id="country"
                  className={cn(input, "appearance-none pr-10")}
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                >
                  {[...new Set([...COUNTRY_OPTIONS, profile.country])].sort().map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
              </span>
            </label>
            <label htmlFor="currency" className="grid gap-2 text-sm font-medium">
              Currency
              <span className="relative block min-w-0">
                <select
                  id="currency"
                  className={cn(input, "appearance-none pr-10")}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  {[...new Set([...CURRENCY_OPTIONS, profile.currency])].map((code) => (
                    <option key={code}>{code}</option>
                  ))}
                </select>
                <ChevronDown
                  aria-hidden="true"
                  className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                />
              </span>
            </label>
          </div>
          <label htmlFor="language" className="mt-3 grid gap-2 text-sm font-medium">
            Assistant language
            <span className="relative block min-w-0">
              <select
                id="language"
                className={cn(input, "appearance-none pr-10")}
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                {[...new Set([...LANGUAGE_OPTIONS, language])].map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
            </span>
          </label>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Lurk replies in this language in Telegram and on the Assistant page. Changing currency keeps the budget amount you entered; it does not convert it. Product
            prices stay in their original currency.
          </p>
        </Panel>
        <Panel
          title="What matters to you"
          hint="Choose the details that make a good find feel right."
          icon={<Heart className="size-5" />}
        >
          <div className="space-y-2">
            {[
              ...PREFERENCES,
              ...preferences
                .filter((p) => !PREFERENCES.some((v) => v.name === p))
                .map((name) => ({ name, hint: "Your saved preference." })),
            ].map(({ name, hint }) => {
              const selected = preferences.includes(name);
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    setPreferences(
                      selected ? preferences.filter((p) => p !== name) : [...preferences, name],
                    )
                  }
                  className={cn(
                    "flex w-full cursor-pointer items-center gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-brand",
                    selected
                      ? "border-brand/25 bg-brand-soft"
                      : "border-border/60 hover:bg-secondary/60",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-full border",
                      selected
                        ? "border-brand bg-brand text-brand-foreground"
                        : "border-muted-foreground/40",
                    )}
                  >
                    {selected && <Check className="size-3" />}
                  </span>
                  <span>
                    <span className="block text-sm font-semibold">{name}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Panel>
        <Panel
          title="Your go-to shops"
          hint="Keep your preferred retailers in one place."
          icon={<ShoppingBag className="size-5" />}
        >
          <form onSubmit={addRetailer} className="flex gap-2">
            <label htmlFor="retailer" className="sr-only">
              Retailer name
            </label>
            <input
              id="retailer"
              className={input}
              value={retailer}
              onChange={(e) => {
                setRetailer(e.target.value);
                setRetailerError("");
              }}
              placeholder="e.g. IKEA or Zalando"
              maxLength={60}
              aria-invalid={!!retailerError}
              aria-describedby={retailerError ? "retailer-error" : undefined}
            />
            <Button
              type="submit"
              size="icon"
              variant="brand"
              className="size-11 shrink-0"
              disabled={!retailer.trim()}
              aria-label="Add retailer"
            >
              <Plus />
            </Button>
          </form>
          {retailerError && (
            <p id="retailer-error" role="alert" className="mt-2 text-xs text-destructive">
              {retailerError}
            </p>
          )}
          {retailers.length ? (
            <ul className="mt-4 flex flex-wrap gap-2">
              {retailers.map((name) => (
                <li
                  key={name}
                  className="inline-flex max-w-full items-center gap-2 rounded-xl bg-secondary py-1.5 pl-3 pr-1.5 text-sm"
                >
                  <span className="min-w-0 break-words">{name}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${name}`}
                    onClick={() => setRetailers(retailers.filter((r) => r !== name))}
                    className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-surface hover:text-destructive"
                  >
                    <X className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="mt-5 rounded-2xl border border-dashed border-border p-5 text-center">
              <p className="text-sm font-medium">No favourites yet.</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Add a shop above. You can remove it anytime.
              </p>
            </div>
          )}
          <p className="mt-4 text-xs text-muted-foreground">{retailers.length} / 30 retailers</p>
        </Panel>
      </fieldset>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface p-4">
        <p role="status" className="text-sm text-muted-foreground">
          {saving
            ? "Saving your preferences…"
            : dirty
              ? "You have unsaved changes."
              : "Your preferences are up to date."}
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={discard} disabled={!dirty || saving}>
            Discard
          </Button>
          <Button
            variant="brand"
            onClick={() => void save()}
            disabled={!dirty || budgetInvalid || saving}
          >
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </div>
        {saveError && (
          <p role="alert" className="w-full text-sm text-destructive">
            {saveError}
          </p>
        )}
      </div>
      <LearnedPanel />
    </div>
  );
}

/** What the agent has worked out about the user from what they do, with "Not true" on every point. */
function LearnedPanel() {
  const { profile, rejectLearned, refreshLearned } = useStore();
  const [refreshing, setRefreshing] = useState(false);
  const ap = profile.agentProfile;
  const facts = [
    ...(ap?.traits ?? []).map((t) => ({
      text: t.statement,
      note: t.confidence === "high" ? "" : `${t.confidence} confidence`,
    })),
    ...(ap?.upcoming ?? []).map((u) => ({
      text: u.what,
      note: u.date
        ? `Coming up · ${new Date(u.date).toLocaleDateString("en-GB", { day: "numeric", month: "long" })}`
        : "Coming up",
    })),
  ];
  const brands = [
    ...(ap?.brandsLiked ?? []).map((b) => ({ b, like: true })),
    ...(ap?.brandsAvoided ?? []).map((b) => ({ b, like: false })),
  ];
  const told = profile.memory ?? [];

  return (
    <Panel
      title="What Lurk has learned about you"
      hint="Worked out from what you save, buy, drop and say. Anything wrong? Tell it."
      icon={<Sparkles className="size-5" />}
      className="mt-5"
    >
      {ap && (ap.summary || facts.length) ? (
        <>
          {ap.summary ? <p className="text-[15px] leading-relaxed">{ap.summary}</p> : null}
          {facts.length ? (
            <ul className="mt-3 divide-y divide-border/60">
              {facts.map((f) => (
                <li key={f.text} className="flex items-start gap-3 py-2.5 text-sm leading-relaxed">
                  <div className="min-w-0 flex-1">
                    <p>{f.text}</p>
                    {f.note ? <p className="text-xs text-muted-foreground">{f.note}</p> : null}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      rejectLearned(f.text);
                      toast("Got it. Lurk won't assume that again.");
                    }}
                    className="shrink-0 rounded-full px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
                    aria-label={`Not true: ${f.text}`}
                  >
                    Not true
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          {brands.length ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {brands.map(({ b, like }) => (
                <button
                  key={`${like}-${b}`}
                  type="button"
                  onClick={() => {
                    rejectLearned(`${like ? "likes" : "avoids"} ${b}`);
                    toast("Got it. Lurk won't assume that again.");
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium hover:bg-secondary/70"
                  aria-label={`Not true: you ${like ? "like" : "avoid"} ${b}`}
                  title="Not true? Click to remove"
                >
                  {like ? "Likes" : "Avoids"} {b}
                  <X className="size-3 text-muted-foreground" aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : null}
          {ap.openQuestion ? (
            <p className="mt-4 rounded-2xl bg-brand-soft px-3.5 py-2.5 text-sm">
              <span className="font-semibold text-brand">Lurk would like to know: </span>
              {ap.openQuestion}{" "}
              <Link
                to="/assistant"
                className="font-medium text-brand underline-offset-2 hover:underline"
              >
                Answer
              </Link>
            </p>
          ) : null}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Lurk is getting to know you. Save a few things with a note about why you want them: it
          learns from what you do, no forms.
        </p>
      )}
      {told.length ? (
        <>
          <p className="mt-5 text-xs font-semibold text-muted-foreground">You told Lurk</p>
          <ul className="mt-1 divide-y divide-border/60">
            {told.map((m, i) => (
              <li key={`memory-${i}`} className="py-2.5 text-sm leading-relaxed">
                <p>{m.content}</p>
                {m.remindAt && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Reminder · {new Date(m.remindAt).toLocaleString("en-GB")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={refreshing}
          onClick={() => {
            setRefreshing(true);
            refreshLearned();
            toast("Lurk is taking another look. This takes a few seconds.");
            window.setTimeout(() => setRefreshing(false), 30_000);
          }}
        >
          <RotateCw />
          {refreshing ? "Looking…" : "Update now"}
        </Button>
        <Button asChild variant="ghost" size="sm">
          <Link to="/assistant">Talk to Lurk</Link>
        </Button>
        {ap?.builtAt ? (
          <span className="text-xs text-muted-foreground">
            Last looked{" "}
            {new Date(ap.builtAt).toLocaleString("en-GB", {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        ) : null}
      </div>
    </Panel>
  );
}

function Row({
  label,
  htmlFor,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 py-2">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-sm font-medium">
          {label}
        </label>
      ) : (
        <span className="min-w-0 text-sm font-medium">{label}</span>
      )}
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/**
 * Connections, notifications, occasions and the account: these save right away (no Save button), as before
 * the profile rework.
 */
function AccountSettings() {
  const { profile, updateProfile, items, onAuthChange } = useStore();
  const [extOpen, setExtOpen] = useState(false);
  const [tgOpen, setTgOpen] = useState(false);
  const [checkingServer, setCheckingServer] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email);
  useEffect(() => setName(profile.name), [profile.name]);
  useEffect(() => setEmail(profile.email), [profile.email]);
  const occasions = upcoming(items).filter((i) => i.occasion);
  const botUsername = (profile.telegramBotUsername || "lurkagentbot").replace(/^@/, "");

  const saveField = (patch: Partial<Profile>) =>
    void updateProfile(patch).catch(() => toast.error("Couldn't save that. Try again."));

  async function copyText(key: string, text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast(`Copied ${label}`);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      toast(text);
    }
  }

  async function checkLocalApi() {
    setCheckingServer(true);
    try {
      const res = await fetch(`${API}/api/ui/state`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      toast.success(`Connected to ${API}`, {
        description: "The extension can save pages straight to your wishlist.",
      });
    } catch (e) {
      toast.error(`Cannot reach ${API}`, { description: (e as Error).message });
    } finally {
      setCheckingServer(false);
    }
  }

  return (
    <div className="mt-5 grid min-w-0 gap-5 md:grid-cols-2">
      <Panel
        title="Connections"
        hint="Save from any shop, and chat with your agent."
        icon={<Link2 className="size-5" />}
      >
        <div className="divide-y divide-border/60">
          <Row
            label={
              <span className="flex items-center gap-3">
                <Puzzle
                  className="size-5 shrink-0 text-muted-foreground"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  Browser extension
                  <span className="block text-xs font-normal text-muted-foreground">
                    Saves straight to this wishlist
                  </span>
                </span>
              </span>
            }
          >
            <Button variant="secondary" size="sm" onClick={() => setExtOpen(true)}>
              Connect
            </Button>
          </Row>
          <Row
            label={
              <span className="flex items-center gap-3">
                <Send
                  className="size-5 shrink-0 text-muted-foreground"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  Telegram
                  <span className="block text-xs font-normal text-muted-foreground">
                    {profile.telegramConnected
                      ? `Connected${profile.telegramUsername ? ` as ${profile.telegramUsername}` : ""}`
                      : "Not connected: alerts, chat, and your wishlist on any device"}
                  </span>
                </span>
              </span>
            }
          >
            <Button
              variant={profile.telegramConnected ? "soft" : "secondary"}
              size="sm"
              onClick={() => setTgOpen(true)}
            >
              {profile.telegramConnected ? "Account" : "Open"}
            </Button>
          </Row>
        </div>
      </Panel>

      <Panel
        title="Notifications"
        hint="What Lurk may message you about."
        icon={<Bell className="size-5" />}
      >
        <div className="divide-y divide-border/60">
          <Row label="Better deals" htmlFor="n-deals">
            <Switch
              id="n-deals"
              className="data-[state=checked]:bg-brand"
              checked={profile.notifications.deals}
              onCheckedChange={(deals) =>
                saveField({ notifications: { ...profile.notifications, deals } })
              }
            />
          </Row>
          <Row label="Deadlines and occasions" htmlFor="n-deadlines">
            <Switch
              id="n-deadlines"
              className="data-[state=checked]:bg-brand"
              checked={profile.notifications.deadlines}
              onCheckedChange={(deadlines) =>
                saveField({ notifications: { ...profile.notifications, deadlines } })
              }
            />
          </Row>
          <Row label="Weekly summary" htmlFor="n-weekly">
            <Switch
              id="n-weekly"
              className="data-[state=checked]:bg-brand"
              checked={profile.notifications.weekly}
              onCheckedChange={(weekly) =>
                saveField({ notifications: { ...profile.notifications, weekly } })
              }
            />
          </Row>
        </div>
      </Panel>

      <Panel
        title="Upcoming occasions"
        hint="Occasions come from the dates you add to saved items."
        icon={<CalendarDays className="size-5" />}
      >
        {occasions.length > 0 ? (
          <div className="divide-y divide-border/60">
            {occasions.map((item) => (
              <Row key={item.id} label={item.occasion}>
                <span className="text-sm text-muted-foreground">
                  {item.deadline ? formatDay(item.deadline) : ""}
                </span>
              </Row>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No occasions yet.</p>
        )}
      </Panel>

      <Panel
        title="Account"
        hint="No registration: this wishlist belongs to your Lurk extension. Connect Telegram to keep it on any device."
        icon={<UserRound className="size-5" />}
      >
        <div className="divide-y divide-border/60">
          <Row label="Name" htmlFor="name">
            <input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name !== profile.name && saveField({ name })}
              className={cn(input, "w-44")}
            />
          </Row>
          <Row label="Email" htmlFor="email">
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onBlur={() => email !== profile.email && saveField({ email })}
              className={cn(input, "w-52")}
            />
          </Row>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-3 text-destructive hover:text-destructive"
          onClick={() => void signOut().then(onAuthChange)}
        >
          Sign out of this browser
        </Button>
      </Panel>

      <GlassSheet
        open={extOpen}
        onOpenChange={setExtOpen}
        title="Install Lurk Chrome Extension"
        description="Download the packaged extension, load it in Chrome, and save any product page in one click."
      >
        <div className="space-y-4">
          <Button asChild size="lg" variant="brand" className="w-full">
            <a href={`/${EXTENSION.file}`} download={EXTENSION.file}>
              <Download className="size-4" aria-hidden="true" />
              Download Lurk Extension v{EXTENSION.version} (.zip)
            </a>
          </Button>
          <ol className="space-y-2.5 rounded-2xl bg-secondary/60 p-4 text-sm text-foreground/90">
            <li>
              <span className="font-semibold">1.</span> Unzip{" "}
              <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs">
                {EXTENSION.file}
              </code>{" "}
              to a folder.
            </li>
            <li className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="font-semibold">2.</span> Open{" "}
                <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-xs">
                  chrome://extensions
                </code>{" "}
                and turn on <strong>Developer mode</strong>.
              </span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  void copyText("chrome", "chrome://extensions", "chrome://extensions")
                }
              >
                {copiedKey === "chrome" ? (
                  <Check className="size-3.5" />
                ) : (
                  <Copy className="size-3.5" />
                )}
                Copy URL
              </Button>
            </li>
            <li>
              <span className="font-semibold">3.</span> Click <strong>Load unpacked</strong> and
              pick the unzipped folder.
            </li>
          </ol>
          <Button
            type="button"
            variant="secondary"
            size="lg"
            className="w-full"
            disabled={checkingServer}
            onClick={() => void checkLocalApi()}
          >
            {checkingServer ? "Checking server…" : "Check local server"}
          </Button>
        </div>
      </GlassSheet>

      <GlassSheet
        open={tgOpen}
        onOpenChange={setTgOpen}
        title="Connect Telegram"
        description={`Link your Lurk wishlist to @${botUsername} for price alerts and chat.`}
      >
        <div className="space-y-4">
          {profile.telegramConnected ? (
            <>
              <p className="rounded-2xl bg-secondary/60 p-4 text-sm">
                Connected
                {profile.telegramUsername ? (
                  <>
                    {" "}
                    as <b>{profile.telegramUsername}</b>
                  </>
                ) : null}
                . Price alerts and reminders arrive in Telegram, and you can sign in to this
                wishlist on any device with your Telegram username.
              </p>
              <Button asChild size="lg" variant="secondary" className="w-full">
                <a href={`https://t.me/${botUsername}`} target="_blank" rel="noopener noreferrer">
                  Open @{botUsername} in Telegram
                  <ExternalLink className="size-4" aria-hidden="true" />
                </a>
              </Button>
            </>
          ) : (
            <>
              <ul className="space-y-1.5 rounded-2xl bg-secondary/60 p-4 text-sm">
                <li>🔔 Price drops and reminders as Telegram messages.</li>
                <li>💬 Chat with your shopping agent, save links by sending them.</li>
                <li>🔒 Keep your wishlist if you reinstall or switch computers.</li>
              </ul>
              <Button
                type="button"
                size="lg"
                variant="brand"
                className="w-full"
                disabled={connecting}
                onClick={async () => {
                  setConnecting(true);
                  try {
                    const { url } = await connectTelegram();
                    window.open(url, "_blank", "noopener,noreferrer");
                    toast("Press Start in Telegram to finish connecting.");
                  } catch (e) {
                    toast.error((e as Error).message);
                  } finally {
                    setConnecting(false);
                  }
                }}
              >
                <Send className="size-4" aria-hidden="true" />
                {connecting ? "Opening Telegram…" : "Connect Telegram"}
              </Button>
            </>
          )}
        </div>
      </GlassSheet>
    </div>
  );
}
