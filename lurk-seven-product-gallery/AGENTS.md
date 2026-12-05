<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- All wishlist and profile data flows through `src/lib/store.tsx`; screens never import `demo-data` for state. Why: it is the single seam to swap demo data for the existing backend.
- Wishlist rules (filters, totals, budget picks, suggested order, formatting) are pure functions in `src/lib/wishlist.ts`, tested in `src/test/wishlist.test.ts`. Why: keeps behaviour testable without rendering.
- Product screens live under `src/components/lurk/`; app pages wrap their content in `AppShell` (no pathless layout route). Why: the landing page has its own header.
- Glass (`.glass` in `src/styles.css`, unlayered) is only for floating chrome: nav, inputs, menus, sheets. Content cards stay opaque. Why: design rule and readability.
- Do not add a database, sign-in or server functions for product data, and never present demo content as live. Why: the owner has an existing backend and extension to integrate.
