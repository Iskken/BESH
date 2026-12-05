import { createFileRoute } from "@tanstack/react-router";
import { Check, Copy, Download, ExternalLink, Plus, Puzzle, Send, X } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/lurk/AppShell";
import { GlassSheet } from "@/components/lurk/GlassSheet";
import { eyebrow, field } from "@/components/lurk/ui";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { API, EXTENSION, connectTelegram, signOut, useStore } from "@/lib/store";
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

function Group({
  id,
  title,
  hint,
  children,
}: {
  id?: string;
  title: string;
  hint?: string;
  children: ReactNode;
}) {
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
  const { profile, updateProfile, items, refresh, onAuthChange } = useStore();
  const [retailer, setRetailer] = useState("");
  const [extOpen, setExtOpen] = useState(false);
  const [tgOpen, setTgOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [checkingServer, setCheckingServer] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const occasions = upcoming(items).filter((i) => i.occasion);

  const botUsername = (profile.telegramBotUsername || "lurkagentbot").replace(/^@/, "");
  const iamCommand = `/iam ${profile.name.trim() || "You"}`;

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
      toast.error(`Cannot reach ${API}`, {
        description: (e as Error).message,
      });
    } finally {
      setCheckingServer(false);
    }
  }

  function openTelegramSheet() {
    setTgOpen(true);
  }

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
                    on
                      ? "bg-brand-soft text-brand"
                      : "bg-secondary text-muted-foreground hover:text-foreground",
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

        <Group
          title="What Lurk has learned"
          hint="From your Telegram chats and the offers you pick. The agent updates this; you can ask it to forget things."
        >
          {(profile.learned ?? []).length > 0 || (profile.memory ?? []).length > 0 ? (
            <>
              {(profile.learned ?? []).map((l) => (
                <Row key={l.text} label={l.text}>
                  <span className="text-[13px] tabular-nums text-muted-foreground">
                    {Math.round(l.strength * 100)}%
                  </span>
                </Row>
              ))}
              {(profile.memory ?? []).map((m) => (
                <Row key={m.content} label={m.content}>
                  <span className="text-[13px] text-muted-foreground">
                    {m.kind}
                    {m.remindAt
                      ? ` · ${new Date(m.remindAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
                      : ""}
                  </span>
                </Row>
              ))}
            </>
          ) : (
            <p className="p-4 text-[15px] text-muted-foreground">
              Nothing yet. Chat with Lurk on Telegram or in Assistant.
            </p>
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
                <Puzzle
                  className="size-5 shrink-0 text-muted-foreground"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <span>
                  Browser extension
                  <span className="block text-[13px] text-muted-foreground">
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
                  <span className="block text-[13px] text-muted-foreground">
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
              onClick={openTelegramSheet}
            >
              {profile.telegramConnected ? "Account" : "Open"}
            </Button>
          </Row>
        </Group>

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
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full text-destructive hover:text-destructive"
              onClick={() => {
                void signOut().then(() => {
                  setTgOpen(false);
                  onAuthChange();
                });
              }}
            >
              Sign out of this browser
            </Button>
          </div>
        </GlassSheet>

        <Group
          title="Account"
          hint="No registration: this wishlist belongs to your Lurk extension. Connect Telegram to keep it on any device."
        >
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
