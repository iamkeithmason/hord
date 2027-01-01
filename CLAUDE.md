# Working on Hord

Read `README.md` for the layout and `CONCEPT.md` for what Hord is and how it should look and sound. The v1 build spec is the Claude Doc "Hord v1 build spec" (https://claude.ai/artifact/FGNjCBKrrXHb56jxksujXK): requirements R1 to R9, the four build sessions and the cutover.

## Rules

- This repo is public. Never commit secrets, Keith's own rows or scheduled-task prompts. `ops/parked-actions.json` and `ops/consumers-before.md` are gitignored; keep them that way.
- Tokens live in Supabase Vault (`hord_mcp_token`, `hord_invoke_token`); settings keep only sha256 hashes. Never paste or ask for a token in chat.
- Everything lives in the `hord` schema of the shared Supabase project (ref `hhfjfbuiuhhdhwhfwlpv`, named "stromata", also home to Hopper and Stromata). The one exception is the private storage bucket `hord-pictures` (copies of saved pictures, HORD-134). Never change anything else outside `hord`. Show each migration before it runs, and warn Keith before anything that triggers a Supabase confirmation pop-up.
- Every migration also goes in `supabase/migrations/`, named for its version.
- Commit and push before deploying a function or the app; never deploy from uncommitted work. Before redeploying a function, check the live version matches the repo.
- Both edge functions deploy with JWT verification off (they check tokens themselves in `_shared/auth.ts`).
- Tests that write go to the `scratch` collection only, never to real collections.
- No delete through MCP. No new paid services and no model calls, with one exception Keith chose (22 Dec 2026, HORD-104): row summaries, written through the Claude API by `_shared/summarise.ts` on the tables he turns them on for. The key is the edge function secret `HORD_ANTHROPIC_API_KEY`, which Keith sets himself; calls are capped at 100 a day and logged in `hord.summary_calls`.
- Design changes that are ambiguous: talk them back and confirm before building. The concept's rules hold: gold is spent, not spread; garnet fills (stones, the + button, every primary button) but never writes; option pills in earth tints, never blue; a warm near-white ground (#fbfaf6), never cream.

## Checks

- `deno test --allow-env supabase/functions/_shared/` (validation, date words, filters, sorts, and the Claude API call against a stand-in; the SDK reads its settings from the environment, hence the flag)
- `deno check supabase/functions/hord-mcp/index.ts supabase/functions/hord-api/index.ts`
- `HORD_MCP_TOKEN=... python3 tests/mcp_check.py` (live, scratch only)
- `bash tests/auth_check.sh` (live refusals)
- `python3 tests/ui_check.py` (the app against a fake API; screenshots in tests/screens/, gitignored). Every audited screen also checks that each icon beside text centres on the middle of that text's capitals, from the font's own metrics (Newsreader needs `--cap-lift`; Hanken Grotesk none)
- `python3 tests/offline_check.py` (the real app with the fake API at the real address: a table and a page read again in airplane mode and on a dead connection)
- `python3 tests/shift_check.py` (nothing moves while a screen loads: home, an area, a table, a page, a row and the bin, with slow reads and a late editor, at 390 and 1280; layout-shift score under 0.01. A screen that would draw in stages waits for its reads, up to `HOLD_MS`, and draws once)
- `python3 tests/return_check.py` (opening a row and coming back on a weak signal: the editor's file gone after a release or an error while drawing never blanks the app, a changed row leaves a filtered list after a swipe back, and every screen shows its skeleton while it loads)
- `python3 tests/open_check.py` (opening a page or a row, or putting the caret in its text, saves nothing, whatever the text ends in; writing still saves, and writing undone again leaves the text as it was)
- `python3 tests/routes_check.py` (every address the app answers has a rewrite in `app/vercel.json`, or a reload gets Vercel's 404)
- `python3 tests/design_check.py` (every rendered type style, icon, spacing, colour, corner and motion value must be a token in `app/src/index.css`: `--t-`, `--icon`, `--sp-`, `--r`, colours and `--shade`, `--dur-` and `--ease-`. The few exceptions sit in `tests/design-baseline.json` with a reason; the baseline is empty and may only shrink. A new value goes into the tokens first. `--selftest` proves the check fails). CI runs the offline checks on every push (`.github/workflows/checks.yml`)

## Style

British English. No em dashes (use a comma, colon or en dash).
