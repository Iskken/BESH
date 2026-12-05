import { createFileRoute } from "@tanstack/react-router";
import { Plus, Puzzle, Send, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/lurk/AppShell";
import { eyebrow } from "@/components/lurk/ui";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useStore } from "@/lib/store";
import { formatDay, upcoming } from "@/lib/wishlist";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Profile — Lurk" },
      { name: "description", content: "Your budget, preferences, occasions and connections." },
      { property: "og:title", content: "Profile — Lurk" },
      {
        property: "og:description",
        content: "Your budget, preferences, occasions and connections.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProfilePage,
});

const COUNTRIES = ["Hungary"];
const CURRENCIES = ["HUF"];
const PREFERENCES = [
  "Free returns",
  "Buy to last",
  "Second-hand is fine",
  "Local shops first",
  "Fast delivery",
];

const inline =
  "h-10 rounded-xl bg-secondary/70 px-3 text-right text-[15px] text-foreground placeholder:text-muted-foreground";

function Group({ id, title, hint, children }: { id?: string; title: string; hint?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28">
      <h2 className={cn(eyebrow, "px-4")}>{title}</h2>
      <div className="mt-2 overflow-hidden rounded-[1.5rem] bg-surface shadow-soft [&>*]:border-b [&>*:last-child]:border-b-0">
        {children}
      </div>
      {hint ? <p className="mt-2 px-4 text-[13px] text-muted-foreground">{hint}</p> : null}
    </section>
  );
}

function Row({ label, htmlFor, children }: { label: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-14 items-center justify-between gap-4 px-4 py-2">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-[15px]">
          {label}
        </label>
      ) : (
        <span className="min-w-0 text-[15px]">{label}</span>
      )}
      <div className="shrink-0">{children}</div>
    </div>
  );
}

