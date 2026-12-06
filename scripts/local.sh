#!/usr/bin/env bash
# Local test mode: everything on this laptop, no Vercel deploy needed.
#   pnpm local
# Starts the API (localhost:3000), the website (localhost:8080) and a Telegram bot in polling mode,
# and builds the extension as "lurk. (local)" into apps/extension/dist.
#
# Telegram: uses a separate DEV bot so the deployed @lurkagentbot keeps working. Put its token and
# username in apps/web/.env.local:
#   TELEGRAM_DEV_BOT_TOKEN=123456:ABC...
#   TELEGRAM_DEV_BOT_USERNAME=my_lurk_dev_bot
# Without them the bot is skipped (the website and extension still run locally).
# Ctrl+C stops everything.
set -euo pipefail
cd "$(dirname "$0")/.."
ENV_FILE=apps/web/.env.local
val() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- | sed -E 's/[[:space:]]+#.*$//; s/^"//; s/"[[:space:]]*$//; s/[[:space:]]*$//'; }
DEV_TOKEN="$(val TELEGRAM_DEV_BOT_TOKEN || true)"
DEV_USER="$(val TELEGRAM_DEV_BOT_USERNAME || true)"

pids=()
cleanup() { echo; echo "Stopping…"; for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; wait 2>/dev/null || true; }
trap cleanup EXIT INT TERM

# Free the ports if an earlier run is still up.
for port in 3000 8080; do
  if command -v fuser >/dev/null; then fuser -k "$port/tcp" >/dev/null 2>&1 || true; fi
done

if [ -n "$DEV_TOKEN" ]; then
  export TELEGRAM_BOT_TOKEN="$DEV_TOKEN"
  [ -n "$DEV_USER" ] && export TELEGRAM_BOT_USERNAME="$DEV_USER"
fi

echo "▸ Building the extension for localhost (load apps/extension/dist unpacked; it shows as \"lurk. (local)\")"
(cd apps/extension && node build.mjs >/dev/null)

echo "▸ API on http://localhost:3000"
pnpm --filter web dev 2>&1 | sed -u 's/^/[api] /' &
pids+=($!)

echo "▸ Website on http://localhost:8080"
(cd lurk-seven-product-gallery && npx vite dev --port 8080 --strictPort) 2>&1 | sed -u 's/^/[web] /' &
pids+=($!)

if [ -n "$DEV_TOKEN" ]; then
  echo "▸ Telegram dev bot ${DEV_USER:+@$DEV_USER} (polling, checks every minute)"
  (cd apps/web && npx tsx scripts/agent-bot.ts) 2>&1 | sed -u 's/^/[bot] /' &
  pids+=($!)
else
  echo "▸ Telegram skipped: add TELEGRAM_DEV_BOT_TOKEN to $ENV_FILE (see the top of scripts/local.sh)"
fi

echo
echo "Ready in a few seconds: website http://localhost:8080 · admin http://localhost:3000/admin/data · Ctrl+C to stop"
wait
