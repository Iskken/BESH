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
| WP8 Notifications | not started | |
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
9. Disabled Next 16's auto-generated `AGENTS.md` (`agentRules: false`) so `next dev` doesn't dirty the tree.

## What is mocked / placeholder right now

- **All offers are placeholder data** (`source: "placeholder"`, `https://example.invalid/...` URLs,
  titles start with `[PLACEHOLDER]`). Dropping `data/fixtures/offers.json` in and running `pnpm reset`
  replaces them with no code changes.

## Known bugs / TODOs

- The real Anthropic/OpenAI adapters are untested against live APIs. First thing with a key: run
  `pnpm --filter web eval:intent` and check all six rows look right (§7.4 table).

## Do first in the morning

- Pick the supported retailer (architecture §9 console check) and try the extension on one real product page.

1. WP2: collect real offers into `data/fixtures/offers.json` (format in architecture §5.3), then `pnpm reset`.
