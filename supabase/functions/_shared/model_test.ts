import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import {
  HordError, normaliseFilter, normaliseSort, parseDateWord, PropDef, sameProps, validateProps, snippet, hitSnippet, convertValue, newKey, newSlug, columnWidth, renameInView, calcsFor, planMove, rollupValue, rollupCalcs, applyBodyEdits, compareRollup, plainText, quoteIn, SchemaChanged, withSchemaRetry, cardShape, dropFromView, dropOptionFromView, afterStatus, summaryText, spanOf,
} from "./model.ts";

const schema: PropDef[] = [
  { key: "title", name: "Action", type: "title" },
  { key: "project", name: "Project", type: "select", options: [{ name: "Lurûn" }, { name: "Stromata" }, { name: "Home & family" }] },
  {
    key: "status", name: "Status", type: "status", options: [
      { name: "Parked", group: "todo" }, { name: "Doing", group: "in_progress" },
      { name: "Waiting", group: "in_progress" }, { name: "Done", group: "complete" }, { name: "Dropped", group: "complete" },
    ],
  },
  { key: "resume_note", name: "Resume note", type: "text" },
  { key: "chat_link", name: "Chat link", type: "url" },
  { key: "due", name: "Due", type: "date" },
  { key: "pomodoros", name: "Pomodoros", type: "number" },
  { key: "created_at", name: "Parked on", type: "created_time" },
  { key: "updated_at", name: "Last touched", type: "last_edited_time" },
];
const today = new Date("2026-12-09T10:00:00Z");

Deno.test("date words: ISO dates, today and day offsets", () => {
  assertEquals(parseDateWord("2026-12-18", today), "2026-12-18");
  assertEquals(parseDateWord("today", today), "2026-12-09");
  assertEquals(parseDateWord("+7d", today), "2026-12-16");
  assertEquals(parseDateWord("-21d", today), "2026-11-18");
  assertThrows(() => parseDateWord("next tuesday", today), HordError);
  assertThrows(() => parseDateWord("2026-02-30", today), HordError);
});

Deno.test("props: names and keys match ignoring case and accents; options come back canonical", () => {
  const out = validateProps(schema, { "Project": "lurun", "STATUS": "doing", "Resume Note": "Where I stopped" }, { partial: false });
  assertEquals(out, { project: "Lurûn", status: "Doing", resume_note: "Where I stopped" });
});

Deno.test("props: an unknown property is refused with the valid names", () => {
  const e = assertThrows(() => validateProps(schema, { colour: "red" }, { partial: true }), HordError);
  assertEquals(e.message.includes("Unknown property \"colour\""), true);
  assertEquals(e.message.includes("Project"), true);
});

Deno.test("props: a select value that isn't an option is refused with the options", () => {
  const e = assertThrows(() => validateProps(schema, { project: "Paideiaa" }, { partial: true }), HordError);
  assertEquals(e.message.includes("Stromata"), true);
});

Deno.test("props: types are checked", () => {
  assertThrows(() => validateProps(schema, { pomodoros: "two" }, { partial: true }), HordError);
  assertThrows(() => validateProps(schema, { chat_link: "not a link" }, { partial: true }), HordError);
  assertThrows(() => validateProps(schema, { due: "soon" }, { partial: true }), HordError);
  assertEquals(validateProps(schema, { pomodoros: 2, due: "2026-12-18" }, { partial: true }), { pomodoros: 2, due: "2026-12-18" });
});

Deno.test("props: title and the automatic times can't be set as properties", () => {
  assertThrows(() => validateProps(schema, { title: "x" }, { partial: true }), HordError);
  assertThrows(() => validateProps(schema, { "Last touched": "2026-12-01" }, { partial: true }), HordError);
});

Deno.test("props: null clears a value on update", () => {
  assertEquals(validateProps(schema, { due: null }, { partial: true }), { due: null });
});

Deno.test("filter: status groups resolve to their option names", () => {
  const f = normaliseFilter(schema, [{ key: "status", op: "group_is_not", value: "complete" }], today);
  assertEquals(f, [{ target: { kind: "prop", key: "status" }, type: "status", op: "not_in", values: ["Done", "Dropped"] }]);
});

