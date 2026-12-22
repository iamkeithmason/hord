import { assertEquals, assertNotEquals, assertThrows } from "jsr:@std/assert@1";
import { cleanBooks, markRef, markRow, markTitle, matchBook } from "./kindle.ts";
import type { PropDef } from "./model.ts";

const shelf = [
  { id: "1", title: "The Lamp: A Novel of the Marsh", author: "A. B. Fenwick", source: "Physical (owned)" },
  { id: "2", title: "The Lamp", author: "Orla Reed", source: "Kindle (owned)" },
  { id: "3", title: "Collected Letters: Volume 1", author: "Orla Reed" },
  { id: "4", title: "Tides", author: "Jon Marsh", source: "Physical (owned)" },
  { id: "5", title: "Tides", author: "Jon Marsh", source: "Kindle (owned)" },
];

Deno.test("a book matches by title and author, never across authors or volumes", () => {
  assertEquals(matchBook({ title: "The Lamp (Marsh Quartet Book 1)", author: "A.B. Fenwick" }, shelf)?.id, "1");
  assertEquals(matchBook({ title: "The Lamp", author: "Orla Reed and Sam Poe" }, shelf)?.id, "2");
  assertEquals(matchBook({ title: "Collected Letters: Volume 2", author: "Orla Reed" }, shelf), null);
  assertEquals(matchBook({ title: "Collected Letters: Volume 1", author: "Reed, Orla" }, shelf)?.id, "3");
  assertEquals(matchBook({ title: "The Lamp", author: "Someone Else" }, shelf), null);
  assertEquals(matchBook({ title: "Tides", author: "Jon Marsh" }, shelf)?.id, "5"); // the Kindle copy first
});

Deno.test("a highlight keeps its key when it grows, and two at one place differ", () => {
  const a = markRef("B01", { loc: 120, text: "What is kept is loved, and what is loved" });
  assertEquals(a, markRef("B01", { loc: 120, text: "What is kept is loved, and what is loved is kept again.", note: "new" }));
  assertNotEquals(a, markRef("B01", { loc: 120, text: "Another line here" }));
  assertNotEquals(a, markRef("B02", { loc: 120, text: "What is kept is loved, and what is loved" }));
  assertNotEquals(markRef("B01", { loc: 9, note: "one" }), markRef("B01", { loc: 9, note: "two" }));
});

Deno.test("a row takes only the columns and options the table has", () => {
  const schema: PropDef[] = [
    { key: "title", name: "Quote", type: "title" }, { key: "author", name: "Author", type: "text" },
    { key: "origin", name: "Origin", type: "select", options: [{ name: "Kindle" }] }, { key: "loc", name: "Location", type: "number" },
    { key: "colour", name: "Colour", type: "select", options: [{ name: "Yellow" }] },
  ];
  const row = markRow(schema, { asin: "B01", title: "T", author: "A", marks: [] }, { loc: 5, colour: "pink", text: "x", note: "n" }, null);
  assertEquals(row.props, { author: "A", origin: "Kindle", loc: 5 });
  assertEquals(row.body, "x");
});

Deno.test("long highlights get a short title; empty ones and bad books are turned away", () => {
  const t = markTitle({ text: "word ".repeat(100) });
  assertEquals(t.length <= 200 && t.endsWith("word…"), true);
  assertEquals(cleanBooks([{ asin: "B1", title: "T", marks: [{ loc: 1 }, { loc: 2, text: " a " }] }])[0].marks.length, 1);
  assertThrows(() => cleanBooks([{ asin: "../x", title: "T" }]));
  assertThrows(() => cleanBooks([]));
});