function ProfilePage() {
  const { profile, updateProfile, items } = useStore();
  const [retailer, setRetailer] = useState("");
  const occasions = upcoming(items).filter((i) => i.occasion);

  const notConnected = (what: string) =>
    toast(`${what} isn't available to connect yet.`, {
      description: "This preview isn't linked to it.",
    });

  function addRetailer(e: FormEvent) {
    e.preventDefault();
    const name = retailer.trim().slice(0, 40);
    if (!name) return;
    if (!profile.retailers.some((r) => r.toLowerCase() === name.toLowerCase())) {
      updateProfile({ retailers: [...profile.retailers, name] });
    }
    setRetailer("");
  }

  const togglePreference = (pref: string) =>
    updateProfile({
      preferences: profile.preferences.includes(pref)
        ? profile.preferences.filter((p) => p !== pref)
        : [...profile.preferences, pref],
    });

  return (
    <AppShell width="narrow">
      <h1 className="text-4xl font-extrabold tracking-[-0.035em] sm:text-6xl">Profile.</h1>
      <p className="mt-3 text-lg text-muted-foreground">Everything here is optional.</p>

      <div className="mt-10 space-y-8">
        <Group title="Budget" hint="Leave it empty if you'd rather not set one.">
          <Row label="Monthly shopping budget" htmlFor="budget">
            <span className="flex items-center gap-1 text-muted-foreground">
              Ft
              <input
                id="budget"
                inputMode="decimal"
                placeholder="Optional"
                value={profile.monthlyBudget ?? ""}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (e.target.value.trim() === "") updateProfile({ monthlyBudget: null });
                  else if (Number.isFinite(n) && n >= 0) updateProfile({ monthlyBudget: n });
                }}
                className={cn(inline, "w-28 tabular-nums")}
              />
            </span>
          </Row>
        </Group>

        <Group title="Region">
          <Row label="Country" htmlFor="country">
            <select
              id="country"
              value={profile.country}
              onChange={(e) => updateProfile({ country: e.target.value })}
              className={cn(inline, "cursor-pointer")}
            >
              {COUNTRIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Row>
          <Row label="Currency" htmlFor="currency">
            <select
              id="currency"
              value={profile.currency}
              onChange={(e) => updateProfile({ currency: e.target.value })}
              className={cn(inline, "cursor-pointer")}
            >
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Row>
        </Group>

        <Group title="Shopping preferences">
          <div className="flex flex-wrap gap-2 p-4">
            {PREFERENCES.map((pref) => {
              const on = profile.preferences.includes(pref);
              return (
                <button
                  key={pref}
                  type="button"
                  aria-pressed={on}
                  onClick={() => togglePreference(pref)}
                  className={cn(
                    "cursor-pointer rounded-full px-4 py-2 text-sm font-medium transition-colors duration-200",
                    on ? "bg-brand-soft text-brand" : "bg-secondary text-muted-foreground hover:text-foreground",
                  )}
                >
                  {pref}
                </button>
              );
            })}
          </div>
        </Group>

        <Group title="Preferred retailers">
          <div className="p-4">
            {profile.retailers.length > 0 ? (
              <ul className="mb-3 flex flex-wrap gap-2">
                {profile.retailers.map((name) => (
                  <li
                    key={name}
                    className="inline-flex items-center gap-1 rounded-full bg-secondary py-1 pl-4 pr-1 text-sm font-medium"
                  >
                    {name}
                    <button
                      type="button"
                      aria-label={`Remove ${name}`}
                      onClick={() =>
                        updateProfile({ retailers: profile.retailers.filter((r) => r !== name) })
                      }
                      className="flex size-7 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground"
                    >
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            <form onSubmit={addRetailer} className="flex gap-2">
              <label htmlFor="retailer" className="sr-only">
                Add a retailer
              </label>
              <input
                id="retailer"
                value={retailer}
                onChange={(e) => setRetailer(e.target.value)}
                placeholder="Add a shop you like"
                className="h-10 min-w-0 flex-1 rounded-full bg-secondary/70 px-4 text-[15px] placeholder:text-muted-foreground"
              />
              <Button type="submit" variant="secondary" size="icon" aria-label="Add retailer">
                <Plus />
              </Button>
            </form>
          </div>
        </Group>

        <Group
          title="Upcoming occasions"
          hint="Occasions come from the dates you add to saved items."
        >
          {occasions.length > 0 ? (
            occasions.map((item) => (
              <Row key={item.id} label={item.occasion}>
                <span className="text-[15px] text-muted-foreground">
                  {item.deadline ? formatDay(item.deadline) : ""}
                </span>
              </Row>
            ))
          ) : (
            <p className="p-4 text-[15px] text-muted-foreground">No occasions yet.</p>
          )}
        </Group>

        <Group title="What Lurk has learned" hint="From your Telegram chats and the offers you pick. The agent updates this; you can ask it to forget things.">
          {(profile.learned ?? []).length > 0 || (profile.memory ?? []).length > 0 ? (
            <>
              {(profile.learned ?? []).map((l) => (
                <Row key={l.text} label={l.text}>
                  <span className="text-[13px] tabular-nums text-muted-foreground">{Math.round(l.strength * 100)}%</span>
                </Row>
              ))}
              {(profile.memory ?? []).map((m) => (
                <Row key={m.content} label={m.content}>
                  <span className="text-[13px] text-muted-foreground">
                    {m.kind}
                    {m.remindAt ? ` · ${new Date(m.remindAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}
                  </span>
                </Row>
              ))}
            </>
          ) : (
            <p className="p-4 text-[15px] text-muted-foreground">Nothing yet. Chat with Lurk on Telegram or in Assistant.</p>
          )}
        </Group>

        <Group title="Notifications">
          <Row label="Better deals" htmlFor="n-deals">
            <Switch
              id="n-deals"
              className="data-[state=checked]:bg-brand"
              checked={profile.notifications.deals}
              onCheckedChange={(deals) =>
                updateProfile({ notifications: { ...profile.notifications, deals } })
              }
            />
          </Row>
          <Row label="Deadlines and occasions" htmlFor="n-deadlines">
            <Switch
              id="n-deadlines"
              className="data-[state=checked]:bg-brand"
              checked={profile.notifications.deadlines}
              onCheckedChange={(deadlines) =>
                updateProfile({ notifications: { ...profile.notifications, deadlines } })
              }
            />
          </Row>
          <Row label="Weekly summary" htmlFor="n-weekly">
            <Switch
              id="n-weekly"
              className="data-[state=checked]:bg-brand"
              checked={profile.notifications.weekly}
              onCheckedChange={(weekly) =>
                updateProfile({ notifications: { ...profile.notifications, weekly } })
              }
            />
          </Row>
        </Group>

        <Group id="extension" title="Connections">
          <Row
            label={
              <span className="flex items-center gap-3">
                <Puzzle className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  Browser extension
                  <span className="block text-[13px] text-muted-foreground">Saves straight to this wishlist</span>
                </span>
              </span>
            }
          >
            <Button variant="secondary" size="sm" onClick={() => notConnected("The browser extension")}>
              Connect
            </Button>
          </Row>
          <Row
            label={
              <span className="flex items-center gap-3">
                <Send className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
                <span>
                  Telegram
                  <span className="block text-[13px] text-muted-foreground">Chat with @lurkagentbot</span>
                </span>
              </span>
            }
          >
            <Button variant="secondary" size="sm" onClick={() => notConnected("Telegram")}>
              Connect
            </Button>
          </Row>
        </Group>

        <Group title="Account" hint="Your name is saved to Lurk. Sign-in isn't part of this version.">
          <Row label="Name" htmlFor="name">
            <input
              id="name"
              value={profile.name}
              onChange={(e) => updateProfile({ name: e.target.value })}
              className={cn(inline, "w-44")}
            />
          </Row>
          <Row label="Email" htmlFor="email">
            <input
              id="email"
              type="email"
              value={profile.email}
              onChange={(e) => updateProfile({ email: e.target.value })}
              className={cn(inline, "w-52")}
            />
          </Row>
        </Group>
      </div>
    </AppShell>
  );
}
