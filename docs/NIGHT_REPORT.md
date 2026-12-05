# Night report — overnight build (5 → 6 Dec 2026)

Unattended overnight run implementing the work packages of `docs/TECHNICAL_ARCHITECTURE.md` §13
in the order WP1 → WP3 → WP4 → WP5 → WP6 → WP7 → WP8. WP2 (real offers) and WP9 (demo hardening)
were skipped on purpose.

## Status

| WP | Status | What works |
|---|---|---|
| WP1 Scaffold | ✅ done | pnpm workspace, Next.js 16 app, Drizzle schema + migration, `@lurk/shared` (Zod schemas, money helpers, capability vocabulary), seed + reset scripts, auto-seed on first DB open |
| WP2 Fixtures | ⏭ skipped (human, morning) | Placeholder catalog in `data/fixtures/offers.placeholder.json` stands in |
| WP3 LLM adapter + intent | ✅ done (fake-verified only) | `LlmAdapter` with Anthropic (forced tool call), OpenAI (strict JSON-schema output) and `FakeLlmAdapter`; one validation retry then fallback; SQLite response cache (`llm_cache`); `interpret-intent` prompt v1; code rules from §4.3; `pnpm --filter web eval:intent`. **Real providers have never been called** (no keys overnight). |
| WP4 Capture API + extension | ✅ done | `POST /api/captures` (Zod-validated, idempotent on `idempotencyKey`, CORS for `chrome-extension://`, responds 201 then runs the pipeline via `after()`). MV3 extension in `apps/extension`: popup with JSON-LD → og → document-title extraction, editable title/price when metadata is missing, draft comment kept in `chrome.storage.local` until the API confirms, idempotency key = sha256(canonicalUrl + comment + minute). Smoke-tested in real headless Chromium against a local JSON-LD test page: one mission created, intent stored. **Not yet tried on a real Hungarian retailer page.** |
| WP5 Match + recommend | ✅ done | `FixtureProvider` (SQL-loaded catalog, latest observation per offer), exact match (GTIN / brand+model / same URL), hard filter with a conflict table, `rank-candidates` + `explain-recommendation` prompts with code post-checks (no foreign offer IDs; no prices, savings or URLs in explanation text), decision table rows 1–7 in `decision.ts`, revision guard before every write, API: `GET /api/missions`, `GET/PATCH /api/missions/:id`, `POST …/actions`, `POST …/feedback`. With the fake LLM the six spec comments give: buy, buy, wait (cool-off), clarify, substitute, substitute. |
| WP6 Wishlist UI | ✅ done | `/` wishlist (money headline: Planned / Recommended / On hold (deferred, not saved); mission cards with reason in quotes, state + recommendation chips, best known total), `/missions/:id` (original + comment with edit, compare-mode selector, "What I understood" split into *what you said* / *what I inferred* with inline make-required / optional / remove / confirm / add, recommendation + explanation + assumptions, Exact matches and Alternatives groups with retailer, link, total breakdown, observed time, fit, trade-offs, unknowns, accept/reject; pause / resume / recheck / close / not interested). States: researching (auto-refresh), needs input (answer form), no suitable offer, unknown costs, LLM fallback used, updating. Global red PLACEHOLDER banner + per-offer red badge. Verified in headless Chromium: adding "furniture assembly: must have" flips *Consider buying now* → *Keep watching*. |
| WP7 Cross-mission | ✅ done | `cross-mission` prompt (+ deterministic fake), runs after every recommendation and on demand (`POST /api/insights`, "Re-analyse" link). Code verification: missions must exist and be active, offer must exist and cover every hard requirement (and need tag) of every listed mission, else `verified=false` and hidden. Consolidation money in code: "Alternative cost difference" until the user answers *yes*, then "Potential saving"; incomplete totals show the known subtotal and what's missing. Accepting merges the missions (decision row 4 → `consolidate`); the headline counts the bundle once. Tested on the §15 case (wardrobe screwdriver + household tool set + drill → bundle). |
| WP8 Notifications | ✅ done | In-app notifications (bell in the header, polls every 4 s), policy in code: new `substitute`/`consolidate`, entering `needs_input`, and a simulated price change that makes an exact match ≥10% cheaper than the baseline. Dedupe key `missionId:type:offerId:price`; nothing for paused/done missions. `/admin` (hidden, not linked): simulate price per offer, reset demo, Telegram toggle. Telegram via plain `fetch` when `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` are set (one message per notification, stubbed in tests). |
| WP9 Demo hardening | ⏭ skipped | |

