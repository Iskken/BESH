// Recovered from the v0.1.10 build (its source was never committed): the app code of this entry point,
// in the bundle's order, with section comments naming the original files. Edit freely.
import { CaptureInput, canonicalizeUrl } from "@lurk/shared";
import { accountId, handoffCode, lurkFetch } from "./account.js";

// src/capture.ts
var API = __LURK_API__;

// src/wishlist-message.ts
var savedKey = (key) => `wishlist:${key}`;

// src/background.ts
var RequestError = class extends Error {
  constructor(status) {
    super(`Lurk request failed (${status})`);
    this.status = status;
  }
};
async function request(path, method = "GET", body) {
  // Every request carries this extension's account (created on first use, no registration).
  const response = await lurkFetch(API, `/api${path}`, {
    method,
    ...body === void 0 ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    signal: AbortSignal.timeout(12e3),
    redirect: "error"
  });
  if (!response.ok) throw new RequestError(response.status);
  return response.json();
}
function saved(mission) {
  return { id: mission.id, revision: mission.revision, note: mission.capture.rawComment };
}
async function findItem(message) {
  const stored = await chrome.storage.local.get(savedKey(message.key));
  const id = stored[savedKey(message.key)];
  if (typeof id === "string") {
    try {
      const { mission } = await request(missionPath(id));
      if (mission.state !== "done") return mission;
    } catch (error62) {
      if (!(error62 instanceof RequestError) || error62.status !== 404) throw error62;
    }
  }
  const { missions } = await request("/missions");
  return missions.find((mission) => mission.state !== "done" && [message.key, canonicalizeUrl(message.page)].includes(canonicalizeUrl(mission.capture.url)));
}
var missionPath = (id) => `/missions/${encodeURIComponent(id)}`;
async function update(message) {
  const mission = await findItem(message);
  const existing = mission ? saved(mission) : null;
  switch (message.action) {
    case "open":
      return existing;
    case "save": {
      if (existing) return existing;
      if (message.capture?.url !== message.page) throw new RequestError(400);
      const input2 = CaptureInput.safeParse({
        ...message.capture,
        comment: null,
        idempotencyKey: crypto.randomUUID()
      });
      if (!input2.success) throw new RequestError(400);
      const { missionId } = await request("/captures", "POST", input2.data);
      return { id: missionId, revision: 1, note: null };
    }
    case "note": {
      if (!existing) return null;
      if (existing.id !== message.item?.id || existing.revision !== message.item.revision) {
        throw new RequestError(409);
      }
      if ((message.note || null) === existing.note) return existing;
      const { mission: edited } = await request(missionPath(existing.id), "PATCH", {
        revision: existing.revision,
        comment: message.note || null
      });
      return saved(edited);
    }
    case "remove":
      if (existing) {
        if (existing.id !== message.item?.id) throw new RequestError(409);
        await request(`${missionPath(existing.id)}/actions`, "POST", { action: "close", resolution: "not_needed" });
      }
      return null;
  }
}
var pending = /* @__PURE__ */ new Map();
// Right after installing, show the website's next step (save a first item) in a new tab, so nobody has to find
// their way back and refresh. Only on a fresh install, never on updates.
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") void chrome.tabs.create({ url: `${__LURK_WEB__}/welcome?installed=1` });
});
// "Open wishlist" in the page panel: the website in a new tab, signed in to this extension's account (a one-time
// code); before the first Save there's no account yet, so the plain website.
chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== "lurk:open-wishlist" || !sender.tab) return;
  handoffCode(API)
    .catch(() => null)
    .then((code) => chrome.tabs.create({ url: code ? `${__LURK_WEB__}/connect?code=${encodeURIComponent(code)}` : `${__LURK_WEB__}/wishlist` }));
});
// The Lurk website (and only it) asks which account this extension uses, and for a one-time code to sign
// itself in to it.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (!["lurk:handoff", "lurk:account"].includes(message?.type) || sender.frameId !== 0 || !sender.url) return;
  if (new URL(sender.url).origin !== __LURK_WEB__) return;
  if (message.type === "lurk:account") accountId(API).then((userId) => reply({ userId }), () => reply({ userId: null }));
  else handoffCode(API).then((code) => reply({ code }), () => reply({ code: null }));
  return true;
});
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== "lurk:wishlist" || sender.frameId !== 0 || !sender.url) return;
  try {
    const page = new URL(sender.url);
    if (!/^https?:$/.test(page.protocol) || new URL(message.page).origin !== page.origin || new URL(message.key).origin !== page.origin || !["save", "open", "note", "remove"].includes(message.action)) return;
  } catch {
    return;
  }
  const key = savedKey(message.key);
  const operation = (pending.get(key) ?? Promise.resolve()).then(async () => {
    try {
      const item = await update(message);
      await (item ? chrome.storage.local.set({ [key]: item.id }) : chrome.storage.local.remove(key)).catch(() => void 0);
      return { ok: true, item };
    } catch (error62) {
      return { ok: false, status: error62 instanceof RequestError ? error62.status : 0 };
    }
  });
  pending.set(key, operation);
  void operation.then((result) => {
    if (pending.get(key) === operation) pending.delete(key);
    reply(result);
  });
  return true;
});
