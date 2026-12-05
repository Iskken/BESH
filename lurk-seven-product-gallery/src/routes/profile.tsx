import { createFileRoute, Link } from "@tanstack/react-router";
import { Check, ChevronDown, Globe2, Heart, Plus, ShoppingBag, Sparkles, Wallet, X } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/lurk/AppShell";
import { Button } from "@/components/ui/button";
import type { Profile } from "@/lib/demo-data";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/profile")({
  head: () => ({ meta: [
    { title: "Profile — Lurk" },
    { name: "description", content: "Your budget, shopping preferences and what Lurk remembers." },
  ] }),
  component: ProfilePage,
});

const COUNTRIES = new Intl.DisplayNames(["en"], { type: "region" });
const COUNTRY_OPTIONS = "AL AT AU BE BG BR CA CH CN CY CZ DE DK EE ES FI FR GB GE GR HK HR HU ID IE IL IN IS IT JP KR KG KZ LT LU LV MD ME MK MT MX MY NL NO NZ PH PL PT RO RS SE SG SI SK TH TR UA US UZ VN ZA".split(" ").map((code) => COUNTRIES.of(code)!).sort();
const CURRENCY_OPTIONS = ["HUF", "EUR", "USD", "GBP", "CHF", "CAD", "AUD", "NZD", "JPY", "CNY", "KRW", "PLN", "CZK", "RON", "BGN", "SEK", "NOK", "DKK", "TRY", "UAH", "KGS", "KZT", "UZS", "GEL", "INR", "SGD", "HKD", "BRL", "MXN", "ZAR"];

const PREFERENCES = [
  { name: "Free returns", hint: "Room to change your mind." },
  { name: "Buy to last", hint: "Quality over quick replacements." },
  { name: "Second-hand is fine", hint: "Pre-loved finds are welcome." },
  { name: "Local shops first", hint: "Keep good finds close to home." },
  { name: "Fast delivery", hint: "Less time waiting for your order." },
];
const input = "h-11 w-full min-w-0 rounded-xl border border-border bg-background px-3 text-sm outline-none transition focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20 disabled:opacity-60";

function Panel({ title, hint, icon, children, className }: { title: string; hint: string; icon: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("min-w-0 rounded-3xl border border-border/60 bg-surface p-5 shadow-soft sm:p-6", className)}>
      <div className="mb-5 flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand">{icon}</span>
        <div><h2 className="text-lg font-bold tracking-tight">{title}</h2><p className="mt-1 text-sm leading-relaxed text-muted-foreground">{hint}</p></div>
      </div>
      {children}
    </section>
  );
}

export function ProfilePage() {
  const { loaded, error, refresh } = useStore();
  const [hasProfile, setHasProfile] = useState(loaded && !error);
  useEffect(() => { if (loaded && !error) setHasProfile(true); }, [loaded, error]);
  return (
    <AppShell>
      <header className="mb-8 max-w-xl">
        <p className="mb-2 text-sm font-semibold text-brand">Your shopping, your rules</p>
        <h1 className="text-4xl font-extrabold tracking-tight sm:text-5xl">Make Lurk yours.</h1>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">Set your comfort zone and the things you care about. You can change them anytime.</p>
      </header>
      {!loaded ? <p role="status" className="rounded-3xl bg-surface p-6 text-muted-foreground">Loading your preferences…</p> : hasProfile || !error ? <ProfileSettings /> : <p className="rounded-3xl bg-surface p-6 text-muted-foreground">Your preferences couldn’t be loaded. Reconnect to edit them.</p>}
      {error && <Button variant="secondary" className="mt-4" onClick={() => void refresh()}>Retry connection</Button>}
    </AppShell>
  );
}

