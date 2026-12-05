// The user's Lurk account, without registration. On first use the extension asks the app for an anonymous
// account and keeps its session token: the token IS the account. A copy goes to chrome.storage.sync, so a new
// computer signed in to the same Chrome finds the same account. "Sign in with Telegram" (restoreWithTelegram)
// swaps in the token of an account that has Telegram connected, e.g. after reinstalling.
const KEY = "lurk_session";
let creating = null;

async function stored() {
  const local = (await chrome.storage.local.get(KEY))[KEY];
  if (typeof local === "string" && local) return local;
  // Not here yet: maybe Chrome sync brought it from another computer.
  const synced = (await chrome.storage.sync.get(KEY).catch(() => ({})))[KEY];
  if (typeof synced === "string" && synced) {
    await chrome.storage.local.set({ [KEY]: synced });
    return synced;
  }
  return null;
}

async function keep(token) {
  await chrome.storage.local.set({ [KEY]: token });
  await chrome.storage.sync.set({ [KEY]: token }).catch(() => undefined);
}

/** The session token, creating the anonymous account on first use (once, even if called in parallel). */
export async function sessionToken(api) {
  const token = await stored();
  if (token) return token;
  creating ??= (async () => {
    try {
      const res = await fetch(`${api}/api/auth/anonymous`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ client: "extension" }),
        signal: AbortSignal.timeout(12e3),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data.token !== "string") throw new Error(data?.error?.message ?? `Lurk answered ${res.status}`);
      await keep(data.token);
      return data.token;
    } finally {
      creating = null;
    }
  })();
  return creating;
}

/** The token was refused (signed out everywhere): forget it, so the next call starts a fresh account. */
export async function forgetSession() {
  await chrome.storage.local.remove(KEY);
  await chrome.storage.sync.remove(KEY).catch(() => undefined);
}

/** fetch() to the Lurk app with this account's session; a refused token is replaced once. */
export async function lurkFetch(api, path, init = {}) {
  const send = async () =>
    fetch(`${api}${path}`, { ...init, headers: { ...(init.headers ?? {}), "X-Lurk-Session": await sessionToken(api) } });
  let res = await send();
  if (res.status === 401) {
    await forgetSession();
    res = await send();
  }
  return res;
}

async function post(api, path, body, auth) {
  const res = auth
    ? await lurkFetch(api, path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    : await fetch(`${api}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? `Lurk answered ${res.status}`);
  return data;
}

/** The website, signed in to this account (one-time link from the app). */
export async function openWishlist(api) {
  const { url } = await post(api, "/api/auth/handoff", {}, true);
  await chrome.tabs.create({ url });
}

/** Restore an account that has Telegram connected: step 1 sends a code to that Telegram chat. */
export const sendTelegramCode = (api, username) => post(api, "/api/auth/start", { username }, false);

/** Step 2: the code from Telegram; this extension switches to that account. */
export async function restoreWithTelegram(api, username, code) {
  const { token } = await post(api, "/api/auth/verify", { username, code, client: "extension" }, false);
  await keep(token);
}
