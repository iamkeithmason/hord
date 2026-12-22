# Hord

A personal store for the things worth keeping: written and structured content that AI writes and files, and that Keith can sort, filter and edit when he wants to. Hord replaces the parts of Notion that Keith used as his shared content layer with Claude: markdown pages, databases with typed properties, several views, and an MCP connection.

The name is the Old English spelling of hoard: treasure kept safe. See `CONCEPT.md`.

## Hord and Hopper

Hopper (github.com/iamkeithmason/hopper) keeps references with simple organisation: bookmarks, quotes, images, captured pages. Hord keeps written and structured content to sort, filter and work with: parked actions, call notes, backlogs, lists with prices. They share a Supabase project and sign-in, and nothing else.

## What's here

| Folder | What it is |
|---|---|
| `supabase/migrations/` | Schema `hord`: areas, collections (with their property schema as JSON), records (table rows and standalone pages), views, events, settings. |
| `supabase/functions/_shared/` | `model.ts`: validation, date words, filters and sorts (pure, tested). `store.ts`: every read and write. `auth.ts`: who may call. |
| `supabase/functions/hord-mcp/` | MCP server for Claude: `list_areas`, `list_collections`, `fetch`, `query`, `search`, `create`, `create_page`, `update`, `move`. No delete. |
| `supabase/functions/hord-api/` | Everything the app calls, plus the invoke-token-only Notion `import`. |
| `app/src/lib/kindle.ts`, `_shared/kindle*.ts` | Kindle highlights in bulk (HORD-67): the reader bookmark run on Amazon's notebook page, the check at `/kindle`, and the import into Quotes and Books. |
| `app/` | The app at hord-keith.vercel.app: React, Vite, Tailwind and shadcn/ui in Hord's own theme (`src/index.css`). A search-first home with pinned and recent; areas in a sidebar (laptop) or drawer (phone); table and board views; a record sheet that autosaves; pages read in Newsreader and edited as markdown. Vercel project root; Vercel builds it (`npm run build`, output `dist/`). |
| `tests/` | `mcp_check.py` (live round trip on the scratch collection and scratch area), `auth_check.sh` (live refusals), `ui_check.py` (builds the app, then drives it against a fake API at 360, 390, 412 and 1280 px, light and dark). |
| `docs/adr/` | Decisions that are hard to reverse. |

## How it fits together

- **Structure:** areas (Keith's domains), then tables and standalone pages inside each area, then saved views of each table. A page is a record without a table (`docs/adr/002`). Parked actions sits outside the areas, pinned.
- **App addresses:** `/` home, `/a/<area>`, `/c/<table>`, `/r/<id>` (a row opens in the sheet over its table; a page opens in the reading view), `/new-page?area=…&parent=…`.

- **Deploys:** a push to `main` builds production at hord-keith.vercel.app. Other pushes skip Vercel's build (`app/scripts/vercel-ignore-build.sh`) unless the branch starts with `preview/` or the commit's first line contains `[preview]`; a skipped deployment can still be built from the dashboard's Redeploy with *Use project's Ignore Build Step* unticked.
- **Database:** Supabase project ref `hhfjfbuiuhhdhwhfwlpv`, schema `hord`. No table is exposed to the browser.
- **Auth:** the app signs in with the 6-digit code from Supabase's email (the email's link would open Hopper, so Hord doesn't use it), and only the owner email in `hord.settings` gets in. Claude connects by OAuth through Hopper's consent page, or Claude Code by a bearer token from Vault. The import and tests use an invoke token from Vault.
- **MCP:** `https://hhfjfbuiuhhdhwhfwlpv.supabase.co/functions/v1/hord-mcp`, Streamable HTTP, stateless, JSON responses. Nineteen tools (list_areas, list_collections, fetch, query, search, create, create_page, update, update_many, duplicate, move, history, restore_version, add_note, reply_note, resolve_note, create_table, edit_column, edit_view); no delete of rows, pages, columns, options or views. Review notes live in `hord.notes` and show in the app beside the passage they quote. Writes are capped at 300 an hour; every call is logged in `hord.events`, and an update logs the property values it replaced.
