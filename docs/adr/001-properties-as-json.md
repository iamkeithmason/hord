# ADR-001: properties as JSON beside a stored schema

Date: 9 December 2026. Status: accepted (Keith, 9 Dec 2026).

## Decision

Each collection keeps its property schema as JSON (`hord.collections.schema`), and each record keeps its values as JSON (`hord.records.props`) beside a real `title` column and a markdown `body`. Values are checked in code (`_shared/model.ts`) against the schema on every write.

## Options considered

1. **JSON values per record, schema per collection (chosen).** One query shape for every collection, close to Notion's model, and a new property needs no migration. Type checks live in code, not in Postgres.
2. **A value table, one row per record and property.** Each filtered property needs its own join; queries get slow and hard to read.
3. **Real columns per property, made by migrations.** Strongest typing, but every new property becomes a migration with a Supabase confirmation, which defeats "organising is optional".

## Consequences

- Postgres doesn't enforce property types; `validateProps` must be the only way values get in. The import goes through it too.
- Filters cast JSON text to numbers and dates at query time. Fine at hundreds of records; revisit with an expression index if a collection reaches tens of thousands.
- Hard to reverse once real records exist, which is why it was decided before any code.
