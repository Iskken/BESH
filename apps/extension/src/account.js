// The user's Lurk account, without registration. On the first Save the extension asks the app for an anonymous
// account and keeps its session token: the token IS the account. A copy goes to chrome.storage.sync, so a new
// computer signed in to the same Chrome finds the same account. The Lurk website signs itself in to this account
// through a one-time code (handoffCode), so the user never registers anywhere.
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

/**
 * A one-time code the open Lurk website trades for its own session on this account; null before the first Save
 * (the account is only created when something is saved).
 */
export async function handoffCode(api) {
  if (!(await stored())) return null;
  const { url } = await post(api, "/api/auth/handoff", {}, true);
  return new URL(url).searchParams.get("code");
}
