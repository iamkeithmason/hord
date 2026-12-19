// HORD-105: the formula language, tried on the five formulas Keith's Notion uses and on what a mistake looks like.
import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { evalFormula, formulaProps, parseFormula, renameInFormula, type Value } from "./formula.ts";

const run = (src: string, row: Record<string, Value>) =>
  evalFormula(parseFormula(src), (n) => { const k = Object.keys(row).find((x) => x.toLowerCase() === n.toLowerCase()); return k ? row[k] : null; });

Deno.test("Lurûn Timeline: Auto-Year adds the anchor's year (a rollup) and the distance", () => {
  assertEquals(run('prop("Anchor Year")+prop("Anchor Distance")', { "Anchor Year": 128, "Anchor Distance": 12 }), 140);
  assertEquals(run('prop("Anchor Year")+prop("Anchor Distance")', { "Anchor Distance": 12 }), null);
});

Deno.test("Lurûn Timeline: Start Moon and Tide", () => {
  assertEquals(run('mod((prop("Year") - 1) * 12, 36) + 1', { Year: 1 }), 1);
  assertEquals(run('mod((prop("Year") - 1) * 12, 36) + 1', { Year: 2 }), 13);
  assertEquals(run('mod((prop("Year") - 1) * 12, 36) + 1', { Year: 4 }), 1);
  assertEquals(run('prop("Year")/ 64 + 1', { Year: 128 }), 3);
  assertEquals(run('floor(prop("Year")/ 64) + 1', { Year: 100 }), 2);
});

Deno.test("Lurûn Lexicon: the Harunas letter check", () => {
  const f = `if(
    length(replaceAll(lower(prop("Root Language (Tharûnas)")), "[-ptkbdgfhsþrlnmnaeoiuâêîôû ]", "")) == 0,
    "✅ Pass",
    "❌ Fail: Invalid Letters → " + replaceAll(lower(prop("Root Language (Tharûnas)")), "[ptkbdgfhsþrlnmnaeoiuâêîôû/ ]", "")
  )`;
  assertEquals(run(f, { "Root Language (Tharûnas)": "Antor" }), "✅ Pass");
  assertEquals(run(f, { "Root Language (Tharûnas)": "Zwyx" }), "❌ Fail: Invalid Letters → zwyx");
});

Deno.test("Stromata Print Prospects: the score is the sum of four", () => {
  assertEquals(run('prop("Demand") + prop("Gap") + prop("Reach") + prop("Ease")', { Demand: 4, Gap: 3, Reach: 5, Ease: 2 }), 14);
});

Deno.test("text joins, comparisons, lists and if", () => {
  assertEquals(run('prop("A") + " of " + prop("B")', { A: "Year", B: 3 }), "Year of 3");
  assertEquals(run('if(prop("Status") == "done", "Kept", "Open")', { Status: "Done" }), "Kept");
  assertEquals(run('length(prop("Tags"))', { Tags: ["a", "b"] }), 2);
  assertEquals(run('contains(prop("Tags"), "B")', { Tags: ["a", "b"] }), true);
  assertEquals(run('ifs(prop("N") > 10, "big", prop("N") > 5, "mid", "small")', { N: 7 }), "mid");
  assertEquals(run('round(10 / 3, 2)', {}), 3.33);
  assertEquals(run('1 / 0', {}), null);
  assertEquals(run('prop("A") and not(prop("B"))', { A: true, B: false }), true);
});

Deno.test("mistakes are said plainly", () => {
  assertThrows(() => parseFormula(""), Error, "needs a formula");
  assertThrows(() => parseFormula('prop("A" +'), Error);
  assertThrows(() => parseFormula("Year + 1"), Error, 'prop("Year")');
  assertThrows(() => parseFormula("sqrtx(2)"), Error, "doesn't know");
  assertThrows(() => parseFormula("if(1, 2)"), Error, "takes 3");
  assertEquals(run('replaceAll("abc", "[", "")', {}), null); // a bad pattern gives nothing, not an error
});

Deno.test("formulas list and follow the columns they read", () => {
  assertEquals(formulaProps('prop("Year") + prop("Gap") * prop("Year")'), ["Year", "Gap"]);
  assertEquals(renameInFormula('prop("year") + prop("Yearly")', "Year", "Annus"), 'prop("Annus") + prop("Yearly")');
});