function ProfileSettings() {
  const { profile, updateProfile } = useStore();
  const [country, setCountry] = useState(profile.country);
  const [currency, setCurrency] = useState(profile.currency);
  const [budget, setBudget] = useState(String(profile.monthlyBudget ?? ""));
  const [preferences, setPreferences] = useState(profile.preferences);
  const [retailers, setRetailers] = useState(profile.retailers);
  const [retailer, setRetailer] = useState("");
  const [retailerError, setRetailerError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [saving, setSaving] = useState(false);
  const amount = budget.trim() === "" ? null : Number(budget);
  const budgetInvalid = amount !== null && (!Number.isSafeInteger(amount) || amount < 0);
  const dirty = country !== profile.country || currency !== profile.currency || budget !== String(profile.monthlyBudget ?? "") || JSON.stringify(preferences) !== JSON.stringify(profile.preferences) || JSON.stringify(retailers) !== JSON.stringify(profile.retailers);

  function discard() {
    setCountry(profile.country);
    setCurrency(profile.currency);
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
    if (retailers.some((r) => r.toLowerCase() === name.toLowerCase())) { setRetailerError("That shop is already on your list."); return; }
    if (retailers.length >= 30) { setRetailerError("You can save up to 30 retailers. Remove one to add another."); return; }
    if (name.length > 60) { setRetailerError("Use a shop name of 60 characters or fewer."); return; }
    setRetailers([...retailers, name]);
    setRetailer("");
    setRetailerError("");
  }
  async function save() {
    if (budgetInvalid || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      await updateProfile({ monthlyBudget: amount, country, currency, preferences, retailers });
      setBudget(String(amount ?? ""));
      toast.success("Your shopping preferences are saved.");
    } catch { setSaveError("Couldn't save your changes. Your edits are still here—please try again."); }
    finally { setSaving(false); }
  }

  return (
    <div>
      <fieldset disabled={saving} className="grid min-w-0 gap-5 md:grid-cols-2">
        <Panel title="Monthly budget" hint="A guide for your shopping, never a spending target." icon={<Wallet className="size-5" />}>
          <label htmlFor="budget" className="mb-2 block text-sm font-medium">Monthly shopping budget</label>
          <div className="relative">
            <input id="budget" inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="No limit set" aria-invalid={budgetInvalid} aria-describedby="budget-hint" className={cn(input, "pr-16 text-lg tabular-nums")} />
            <span className="pointer-events-none absolute right-4 top-3 text-sm font-semibold text-muted-foreground">{currency}</span>
          </div>
          <p id="budget-hint" className={cn("mt-2 text-xs leading-relaxed", budgetInvalid ? "text-destructive" : "text-muted-foreground")}>{budgetInvalid ? "Enter a whole amount of 0 or more, or leave this empty." : "Optional. Leave empty to shop without a monthly budget."}</p>
        </Panel>
        <Panel title="Shopping region" hint="Choose where you shop and the currency for your monthly budget." icon={<Globe2 className="size-5" />}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label htmlFor="country" className="grid gap-2 text-sm font-medium">Country
              <span className="relative block min-w-0">
              <select id="country" className={cn(input, "appearance-none pr-10")} value={country} onChange={(e) => setCountry(e.target.value)}>
                {[...new Set([...COUNTRY_OPTIONS, profile.country])].sort().map((name) => <option key={name}>{name}</option>)}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              </span>
            </label>
            <label htmlFor="currency" className="grid gap-2 text-sm font-medium">Currency
              <span className="relative block min-w-0">
              <select id="currency" className={cn(input, "appearance-none pr-10")} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {[...new Set([...CURRENCY_OPTIONS, profile.currency])].map((code) => <option key={code}>{code}</option>)}
              </select>
              <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              </span>
            </label>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">Changing currency keeps the budget amount you entered; it does not convert it. Product prices stay in their original currency.</p>
        </Panel>
        <Panel title="What matters to you" hint="Choose the details that make a good find feel right." icon={<Heart className="size-5" />}>
          <div className="space-y-2">
            {[...PREFERENCES, ...preferences.filter((p) => !PREFERENCES.some((v) => v.name === p)).map((name) => ({ name, hint: "Your saved preference." }))].map(({ name, hint }) => {
              const selected = preferences.includes(name);
              return <button key={name} type="button" aria-pressed={selected} onClick={() => setPreferences(selected ? preferences.filter((p) => p !== name) : [...preferences, name])} className={cn("flex w-full cursor-pointer items-center gap-3 rounded-2xl border p-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-brand", selected ? "border-brand/25 bg-brand-soft" : "border-border/60 hover:bg-secondary/60")}>
                <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-full border", selected ? "border-brand bg-brand text-brand-foreground" : "border-muted-foreground/40")}>{selected && <Check className="size-3" />}</span>
                <span><span className="block text-sm font-semibold">{name}</span><span className="mt-0.5 block text-xs text-muted-foreground">{hint}</span></span>
              </button>;
            })}
          </div>
        </Panel>
        <Panel title="Your go-to shops" hint="Keep your preferred retailers in one place." icon={<ShoppingBag className="size-5" />}>
          <form onSubmit={addRetailer} className="flex gap-2">
            <label htmlFor="retailer" className="sr-only">Retailer name</label>
            <input id="retailer" className={input} value={retailer} onChange={(e) => { setRetailer(e.target.value); setRetailerError(""); }} placeholder="e.g. IKEA or Zalando" maxLength={60} aria-invalid={!!retailerError} aria-describedby={retailerError ? "retailer-error" : undefined} />
            <Button type="submit" size="icon" variant="brand" className="size-11 shrink-0" disabled={!retailer.trim()} aria-label="Add retailer"><Plus /></Button>
          </form>
          {retailerError && <p id="retailer-error" role="alert" className="mt-2 text-xs text-destructive">{retailerError}</p>}
          {retailers.length ? <ul className="mt-4 flex flex-wrap gap-2">{retailers.map((name) => <li key={name} className="inline-flex max-w-full items-center gap-2 rounded-xl bg-secondary py-1.5 pl-3 pr-1.5 text-sm"><span className="min-w-0 break-words">{name}</span><button type="button" aria-label={`Remove ${name}`} onClick={() => setRetailers(retailers.filter((r) => r !== name))} className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-surface hover:text-destructive"><X className="size-4" /></button></li>)}</ul> : <div className="mt-5 rounded-2xl border border-dashed border-border p-5 text-center"><p className="text-sm font-medium">No favourites yet.</p><p className="mt-1 text-xs text-muted-foreground">Add a shop above. You can remove it anytime.</p></div>}
          <p className="mt-4 text-xs text-muted-foreground">{retailers.length} / 30 retailers</p>
        </Panel>
      </fieldset>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-surface p-4">
        <p role="status" className="text-sm text-muted-foreground">{saving ? "Saving your preferences…" : dirty ? "You have unsaved changes." : "Your preferences are up to date."}</p>
        <div className="flex gap-2"><Button variant="ghost" onClick={discard} disabled={!dirty || saving}>Discard</Button><Button variant="brand" onClick={() => void save()} disabled={!dirty || budgetInvalid || saving}>{saving ? "Saving…" : "Save changes"}</Button></div>
        {saveError && <p role="alert" className="w-full text-sm text-destructive">{saveError}</p>}
      </div>
      <Panel title="What Lurk remembers" hint="Learned from your conversations and the offers you choose." icon={<Sparkles className="size-5" />} className="mt-5">
        {(profile.learned?.length || profile.memory?.length) ? <ul className="divide-y divide-border/60">
          {profile.learned?.map((l, i) => <li key={`learned-${i}`} className="py-3 text-sm leading-relaxed first:pt-0">{l.text}</li>)}
          {profile.memory?.map((m, i) => <li key={`memory-${i}`} className="py-3 text-sm leading-relaxed"><p>{m.content}</p>{m.remindAt && <p className="mt-1 text-xs text-muted-foreground">Reminder · {new Date(m.remindAt).toLocaleString("en-GB")}</p>}</li>)}
        </ul> : <p className="text-sm text-muted-foreground">A little conversation goes a long way. Tell Lurk what you like and it will start learning.</p>}
        <Button asChild variant="secondary" size="sm" className="mt-4"><Link to="/assistant">{profile.learned?.length || profile.memory?.length ? "Manage memories in Assistant" : "Start a conversation"}</Link></Button>
      </Panel>
    </div>
  );
}