Deno.test("filter: dates take date words, and the automatic times map to columns", () => {
  const f = normaliseFilter(schema, [
    { key: "Due", op: "on_or_before", value: "+4d" },
    { key: "Last touched", op: "before", value: "-21d" },
  ], today);
  assertEquals(f, [
    { target: { kind: "prop", key: "due" }, type: "date", op: "on_or_before", values: ["2026-12-13"] },
    { target: { kind: "column", column: "updated_at" }, type: "last_edited_time", op: "before", values: ["2026-11-18"] },
  ]);
});

Deno.test("filter: operators must suit the type", () => {
  assertThrows(() => normaliseFilter(schema, [{ key: "pomodoros", op: "group_is", value: "todo" }], today), HordError);
  assertThrows(() => normaliseFilter(schema, [{ key: "due", op: "contains", value: "12" }], today), HordError);
  assertThrows(() => normaliseFilter(schema, [{ key: "status", op: "group_is", value: "finished" }], today), HordError);
});

Deno.test("filter: select values in a list are checked and made canonical", () => {
  const f = normaliseFilter(schema, [{ key: "project", op: "in", value: ["stromata", "home & family"] }], today);
  assertEquals(f[0].values, ["Stromata", "Home & family"]);
});

Deno.test("sort: keys resolve, direction defaults to ascending", () => {
  assertEquals(normaliseSort(schema, [{ key: "Due" }, { key: "Last touched", dir: "desc" }]), [
    { target: { kind: "prop", key: "due" }, type: "date", dir: "asc" },
    { target: { kind: "column", column: "updated_at" }, type: "last_edited_time", dir: "desc" },
  ]);
  assertThrows(() => normaliseSort(schema, [{ key: "due", dir: "sideways" }]), HordError);
});

Deno.test("sameProps: key order doesn't matter, values do", () => {
  assertEquals(sameProps({ status: "Open", note: "x" }, { note: "x", status: "Open" }), true);
  assertEquals(sameProps({ status: "Open" }, { status: "Done" }), false);
  assertEquals(sameProps({ status: "Open" }, { status: "Open", note: "x" }), false);
});

Deno.test("snippet: the words around the first match, markdown stripped, none when the title explains it", () => {
  const body = "## Framing\n\nStart with the **person**, not the screen. " + "Filler words go on and on here. ".repeat(6) + "Then [test it](https://x.y) with a person.";
  assertEquals(snippet(body, ["person"], "Lesson one"), "Framing Start with the person, not the screen. Filler words go on and on here. Filler words go on and on here. Filler…");
  assertEquals(snippet(body, ["lesson"], "Lesson one"), null);
  const far = snippet(body, ["test"], "Lesson one")!;
  assertEquals(far.startsWith("…") && far.includes("Then test it with a person."), true);
  assertEquals(snippet("", ["x"]), null);
  assertEquals(snippet("nothing here", ["absent"]), null);
});

Deno.test("hitSnippet: page text first, then the row's longer text fields, never short values", () => {
  const props = { status: "Planned", summary: "Keith, 9 Dec: the sidebar's Search item takes you to the home screen and focuses the box." };
  assertEquals(hitSnippet("", props, ["screen"], "Rename the nav item")!.includes("takes you to the home screen"), true);
  assertEquals(hitSnippet("A page about the screen.", props, ["screen"], "Rename"), "A page about the screen.");
  assertEquals(hitSnippet("", props, ["planned"], "Rename"), null);
  assertEquals(hitSnippet("", props, ["screen"], "Home screen"), null);
});

