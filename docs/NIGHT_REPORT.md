# Night report — overnight build (5 → 6 Dec 2026)

Unattended overnight run implementing the work packages of `docs/TECHNICAL_ARCHITECTURE.md` §13
in the order WP1 → WP3 → WP4 → WP5 → WP6 → WP7 → WP8. WP2 (real offers) and WP9 (demo hardening)
were skipped on purpose.

## Status

| WP | Status | What works |
|---|---|---|
| WP1 Scaffold | ✅ done | pnpm workspace, Next.js 16 app, Drizzle schema + migration, `@lurk/shared` (Zod schemas, money helpers, capability vocabulary), seed + reset scripts, auto-seed on first DB open |
| WP2 Fixtures | ⏭ skipped (human, morning) | Placeholder catalog in `data/fixtures/offers.placeholder.json` stands in |
| WP3 LLM adapter + intent | not started | |
| WP4 Capture API + extension | not started | |
| WP5 Match + recommend | not started | |
| WP6 Wishlist UI | not started | |
| WP7 Cross-mission | not started | |
| WP8 Notifications | not started | |
| WP9 Demo hardening | ⏭ skipped | |

## Commands

```bash
pnpm install
pnpm seed          # creates apps/web/lurk.db and loads offers (placeholder if no offers.json)
pnpm dev           # http://localhost:3000
pnpm reset         # delete the DB and re-seed
pnpm lint && pnpm typecheck && pnpm test
```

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

## What is mocked / placeholder right now

- **All offers are placeholder data** (`source: "placeholder"`, `https://example.invalid/...` URLs,
  titles start with `[PLACEHOLDER]`). Dropping `data/fixtures/offers.json` in and running `pnpm reset`
  replaces them with no code changes.

## Known bugs / TODOs

- (none yet)

## Do first in the morning

1. WP2: collect real offers into `data/fixtures/offers.json` (format in architecture §5.3), then `pnpm reset`.