## Commands

```bash
pnpm install
pnpm seed          # creates apps/web/lurk.db and loads offers (placeholder if no offers.json)
pnpm dev           # http://localhost:3000
pnpm reset         # delete the DB and re-seed
pnpm lint && pnpm typecheck && pnpm test
pnpm --filter extension build   # → apps/extension/dist
pnpm --filter web eval:intent   # real provider if a key is set, else prints a warning and shows the fake
```

Load the extension: Chrome → `chrome://extensions` → Developer mode → *Load unpacked* → pick
`apps/extension/dist`. The app must be running on `http://localhost:3000` (the API URL is hardcoded in
`apps/extension/src/popup.ts`).

LLM config lives in `apps/web/.env.local` (copy `apps/web/.env.example`). With no key the app uses the
fake adapter automatically.

## Decisions I made on my own

1. **TypeScript pinned to 5.9**, not the newest 7.x: typescript-eslint doesn't support TS ≥ 6.1 yet.
2. **ESLint 9 flat config with typescript-eslint** at the repo root instead of `next lint` (removed in Next 16).
3. **Vitest 3** (not 5) for stability with the toolchain.
4. **`offers.source` gained a `placeholder` value** (schema allowed only `manual_snapshot | simulated`).
   Real `offers.json` entries may omit `source`; it defaults to `manual_snapshot`.
5. **Extra DB columns** (all marked "(added)" in `apps/web/src/server/db/schema.ts`):
   `missions.intent_revision`, `missions.alternatives_opt_in`, `offers.image_url/notes`,
   `price_observations.seq`, `recommendations.headline/ranking/fallback_used`, `insights.answer`,
   `notifications.offer_id/price`, plus `llm_cache` and `settings` tables.
6. **Auto-seed**: the app seeds itself when it opens an empty DB, so `pnpm install && pnpm dev` works
   even before `pnpm seed`.
7. **Offer categories** are a fixed list in `packages/shared/src/capabilities.ts`:
   `screwdriver | drill | tool_set | bundle`. Precision kits are `screwdriver` + `size:precision`.
8. **Placeholder retailers are named "Placeholder Retailer A–E"**, not real shop names, so nobody
   mistakes fake prices for a real shop's. The demo product title uses the spec's Xiaomi example.
9. Disabled Next 16's auto-generated `AGENTS.md` (`agentRules: false`) so `next dev` doesn't dirty the tree.
10. **Provider selection**: `LLM_PROVIDER` wins if its key is set; a requested provider without a key
    falls back to `fake` (logged). With no `LLM_PROVIDER`, whichever key exists is used, else `fake`.
11. **Default models** if `LLM_MODEL` is empty: `claude-sonnet-5-5` (Anthropic), `gpt-5-mini` (OpenAI).
    The OpenAI default is a guess — set `LLM_MODEL` explicitly.
12. **`GenerateArgs` has an extra optional `input` field** carrying the prompt's structured input. Real adapters
    ignore it; the fake adapter uses it so it never has to parse prompt text.
13. **No comment → the model is not called** at all; the neutral no-comment intent is used (spec §7.1).
14. **Cache key** = sha256(prompt name, version, provider:model, input). Including the model avoids replaying
    one provider's answers for another. The fake provider is never cached.
15. OpenAI strict schemas: range keywords (`minimum`, `maximum`, …) are stripped before sending; Zod re-validates.
16. Scripts (`seed`, `reset`, `eval:intent`) load `apps/web/.env.local` themselves via `process.loadEnvFile`.
17. **Price parsing** in the extension: `"12.990"` / `"12,990"` (exactly 3 digits after one separator) is read as
    thousands (HU style); 1–2 digits as decimals; amounts are rounded to whole units.
