# Hord

A personal store for the things worth keeping: written and structured content that AI writes and files, and that Keith can sort, filter and edit when he wants to. Hord replaces the parts of Notion that Keith used as his shared content layer with Claude: markdown pages, databases with typed properties, several views, and an MCP connection.

The name is the Old English spelling of hoard: treasure kept safe. See `CONCEPT.md`.

## Hord and Hopper

Hopper (github.com/iamkeithmason/hopper) keeps references with simple organisation: bookmarks, quotes, images, captured pages. Hord keeps written and structured content to sort, filter and work with: parked actions, call notes, backlogs, lists with prices. They share a Supabase project and sign-in, and nothing else.

## What's here

| Folder | What it is |
|---|---|
| `supabase/migrations/` | Schema `hord`: collections (with their property schema as JSON), records, views, events, settings. |
| `supabase/functions/_shared/` | `model.ts`: validation, date words, filters and sorts (pure, tested). `store.ts`: every read and write. `auth.ts`: who may call. |
| `supabase/functions/hord-mcp/` | MCP server for Claude: `list_collections`, `fetch`, `query`, `search`, `create`, `update`. No delete. |
| `supabase/functions/hord-api/` | Everything the app calls, plus the invoke-token-only Notion `import`. |
| `app/` | The app at hord-keith.vercel.app: plain HTML, CSS and JS, no build step. Table and board views, a record sheet that autosaves. Vercel project root. |
| `tests/` | `mcp_check.py` (live round trip on the scratch collection), `auth_check.sh` (live refusals), `ui_check.py` (the app against a fake API at 360, 390, 412 and 1280 px, light and dark). |
| `docs/adr/` | Decisions that are hard to reverse. |

## How it fits together

- **Database:** Supabase project ref `hhfjfbuiuhhdhwhfwlpv`, schema `hord`. No table is exposed to the browser.
- **Auth:** the app signs in with the 6-digit code from Supabase's email (the email's link would open Hopper, so Hord doesn't use it), and only the owner email in `hord.settings` gets in. Claude connects by OAuth through Hopper's consent page, or Claude Code by a bearer token from Vault. The import and tests use an invoke token from Vault.
- **MCP:** `https://hhfjfbuiuhhdhwhfwlpv.supabase.co/functions/v1/hord-mcp`, Streamable HTTP, stateless, JSON responses. Writes are capped at 120 an hour; every call is logged in `hord.events`.