Deno.test("product and unique_id: set automatically, filtered as numbers, short ids accepted", () => {
  const schema: PropDef[] = [
    { key: "title", name: "Feature", type: "title" }, { key: "impact", name: "Impact", type: "number" },
    { key: "ice", name: "ICE Score", type: "product", of: ["impact"] }, { key: "id", name: "ID", type: "unique_id", prefix: "HORD" }];
  assertThrows(() => validateProps(schema, { "ICE Score": 9 }, { partial: true }), HordError, "set automatically");
  assertThrows(() => validateProps(schema, { ID: "HORD-1" }, { partial: true }), HordError, "set automatically");
  const [ice] = normaliseFilter(schema, [{ key: "ICE Score", op: "after", value: 100 }], new Date());
  assertEquals(ice.target, { kind: "product", keys: ["impact"] });
  const [id] = normaliseFilter(schema, [{ key: "id", op: "is", value: "HORD-12" }], new Date());
  assertEquals([id.target, id.values], [{ kind: "column", column: "num" }, [12]]);
  assertEquals(normaliseSort(schema, [{ key: "ICE Score", dir: "desc" }])[0].target, { kind: "product", keys: ["impact"] });
});

Deno.test("convertValue: values that fit carry into the new type, the rest come back undefined", () => {
  assertEquals(convertValue("8", "number"), 8);
  assertEquals(convertValue("1,200", "number"), 1200);
  assertEquals(convertValue("eight", "number"), undefined);
  assertEquals(convertValue(8, "text"), "8");
  assertEquals(convertValue("Doing", "select"), "Doing");
  assertEquals(convertValue("2026-12-09", "date"), "2026-12-09");
  assertEquals(convertValue("2026-02-30", "date"), undefined);
  assertEquals(convertValue("next week", "date"), undefined);
  assertEquals(convertValue("https://hord.app", "url"), "https://hord.app/");
  assertEquals(convertValue("not a link", "url"), undefined);
  assertEquals(convertValue("", "text"), undefined);
});

Deno.test("newKey: a short key from the name, unique in its table", () => {
  assertEquals(newKey("Due date", []), "due_date");
  assertEquals(newKey("Café notes!", []), "cafe_notes");
  assertEquals(newKey("Status", [{ key: "status" }, { key: "status_2" }]), "status_3");
  assertEquals(newKey("!!!", []), "column");
});

Deno.test("newSlug: a web-safe slug from the table's name, unique among tables", () => {
  assertEquals(newSlug("Reading list", []), "reading-list");
  assertEquals(newSlug("Lurûn: places", []), "lurun-places");
  assertEquals(newSlug("Reading list", ["reading-list"]), "reading-list-2");
  assertEquals(newSlug("???", []), "table");
});

Deno.test("a column's width is whole pixels between 80 and 640", () => {
  assertEquals(columnWidth(200.4), 200);
  assertEquals(columnWidth("300"), 300);
  assertEquals(columnWidth(10), 80);
  assertEquals(columnWidth(5000), 640);
  assertThrows(() => columnWidth("wide"), HordError);
});

const tagged: PropDef[] = [
  { key: "title", name: "Name", type: "title" },
  { key: "read", name: "Read", type: "checkbox" },
  { key: "tags", name: "Tags", type: "multi_select", options: [{ name: "Design" }, { name: "Lurûn" }, { name: "Work" }] },
];

Deno.test("tickbox (HORD-47): true keeps a tick, false clears it, anything else is refused", () => {
  assertEquals(validateProps(tagged, { read: true }, { partial: true }), { read: true });
  assertEquals(validateProps(tagged, { read: false }, { partial: true }), { read: null });
  assertThrows(() => validateProps(tagged, { read: "yes" }, { partial: true }), HordError, "true or false");
});

Deno.test("tickbox: is true and is false read as ticked and unticked", () => {
  const today = new Date("2026-12-10T00:00:00Z");
  assertEquals(normaliseFilter(tagged, [{ key: "read", op: "is", value: true }], today)[0].op, "is_not_empty");
  assertEquals(normaliseFilter(tagged, [{ key: "read", op: "is", value: false }], today)[0].op, "is_empty");
  assertEquals(normaliseFilter(tagged, [{ key: "read", op: "is_not", value: true }], today)[0].op, "is_empty");
});