18. **Non-HUF captured prices are stored as unknown** (with a warning) rather than converted — money is HUF only.
19. **`model` comes from JSON-LD `mpn`, else `model`**; retailer `sku` is not used as a model (it never matches
    other shops and would just add noise).
20. **`?tabId=` test hook in the popup**: lets an automated test open `popup.html` as a tab and point it at
    another tab (headless Chrome can't click the toolbar icon). No effect on normal use.
21. `canonicalizeUrl` lives in `@lurk/shared` so the extension and the API agree (drops hash, `utm_*`, `gclid`,
    `fbclid`, trailing slash).
22. No extension icons yet (Chrome shows its default letter icon).
23. **A clarifying question blocks evaluation only** when `mode = unclear`, or for a gift without a deadline
    (spec §6 says clarification is not a mandatory gate). Otherwise the question is ignored by the decision table.
24. **Answering a question** appends `(Answer to "<question>": <answer>)` to the stored comment and re-interprets.
    The prompt is told to use such answers and not ask again.
25. **Exact matches go through the hard filter too.** If the exact product fails a hard requirement (e.g. the
    Xiaomi precision kit for wardrobe assembly) it is still listed under *Exact matches* but marked unsuitable
    and can never be `buy`. This follows the guardrail "precision kit is never recommended for furniture".
26. **`flexible_need` counts as opting into alternatives** for decision row 5 ("Any screwdriver set would be
    useful" literally opts in).
27. **Row 6 (`buy`) needs a complete total** (known shipping) and `inStock === true`; unknown shipping or
    stock never qualifies. Row 5 likewise needs a complete total for the ≥20% test.
28. **Ranking covers alternatives only** (max 15, cheapest first); exact matches are ordered by total.
    Unranked or tied offers sort by total. The fake ranker scores soft-requirement hits (+ a price bonus
    when price concern is some/strong).
29. **Search categories**: from the exact match's category, else a title keyword guess; screwdriver needs also
    search tool sets and bundles (and drills only when power is wanted).
30. **Edits**: a changed comment re-interprets the intent; edited requirements are stored as-is (changed ones
    become `user_corrected`) and the intent is *not* re-interpreted, so corrections can't be overwritten.
    A PATCH with both a comment and requirements applies only the comment.
31. **Feedback semantics**: `reject_offer` excludes that offer and re-runs; `not_interested` → `skip`;
    `accept_offer` is only recorded (the user then closes the mission as bought). I added an
    `opt_in_alternatives` feedback action (decision row 5 needs a way to opt in).
32. **`recheck` re-runs at the same revision**; `resume` bumps it.
33. **No shadcn/ui**: plain Tailwind components (saves setup time; shadcn's CLI wants interactive init).
34. **Pages are server components** reading the DB directly; client components call the JSON API and
    `router.refresh()`. Pages poll (1.5 s) only while research is running.
35. **Exact-mode missions hide alternatives** behind "Show me alternatives too" (→ `opt_in_alternatives`).
36. "demo data · manual snapshot" badge on real fixture offers is controlled by `DEMO_BADGES` (default on);
    the red PLACEHOLDER badge can't be turned off.
37. **Consolidation baseline = the prices the user saved** (captured items' shipping isn't known, so it's left out,
    which can only understate the difference). The bundle side uses its delivered total.
38. **Multi-capability offers** offered to the cross-mission step = categories `bundle` and `tool_set` only.
39. **A mission's "needs" for overlap checks** = its hard capability requirements; if it has none, the `use:` tags
    of its exact-match offer. A mission with neither can't be part of a verified overlap.
40. `duplicate` insights without an offer are verified when all captures share one product identity
    (GTIN → brand+model → canonical URL). `priority`/`conflict`/`shipping_combo` are text-only and shown as-is.
41. Each analysis replaces *open, unanswered* insights; answered, accepted and dismissed ones are kept and never
    re-proposed (same type + offer + mission set).
42. `GET /api/insights` returns verified + open; the panel also shows accepted ones ("plan accepted").
43. **Price-drop baseline** = the last notified price for that mission, else the cheapest suitable exact match
    with a complete total *before* the simulated change, else the saved price. The rule fires when the new
    cheapest exact total is ≥10% below it. Implemented inside the simulate-price flow only (that's the only way
    prices change).
44. **Simulated observation copies shipping and stock** from the offer's latest observation; only price changes.
45. **Notification text is built in code** (titles, prices via `format()`), never by the LLM. Bodies of placeholder
    offers start with `[PLACEHOLDER DATA]`; simulated prices say so.
46. **Unread state of the bell is per browser** (`localStorage`), since the schema has no read flag.
47. Added `GET/POST /api/admin/telegram` (status + toggle; not in §8 but the admin page needs it). Telegram is on
    by default once both env vars are set.
48. **Amber "AI steps are simulated" banner** whenever the fake LLM adapter is active, so the fake is never
    mistaken for a real model on stage (golden rule 5).

## What is mocked / placeholder right now

The §12 mock register in the architecture doc is updated. In short:

- **All offers are placeholder data** (`source: "placeholder"`, `https://example.invalid/...` URLs, titles start
  with `[PLACEHOLDER]`, retailers "Placeholder Retailer A–E", prices invented). Red banner on every page + red
  badge on every offer. Drop `data/fixtures/offers.json` in and run `pnpm reset` — no code changes needed.
- **The LLM is the deterministic fake** until a key is set (amber banner says so). Anthropic/OpenAI adapters are
  written but have never made a real call.
- **Price changes are simulated** via `/admin`, labelled "simulated price" in the UI and in notification text.
- **No scheduler**: "Recheck now" runs the same pipeline a scheduler would.
- **Telegram**: built, untested against the real Bot API; chat ID comes from env.

## Known bugs / limitations / TODOs

- **Real LLM providers untested.** Likely first-contact issues: the model ID defaults, OpenAI strict-schema
  quirks (nullable unions), Anthropic tool input occasionally missing fields (the retry handles one failure).
- **Explanation post-check is strict**: any digit followed by Ft/HUF/€/$, any `%` figure or URL in the LLM's
  text rejects it and falls back to the template (shown as "LLM fallback used: explanation"). If a real product
  title contains "%", explanations naming it will always fall back.
- **Background work uses `after()` in-process.** If the dev server restarts mid-run, a mission can stay
  "Researching…"; click *Recheck now* (or `pnpm reset`).
- **Cross-mission analysis runs after every recommendation**, i.e. one extra LLM call per mission run. Fine for
  the demo; with a slow model, captures in quick succession queue several analyses.
- **Accepting a consolidation sends one notification per merged mission** (policy says "new consolidate
  recommendation"), so a 3-item plan gives 3 in-app (and 3 Telegram) messages.
- **"I don't have a screwdriver. It would be useful." → `buy` the precision kit** because the same product is
  cheaper elsewhere and the comment has no hard requirement. This is exactly what decision table row 6 says; a
  real LLM may infer a standard-size need instead. Worth a look when tuning the prompt.
- The idempotency key uses a minute bucket, so saving the same page with the same comment twice >1 min apart
  creates two missions (the cross-mission step then flags a `duplicate`).
- `next dev` and `next build` share `apps/web/.next`: stop dev before building.
- Extension: no icons; API URL hardcoded to `http://localhost:3000`; only tested on a local JSON-LD page.
- Not built (out of WP scope tonight): WP9 pre-seeded demo missions, a cross-mission eval script (the §15 case is
  covered by a Vitest test with the fake only), preference memory.

## Do first in the morning

1. **WP2**: put real offers in `data/fixtures/offers.json` (format §5.3; `source` may be omitted → `manual_snapshot`;
   `category` must be one of `screwdriver | drill | tool_set | bundle`; capabilities from §5.2), then `pnpm reset`.
   For the overlap demo, include at least one `bundle` or `tool_set` that covers furniture assembly + drilling +
   general household. The red banner disappears once no placeholder offers remain.
2. **LLM key**: copy `apps/web/.env.example` → `apps/web/.env.local`, set `LLM_PROVIDER`, `LLM_MODEL` and the key,
   then `pnpm --filter web eval:intent` and compare with the §7.4 table. Restart `pnpm dev` afterwards.
3. **Supported retailer**: run the §9 console check, build the extension (`pnpm --filter extension build`), load
   `apps/extension/dist` unpacked, save one real product, and check exact matching against the new catalog
   (brand+model or GTIN must match the fixture's).
4. Decide Telegram in/out (§16); if in, set `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` and try one simulated drop.
5. WP9: rehearse from `/admin` → *Reset demo*.

## Quick demo script (works tonight on placeholder data + fake LLM)

With `pnpm dev` running, POST three captures (or use the extension on pages for these products):
wardrobe comment on the Xiaomi kit (→ substitute), "just moved into a new flat and need basic tools" on the 40-piece
tool set, and "drill holes in the wall to hang shelves" on the 12V drill → the insights panel shows a verified
overlap with the drill bundle; answer *Yes* → "Potential saving"; *Combine* → all three become `consolidate` and
the headline counts the bundle once. Then `/admin` → simulate a lower price on an exact match of a no-comment
mission → exactly one "Price drop" notification in the bell.

## UI: Liquid Glass redesign (web + extension popup)

- Reference site liquidglassdesign.com was unreachable from the build container (DNS failure), so the design follows Apple's Liquid Glass principles: translucent panels (`backdrop-filter: blur + saturate`), a specular top rim and soft-light sheen, capsule controls, tinted chips, and a static colour field behind everything so the glass has something to refract.
- Shared tokens live in `apps/web/src/app/globals.css`; the popup (`apps/extension/src/popup.css`) mirrors them. Both follow the system light/dark setting and fall back to opaque surfaces under Reduce Transparency and to no motion under Reduce Motion.
- Placeholder disclosure stays loud on purpose: a solid red strip and solid red "PLACEHOLDER DATA" badges, the same in both themes, never glass.
- Product tiles use simple SF-style stroke glyphs per category (screwdriver, drill, toolbox) when a capture has no image. No emoji.
- Extension now ships icons (16/32/48/128, rendered from one SVG-style mark) and has glass states for loading, preview, saving, saved, error and non-product pages.

## Capture: richer product info and photo

- The extension now also reads a short description, category (from breadcrumbs), SKU, colour, stock status and rating, and finds the product photo even without JSON-LD/og tags (largest visible image, lazy-load `data-src`/`srcset`, `link[rel=image_src]`; logos and SVGs skipped; relative URLs resolved). Title falls back to the page's `<h1>` before `document.title`.
- Stored in a new nullable `captures.details` JSON column (migration `0001_capture_details`). Shown in the popup preview and on the mission page ("About this product · from the shop page").
- This is retailer text, so it is untrusted: rendered as plain text only and never passed to any LLM prompt (prompts take an explicit field list: title, brand, model, host).
- Shop photos are hotlinked with `referrerPolicy="no-referrer"`; if a shop blocks that, the category glyph shows instead.

## UI: second pass, simpler and quieter (replaces the glass-everywhere look)

Critique of the first pass (following the impeccable design playbooks: craft floor, distill, colorize, Operate mode): every element was a glass card; a hero-metric strip of three big numbers; decorative colour blobs behind everything; gradient logo and gradient tiles; chips on every row ("Fits your must-haves" and "PLACEHOLDER DATA" thirteen times); an eyebrow chip above every heading; per-row button pairs; an empty insights card always on screen.

What changed:
- One world: a price tag on oat paper. Warm paper canvas, ink text, **cobalt** only for actions, a **saffron highlighter** behind the single figure worth looking at (the pick's price, a real saving). Moss = fits, rust = needs attention or unknown, red = placeholder/error. Contrast checked ≥ 4.5:1 for every text pair in both themes.
- Liquid glass kept where Apple uses it: the floating layer only (sticky top bar, notification popover). Content is never glass.
- Lists are rows on hairlines, not cards. One bordered block per screen (the recommendation).
- Wishlist: summary is one line of figures; insights appear only when there are some.
- Mission page: offer rows show fit only when something is wrong; row actions appear on hover/focus (always on touch); first 5 alternatives, rest behind "Show N more"; product facts are one line of text.
- Popup: same palette, no cards; icon redrawn (cobalt tile, white l, saffron dot).
- Placeholder disclosure unchanged in force: red banner on every page and a solid red "Placeholder" tag on every placeholder offer.
