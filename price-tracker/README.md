# Price & Stock Tracker

Standalone Python service, CLI, and single-page web UI for checking live product prices and stock availability from store URLs.

## Quickstart

### 1. Run the web UI and API server

```bash
cd price-tracker
uvicorn price_tracker.server:app --host 127.0.0.1 --port 8787
```

Open `http://127.0.0.1:8787` in your browser.

### 2. API Endpoints

- `GET /` — Serves the standalone HTML UI (`static/index.html`).
- `GET /api/health` — Returns `{"ok": true}`.
- `POST /api/check` — Body: `{"url": "...", "use_browser": true, "respect_robots": true}` -> returns a `PriceCheckResult` JSON object.
- `POST /api/check-batch` — Body: `{"urls": ["..."], "use_browser": true, "respect_robots": true}` (max 20 URLs) -> returns a JSON array of `PriceCheckResult` objects.

### 3. CLI Usage

Check a single product URL (human-readable output):

```bash
cd price-tracker
python -m price_tracker.cli "https://www.pcx.hu/garmin-venu-3s-elefantcsont-kremarany-szilikon-szijjal-okosora-010-02785-04-596899"
```

Emit JSON and disable browser fallback or robots.txt check:

```bash
python -m price_tracker.cli "https://www.notebook.hu/garmin-venu-3s-okosora-francia-szurke-kremarany-szilikon-szijjal-505365-363039" --json --no-browser
python -m price_tracker.cli "https://example.com" --ignore-robots --json
```

Batch-check URLs from a text file (one URL per line, `#` comments allowed):

```bash
python -m price_tracker.cli --batch urls.txt --json
```

### 4. Running Tests

```bash
cd price-tracker
python -m unittest discover -s tests -v
```

## Phase 2: Lurk PostgreSQL Integration

`price_tracker/db_adapter.py` includes:

- `JsonlHistoryStore`: writes check results to `data/checks.jsonl` without any database dependency.
- `LurkPostgresAdapter`: Phase 2 adapter stub aligned with Lurk's Drizzle schema (`apps/web/src/server/db/schema.ts`) and tracking rules (`apps/web/src/server/live/store.ts`).
  - Targets `offers`, `tracked_offers`, and `price_observations`.
  - Requires `DATABASE_URL` (and `psycopg`) at runtime; raises `NotImplementedError` if `DATABASE_URL` is not set.
  - Inserts into `price_observations` only when `price` is present AND (`price`, `shipping`, or `in_stock` changed OR the previous observation is at least 24 hours old).
  - Increments `tracked_offers.fail_count` on failure and sets `tracked_offers.status` to `stale` after 1 failure and `broken` after 5 consecutive failures.