Deno.test("tags (HORD-48): options checked and made canonical, each once; none clears", () => {
  assertEquals(validateProps(tagged, { tags: ["lurun", "Design", "Lurûn"] }, { partial: true }), { tags: ["Lurûn", "Design"] });
  assertEquals(validateProps(tagged, { tags: "work" }, { partial: true }), { tags: ["Work"] });
  assertEquals(validateProps(tagged, { tags: [] }, { partial: true }), { tags: null });
  assertThrows(() => validateProps(tagged, { tags: ["Gardening"] }, { partial: true }), HordError, "isn't an option");
});

Deno.test("tags: has any, has all and has none take one tag or several", () => {
  const today = new Date("2026-12-10T00:00:00Z");
  assertEquals(normaliseFilter(tagged, [{ key: "tags", op: "has_any", value: "design" }], today)[0].values, ["Design"]);
  assertEquals(normaliseFilter(tagged, [{ key: "tags", op: "has_all", value: ["Work", "lurun"] }], today)[0].values, ["Work", "Lurûn"]);
  assertThrows(() => normaliseFilter(tagged, [{ key: "tags", op: "contains", value: "x" }], today), HordError);
});

Deno.test("convertValue: into and out of tags and tickboxes", () => {
  assertEquals(convertValue("Design, Work", "multi_select"), ["Design", "Work"]);
  assertEquals(convertValue(["Design", "Work"], "text"), "Design, Work");
  assertEquals(convertValue(["Design"], "select"), "Design");
  assertEquals(convertValue(["Design", "Work"], "select"), undefined);
  assertEquals(convertValue("yes", "checkbox"), true);
  assertEquals(convertValue("maybe", "checkbox"), undefined);
});

Deno.test("an option renamed in a view's group order and filters (HORD-49)", () => {
  const cfg = { group_by: "project", group_order: ["Garden", "Home"], filter: [{ key: "project", op: "in", value: ["Garden", "Work"] }, { key: "status", op: "is", value: "Garden" }] };
  const out = renameInView(cfg, "project", "Garden", "Allotment");
  assertEquals(out.group_order, ["Allotment", "Home"]);
  assertEquals(out.filter[0].value, ["Allotment", "Work"]);
  assertEquals(out.filter[1].value, "Garden");
  assertEquals(renameInView({ filter: [{ key: "tags", op: "has_any", value: "Shed" }] }, "tags", "Shed", "Hut").filter[0].value, "Hut");
  assertEquals(renameInView({ sort: [] }, "project", "Garden", "Allotment"), null);
  assertEquals(renameInView({ group_by: "status", group_order: ["Garden"] }, "project", "Garden", "Allotment"), null);
});

Deno.test("calcs: counts fit every column; sums only numbers; earliest and latest only dates", () => {
  assertEquals(calcsFor("text").includes("count_unique"), true);
  assertEquals(calcsFor("text").includes("sum"), false);
  assertEquals(calcsFor("product").includes("median"), true);
  assertEquals(calcsFor("date").includes("earliest"), true);
  assertEquals(calcsFor("date").includes("sum"), false);
  assertEquals(calcsFor("checkbox").includes("percent_not_empty"), true);
});

Deno.test("filters: an or-group holds its tests; groups don't nest", () => {
  const today = new Date("2026-12-10T00:00:00Z");
  const [g, c] = normaliseFilter(schema, [{ any: [{ key: "resume_note", op: "is_not_empty" }, { key: "due", op: "before", value: "today" }] }, { key: "project", op: "is", value: "stromata" }], today);
  assertEquals(g.op, "any");
  assertEquals(g.any!.map((x) => x.op), ["is_not_empty", "before"]);
  assertEquals(g.any![1].values, ["2026-12-10"]);
  assertEquals(c.values, ["Stromata"]);
  assertThrows(() => normaliseFilter(schema, [{ any: [{ any: [{ key: "due", op: "is_empty" }] }] }], today), HordError);
  assertThrows(() => normaliseFilter(schema, [{ any: [] }], today), HordError);
  assertThrows(() => normaliseFilter(schema, [{ any: [{ key: "due", op: "contains", value: "x" }] }], today), HordError);
});

