// The user's Lurk account, without registration. On the first Save the extension asks the app for an anonymous
// account and keeps its session token: the token IS the account. A copy goes to chrome.storage.sync, so a new
// computer signed in to the same Chrome finds the same account. The Lurk website signs itself in to this account
// through a one-time code (handoffCode), so the user never registers anywhere.
const KEY = "lurk_session";
/** The account id that goes with the token: the website compares it with its own (it isn't a secret). */
const USER_KEY = "lurk_user_id";
let creating = null;

async function stored() {
  const local = await chrome.storage.local.get([KEY, USER_KEY]);
  if (typeof local[KEY] === "string" && local[KEY]) return { token: local[KEY], userId: local[USER_KEY] ?? null };
  // Not here yet: maybe Chrome sync brought it from another computer.
  const synced = await chrome.storage.sync.get([KEY, USER_KEY]).catch(() => ({}));
  if (typeof synced[KEY] === "string" && synced[KEY]) {
    await chrome.storage.local.set({ [KEY]: synced[KEY], [USER_KEY]: synced[USER_KEY] ?? null });
    return { token: synced[KEY], userId: synced[USER_KEY] ?? null };
  }
  return null;
}

async function keep(token, userId) {
  const v = { [KEY]: token, [USER_KEY]: userId };
  await chrome.storage.local.set(v);
  await chrome.storage.sync.set(v).catch(() => undefined);
}

/** The session token, creating the anonymous account on first use (once, even if called in parallel). */
export async function sessionToken(api) {
  const s = await stored();
  if (s) return s.token;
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
      await keep(data.token, data.userId ?? null);
      return data.token;
    } finally {
      creating = null;
    }
  })();
  return creating;
}

/** This extension's account id, or null before the first Save. Installs from before ids were kept ask once. */
export async function accountId(api) {
  const s = await stored();
  if (!s) return null;
  if (s.userId) return s.userId;
  const res = await lurkFetch(api, "/api/auth/me");
  const me = await res.json().catch(() => ({}));
  if (!res.ok || typeof me.userId !== "string") return null;
  const now = await stored();
  if (now) await keep(now.token, me.userId);
  return me.userId;
}

/**
 * A token was refused (its account is gone): forget it, so the next call starts a fresh account. Only if it is
 * still the stored one: parallel requests that all got a 401 must not throw away the replacement another one
 * just created (that made two accounts, one for the website and one for the saves).
 */
async function forgetToken(refused) {
  if ((await stored())?.token !== refused) return;
  await chrome.storage.local.remove([KEY, USER_KEY]);
  await chrome.storage.sync.remove([KEY, USER_KEY]).catch(() => undefined);
}

/** fetch() to the Lurk app with this account's session; a refused token is replaced once. */
export async function lurkFetch(api, path, init = {}) {
  const send = async (token) => fetch(`${api}${path}`, { ...init, headers: { ...(init.headers ?? {}), "X-Lurk-Session": token } });
  const token = await sessionToken(api);
  let res = await send(token);
  if (res.status === 401) {
    await forgetToken(token);
    res = await send(await sessionToken(api));
  }
  return res;
}

async function post(api, path, body) {
  const res = await lurkFetch(api, path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message ?? `Lurk answered ${res.status}`);
  return data;
}

/**
 * A one-time code the open Lurk website trades for its own session on this account; null before the first Save
 * (the account is only created when something is saved).
 */
export async function handoffCode(api) {
  if (!(await stored())) return null;
  const { url } = await post(api, "/api/auth/handoff", {});
  return new URL(url).searchParams.get("code");
}
