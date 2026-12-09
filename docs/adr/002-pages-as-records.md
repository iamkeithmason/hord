# ADR-002: standalone pages are records without a table

Date: 9 December 2026. Status: accepted (Keith, 9 Dec 2026).

## Decision

A standalone page is a row in `hord.records` with no `collection_id`. It sits in an area (`area_id`) and may sit inside another page (`parent_id`). Table rows keep their collection and take their area from it. Collections may sit in an area (`hord.collections.area_id`) or outside every area, as Parked actions does. Records and collections carry a `pinned` flag for the home screen.

## Options considered

1. **Pages as records without a table (chosen).** One search, one `fetch` and `update`, one `/r/<id>` link format, one event log, for rows and pages alike. Matches the PRD: "Standalone pages are the same thing without a table."
2. **A separate `hord.pages` table.** Cleaner typing (no empty `props` on pages), but search, links, autosave and the connector tools would all need a second path, and moving a page into a table later would mean copying it.

## Consequences

- `records.collection_id` is nullable; a check keeps every record in a table or an area. Code that reads a record's collection must allow for none (`fetchRecord` returns `collection: null`; `recordOut` gives `area` instead).
- Pages have no properties; `update` refuses them on a page.
- Pages nest only inside pages, never inside table rows, and a move refuses to put a page inside itself. Moving a page carries the pages inside it to the new area.
- Hard to reverse once pages exist, which is why it is recorded here.