Deno.test("rename: an option renamed inside an or-group follows", () => {
  const cfg = { filter: [{ any: [{ key: "project", op: "is", value: "Stromata" }, { key: "due", op: "is_empty" }] }] };
  assertEquals(renameInView(cfg, "project", "Stromata", "Print")!.filter[0].any[0].value, "Print");
});

Deno.test("planMove keeps what fits the new table and lists what is dropped", () => {
  const from: PropDef[] = [
    { key: "status", name: "Status", type: "status", options: [{ name: "Planned", group: "todo" }, { name: "Odd", group: "todo" }] },
    { key: "impact", name: "Impact", type: "number" },
    { key: "notes", name: "Notes", type: "text" },
    { key: "tags", name: "Tags", type: "multi_select", options: [{ name: "a" }, { name: "b" }] },
    { key: "id", name: "ID", type: "unique_id", prefix: "X" },
  ];
  const to: PropDef[] = [
    { key: "state", name: "status", type: "select", options: [{ name: "planned" }] },
    { key: "impact", name: "Impact", type: "text" },
    { key: "tags", name: "Tags", type: "multi_select", options: [{ name: "a" }] },
  ];
  const a = planMove(from, to, { status: "Planned", impact: 3, notes: "hi", tags: ["a"] });
  assertEquals(a.keep, { state: "planned", impact: "3", tags: ["a"] });
  assertEquals(a.drop, [{ name: "Notes", value: "hi" }]);
  const b = planMove(from, to, { status: "Odd", tags: ["a", "b"] });
  assertEquals(b.keep, {});
  assertEquals(b.drop.map((d) => d.name), ["Status", "Tags"]);
});

Deno.test("relation values are row ids, each once; rollups list or work out the linked rows' values (HORD-61)", () => {
  const rel: PropDef[] = [{ key: "book", name: "Book", type: "relation", to: "c1" }];
  const a = "0b6f0a52-6c2e-4d5e-9f1a-1d2c3b4a5e6f", b = "1c7a1b63-7d3f-4e6f-8a2b-2e3d4c5b6f70";
  assertEquals(validateProps(rel, { Book: [a, a.toUpperCase(), { id: b, title: "x" }] }, { partial: true }), { book: [a, b] });
  assertEquals(validateProps(rel, { Book: [] }, { partial: true }), { book: null });
  assertThrows(() => validateProps(rel, { Book: ["nope"] }, { partial: true }), HordError);
  assertThrows(() => validateProps([{ key: "r", name: "R", type: "rollup" }], { R: 1 }, { partial: true }), HordError);
  assertEquals(rollupValue("show", "multi_select", [["a", "b"], null, ["c"]]), ["a", "b", "c"]);
  assertEquals(rollupValue("show", "text", [null, ""]), null);
  assertEquals(rollupValue("count_all", "text", ["x", null]), 2);
  assertEquals(rollupValue("percent_not_empty", "text", ["x", null, "y"]), 66.667);
  assertEquals(rollupValue("sum", "number", [2, 3, null]), 5);
  assertEquals(rollupValue("median", "number", [1, 9, 4, 2]), 3);
  assertEquals(rollupValue("earliest", "date", ["2026-03-01", "2026-01-05"]), "2026-01-05");
  assertEquals(rollupValue("date_range", "date", ["2026-01-01", "2026-01-11T09:00:00Z"]), 10);
  assertEquals(rollupCalcs("text").includes("sum"), false);
  assertEquals(rollupCalcs("number").includes("sum"), true);
});

Deno.test("compareRollup: counts sort as numbers, blanks last both ways", () => {
  const vals = [2, null, 10, 3, 5, 2];
  assertEquals([...vals].sort((a, b) => compareRollup(a, b, "desc")), [10, 5, 3, 2, 2, null]);
  assertEquals([...vals].sort((a, b) => compareRollup(a, b, "asc")), [2, 2, 3, 5, 10, null]);
  assertEquals(["2026-03-01", "2025-12-31"].sort((a, b) => compareRollup(a, b, "asc")), ["2025-12-31", "2026-03-01"]);
  assertEquals([["b"], [], ["a", "z"]].sort((a, b) => compareRollup(a, b, "asc")), [["a", "z"], ["b"], []]);
});

