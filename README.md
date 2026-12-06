# BESH

## Lurk — personal AI spending agent (hackathon)

> Browse anywhere. Tell us why. Let your agent do the rest.

- [Product spec](docs/PRODUCT_SPEC.md) — what we're building and why
- [Technical architecture](docs/TECHNICAL_ARCHITECTURE.md) — stack, data model, pipelines, API and build plan for the weekend
- [CLAUDE.md](CLAUDE.md) — rules for coding agents working in this repo

### What's where

| Folder | What it is |
|---|---|
| `apps/web` | Next.js app and API on Neon Postgres (localhost:3000). Holds the agent (`src/server/agent`), its prompts (`src/server/llm/prompts/agent-*.ts`), the API for the gallery UI (`src/server/ui`, `/api/ui/*`) and dev views (`/priorities`, `/agent`). |
| `apps/extension` | Chrome extension that saves a product page plus your reason into the database. |
| `lurk-seven-product-gallery` | The main user-facing website (localhost:8080), running on live data from `apps/web`. |
| `packages/shared` | Shared Zod schemas and money helpers. |
| `data/mock` | Mock wishlist personas used by `pnpm seed:agent` (generator + JSON). |
| `data/fixtures` | Placeholder offer catalog for the original pipeline. |

### Run it

```bash
pnpm install
pnpm dev                                            # apps/web on localhost:3000 (needs apps/web/.env.local)
cd lurk-seven-product-gallery && npm i && npm run dev  # website on localhost:8080
pnpm --filter web agent:bot                         # Telegram bot + proactive checks
pnpm --filter extension build                       # then Load unpacked apps/extension/dist in Chrome
```

Useful in `apps/web`: `pnpm users` (list / add / archive / restore users), `pnpm agent:checkin` (one proactive check-in now), `pnpm seed:agent` (reload the mock personas).

## Other

- [`a2a-protocol/`](a2a-protocol/A2A_GUIDE.md) — A2A agent-to-agent setup

## Local test mode (no deploy)

```bash
pnpm local
```

Starts the API (localhost:3000), the website (localhost:8080) and, if configured, a Telegram dev bot, and builds the extension as **"lurk. (local)"** into `apps/extension/dist` (load it unpacked; turn the deployed extension off while testing). Telegram uses a separate dev bot so the deployed @lurkagentbot keeps working: create one with @BotFather and add `TELEGRAM_DEV_BOT_TOKEN` and `TELEGRAM_DEV_BOT_USERNAME` to `apps/web/.env.local`. It uses the same database as `apps/web/.env.local`.
