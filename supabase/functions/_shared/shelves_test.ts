import { assertEquals } from "jsr:@std/assert@1";
import { excerpt, namesIn, parseShelf, sharedNames } from "./shelves.ts";

Deno.test("excerpt keeps link words and drops marks", () => {
  assertEquals(excerpt("## Heading\n\nSee [the gate](/r/x) and **this**."), "See the gate and this.");
  assertEquals(excerpt("one two three four five", 12), "one two…");
});

Deno.test("namesIn finds runs of capitalised words, not sentence openers", () => {
  assertEquals(namesIn("Mil Beluir spoke. The Late Entidhes came to Arehalm."), ["Mil Beluir", "Late Entidhes"]);
  assertEquals(namesIn("The Ford was cold."), []);
  assertEquals(namesIn("Lurûn Chronicle and Lurûn Chronicle again"), ["Lurûn Chronicle"]);
});

Deno.test("sharedNames counts texts, skips kept or hidden names", () => {
  const texts = [
    { id: "1", text: "Mil Beluir at the gate" }, { id: "2", text: "Mil Beluir again" }, { id: "3", text: "and Mil Beluir" },
    { id: "4", text: "Red Hill once" }, { id: "5", text: "Red Hill twice" },
  ];
  assertEquals(sharedNames(texts), [{ name: "Mil Beluir", ids: ["1", "2", "3"] }]);
  assertEquals(sharedNames(texts, 2).map((s) => s.name), ["Mil Beluir", "Red Hill"]);
  assertEquals(sharedNames(texts, 2, ["mil beluir"]).map((s) => s.name), ["Red Hill"]);
});

Deno.test("parseShelf", () => {
  assertEquals(parseShelf("pinned"), { kind: "pinned" });
  assertEquals(parseShelf("mentions:Mil Beluir"), { kind: "mentions", name: "Mil Beluir" });
  assertEquals(parseShelf("nope"), null);
});