Deno.test("body edits: find and replace once, all, and refuse a miss or a double", () => {
  const body = "# Plan\n\nStep one.\n\nStep two.";
  assertEquals(applyBodyEdits(body, [{ find: "Step one.", replace: "Step one, done." }]), "# Plan\n\nStep one, done.\n\nStep two.");
  assertEquals(applyBodyEdits(body, [{ find: "Step", replace: "Stage", all: true }]), "# Plan\n\nStage one.\n\nStage two.");
  assertThrows(() => applyBodyEdits(body, [{ find: "Step", replace: "Stage" }]), HordError, "appears 2 times");
  assertThrows(() => applyBodyEdits(body, [{ find: "Step three", replace: "x" }]), HordError, "isn't in the text");
  // A later edit that misses saves nothing: the function throws before returning anything.
  assertThrows(() => applyBodyEdits(body, [{ find: "Step one.", replace: "x" }, { find: "nope", replace: "y" }]), HordError);
  assertEquals(applyBodyEdits(body, [{ find: "\n\nStep two.", replace: "" }]), "# Plan\n\nStep one.");
});

Deno.test("body edits: insert at the start, the end, and beside a line", () => {
  const body = "# Plan\n\nStep one.\n\nStep two.";
  assertEquals(applyBodyEdits(body, undefined, { text: "Intro." , at: "start" }), "Intro.\n\n# Plan\n\nStep one.\n\nStep two.");
  assertEquals(applyBodyEdits(body, undefined, { text: "Step three." }), "# Plan\n\nStep one.\n\nStep two.\n\nStep three.");
  assertEquals(applyBodyEdits(body, undefined, { text: "Step one and a half.", after: "Step one" }), "# Plan\n\nStep one.\n\nStep one and a half.\n\nStep two.");
  assertEquals(applyBodyEdits(body, undefined, { text: "Before two.", before: "two" }), "# Plan\n\nStep one.\n\nBefore two.\n\nStep two.");
  assertEquals(applyBodyEdits(body, undefined, { text: "Last.", after: "Step two." }), "# Plan\n\nStep one.\n\nStep two.\n\nLast.");
  assertEquals(applyBodyEdits("", undefined, { text: "Only." }), "Only.");
  assertThrows(() => applyBodyEdits(body, undefined, { text: "x", after: "Step" }), HordError, "appears 2 times");
  assertThrows(() => applyBodyEdits(body, undefined, { text: "" }), HordError, "needs text");
});

Deno.test("a note's passage counts as in the text when it matches the words as shown", () => {
  const body = "## Why this matters\n\nA calm page for **long reading**, kept to read *again*.\n\n- See [the first lesson](/r/abc) \\* soon";
  assertEquals(true, quoteIn(body, "**long reading**"));
  assertEquals(true, quoteIn(body, "calm page for long reading, kept to read again."));
  assertEquals(true, quoteIn(body, "See the first lesson * soon"));
  assertEquals(true, quoteIn(body, "Why this matters"));
  assertEquals(false, quoteIn(body, "nowhere here"));
  assertEquals(plainText("> A quoted line."), "A quoted line.");
});

Deno.test("HORD-145: an edit saved over by another runs again on a fresh read", async () => {
  let runs = 0;
  const out = await withSchemaRetry(async () => { runs++; if (runs < 3) throw new SchemaChanged("raced"); return "kept"; });
  assertEquals([out, runs], ["kept", 3]);
  let tries = 0;
  await assertRejects(() => withSchemaRetry(async () => { tries++; throw new SchemaChanged("raced"); }, 2), HordError, "changing too fast");
  assertEquals(tries, 2);
  await assertRejects(() => withSchemaRetry(async () => { throw new HordError("A column needs a name."); }), HordError, "needs a name");
});

Deno.test("HORD-141: dropFromView takes a deleted column out of every setting", () => {
  const cfg = { columns: ["title", "period", "due"], wrap: ["period"], widths: { period: 200, due: 90 }, calc: { period: "count_values" },
    sort: [{ key: "period", dir: "asc" }, { key: "due" }], filter: [{ key: "period", op: "is", value: "Q1" }, { any: [{ key: "period", op: "is_empty" }, { key: "due", op: "is_empty" }] }],
    group_by: "period", group_order: ["Q1"], cover: "period", title_line: true };
  assertEquals(dropFromView(cfg, "period"), { columns: ["title", "due"], wrap: [], widths: { due: 90 }, calc: {}, sort: [{ key: "due" }],
    filter: [{ any: [{ key: "due", op: "is_empty" }] }], title_line: true });
  assertEquals(dropFromView({ columns: ["title"] }, "period"), null);
});

Deno.test("a summary's parts: one line, empty as none, and refused when they run on", () => {
  assertEquals(summaryText("  Two\n\nlines  here ", "gist", 20), "Two lines here");
  assertEquals(summaryText("   ", "next_step", 20), null);
  assertEquals(summaryText(undefined, "next_step", 20), null);
  assertThrows(() => summaryText("x".repeat(21), "gist", 20), HordError, "20 characters at most");
  assertThrows(() => summaryText(4, "gist", 20), HordError);
});

Deno.test("a deleted option leaves the views that name it (HORD-148)", () => {
  const cfg = { group_by: "status", group_order: ["Doing", "Parked"], columns: ["title"], filter: [
    { key: "status", op: "in", value: ["Doing", "Parked"] }, { key: "status", op: "is", value: "Doing" }, { key: "project", op: "is", value: "Doing" },
    { any: [{ key: "status", op: "is", value: "Doing" }] }, { any: [{ key: "status", op: "is", value: "Doing" }, { key: "due", op: "is_empty" }] },
    { key: "status", op: "group_is_not", value: "complete" }] };
  assertEquals(dropOptionFromView(cfg, "status", "Doing"), { group_by: "status", group_order: ["Parked"], columns: ["title"], filter: [
    { key: "status", op: "in", value: ["Parked"] }, { key: "project", op: "is", value: "Doing" }, { any: [{ key: "due", op: "is_empty" }] },
    { key: "status", op: "group_is_not", value: "complete" }] });
  assertEquals(dropOptionFromView(cfg, "status", "Waiting"), null);
});

Deno.test("a deleted status's rows go to its group, then to where new rows start (HORD-148)", () => {
  const st = schema.find((p) => p.key === "status")!;
  assertEquals(afterStatus(st, "Done"), "Dropped");
  assertEquals(afterStatus(st, "Parked"), "Doing");
  const alone: PropDef = { ...st, start: "Waiting", options: st.options!.filter((o) => o.name !== "Dropped") };
  assertEquals(afterStatus(alone, "Done"), "Waiting");
  assertEquals(afterStatus({ ...st, options: [st.options![0]] }, "Parked"), undefined);
});

Deno.test("spans of days (HORD-150): this is the calendar's, past and next roll and take in today", () => {
  const fri = new Date("2027-01-01T00:00:00Z");
  const all = (d: Date) => Object.fromEntries(["this", "past", "next"].flatMap((w) => ["day", "week", "month", "year"].map((u) => [`${w} ${u}`, spanOf(`${w} ${u}`, d).join(" ")])));
  assertEquals(all(fri), {
    "this day": "2027-01-01 2027-01-01", "this week": "2026-12-28 2027-01-03", "this month": "2027-01-01 2027-01-31", "this year": "2027-01-01 2027-12-31",
    "past day": "2026-12-31 2026-12-31", "past week": "2026-12-26 2027-01-01", "past month": "2026-12-02 2027-01-01", "past year": "2026-01-02 2027-01-01",
    "next day": "2027-01-02 2027-01-02", "next week": "2027-01-01 2027-01-07", "next month": "2027-01-01 2027-01-31", "next year": "2027-01-01 2027-12-31",
  });
  // A Sunday ends its week, a Monday starts one; a month shorter than today's date stops at its last day.
  assertEquals(spanOf("this week", new Date("2027-01-03T00:00:00Z")), ["2026-12-28", "2027-01-03"]);
  assertEquals(spanOf("this_week", new Date("2027-01-04T00:00:00Z")), ["2027-01-04", "2027-01-10"]);
  assertEquals(spanOf("past month", new Date("2027-03-31T00:00:00Z")), ["2027-03-01", "2027-03-31"]);
  assertEquals(spanOf("next month", new Date("2027-01-31T00:00:00Z")), ["2027-01-31", "2027-02-27"]);
  assertThrows(() => spanOf("last fortnight", fri), HordError, "isn't a span");
});

Deno.test("filter (HORD-150): between, within and the wider text tests", () => {
  const today = new Date("2027-01-01T00:00:00Z");
  const one = (f: any) => { const c = normaliseFilter(schema, [f], today)[0]; return [c.op, c.values]; };
  assertEquals(one({ key: "due", op: "between", value: ["today", "+7d"] }), ["between", ["2027-01-01", "2027-01-08"]]);
  assertEquals(one({ key: "due", op: "between", value: ["+7d", "today"] }), ["between", ["2027-01-01", "2027-01-08"]]);
  assertEquals(one({ key: "pomodoros", op: "between", value: [10, 9] }), ["between", [9, 10]]);
  assertEquals(one({ key: "Last touched", op: "within", value: "this week" }), ["between", ["2026-12-28", "2027-01-03"]]);
  assertEquals(one({ key: "resume note", op: "not_contains", value: "x" }), ["not_contains", ["x"]]);
  assertEquals(one({ key: "title", op: "starts_with", value: "x" }), ["starts_with", ["x"]]);
  assertThrows(() => one({ key: "due", op: "between", value: "today" }), HordError, "two values");
  assertThrows(() => one({ key: "pomodoros", op: "within", value: "this week" }), HordError);
  assertThrows(() => one({ key: "due", op: "starts_with", value: "2" }), HordError);
});

Deno.test("what a view's cards show: picture, values in order and size (HORD-149)", () => {
  const cols: PropDef[] = [{ key: "title", name: "Gift", type: "title" }, { key: "price", name: "Price", type: "number" }, { key: "status", name: "Status", type: "select" },
    { key: "photo", name: "Image", type: "image" }, { key: "link", name: "Link", type: "url" }, { key: "text", name: "Text", type: "text" }];
  const shape = (args: any, cfg: any = {}) => { cardShape(cols, args, cfg); return cfg; };
  assertEquals(shape({ cover: "Image", card_show: ["Status", "Gift", "price", "status"], card_size: "small" }), { cover: "photo", card_show: ["status", "price"], card_size: "small" });
  assertEquals([shape({ cover: "none" }), shape({ cover: "text" }), shape({ cover: ":text" }), shape({ cover: "link" })],
    [{ cover: ":none" }, { cover: ":text" }, { cover: ":text" }, { cover: "link" }]);
  assertEquals(shape({ cover: null, card_show: null, card_size: "medium" }, { cover: "photo", card_show: ["price"], card_size: "large", sort: [] }), { sort: [] });
  assertEquals(shape({}, { card_show: [] }), { card_show: [] });
  assertEquals(shape({ card_show: [] }), { card_show: [] });
  assertThrows(() => shape({ cover: "Price" }), HordError, "Price isn't one");
  assertThrows(() => shape({ cover: "Colour" }), HordError, "Unknown property");
  assertThrows(() => shape({ card_show: ["Image"] }), HordError, "cover instead");
  assertThrows(() => shape({ card_show: "price" }), HordError, "list of columns");
  assertThrows(() => shape({ card_size: "huge" }), HordError, "small, medium or large");
  assertEquals(dropFromView({ cover: ":text", card_show: ["text", "price"] }, "text"), { cover: ":text", card_show: ["price"] });
});
