import { assertEquals } from "jsr:@std/assert@1";
import { cardImage, cardText, excerpt, leadWithQuote, mentionTitle, namesIn, parseShelf, pickShelves, sharedNames } from "./shelves.ts";

Deno.test("excerpt keeps link words and drops marks", () => {
  assertEquals(excerpt("## Heading\n\nSee [the gate](/r/x) and **this**."), "See the gate and this.");
  assertEquals(excerpt("one two three four five", 12), "one two…");
  // List items stay apart, and a cut never ends on a separator (critic round 2, 19 Dec).
  assertEquals(excerpt("A calm page.\n\n- One point\n- Another point\n\n> A quote"), "A calm page. · One point · Another point · A quote");
  assertEquals(excerpt("Bring:\n1. Rope\n2. Tea"), "Bring: Rope · Tea");
  assertEquals(excerpt("- [ ] Ring Sam\n- [x] Pay"), "Ring Sam · Pay");
  assertEquals(excerpt("- alpha beta\n- gamma", 13), "alpha beta…");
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

// HORD-74
const SHARED = 'I thought of you when I read this quote from "Balthasar Hubmaier and the Clarity of Scripture: A Critical Reformation Issue" by Graeme R. Chatfield, Diarmaid MacCulloch -';

Deno.test("leadWithQuote drops Kindle's share line, title and body", () => {
  assertEquals(leadWithQuote(`${SHARED} "“The origins of Anabaptism…`), "“The origins of Anabaptism…");
  assertEquals(leadWithQuote(`${SHARED}\n\n"“The origins of Anabaptism lie here.”"`), "“The origins of Anabaptism lie here.”");
  assertEquals(leadWithQuote("A plain title - with a dash"), "A plain title - with a dash");
});

Deno.test("cardText leads with the quote and drops an excerpt that repeats the title", () => {
  const c = cardText(`${SHARED} "“The origins of Anabaptism…`, `${SHARED}\n\n"“The origins of Anabaptism lie in Zurich.”"`);
  assertEquals(c, { title: "“The origins of Anabaptism…", excerpt: "" });
  assertEquals(cardText("Plan the garden", "Dig the beds first.").excerpt, "Dig the beds first.");
  assertEquals(cardText("Plan", "Plan the beds").excerpt, "Plan the beds"); // too short to call a repeat
});

Deno.test("sharedNames with span needs more than one table", () => {
  const one = [1, 2, 3].map((i) => ({ id: String(i), text: "Balthasar Hubmaier wrote", group: "quotes" }));
  assertEquals(sharedNames(one, 3, [], 2), []);
  const two = [...one, { id: "4", text: "on Balthasar Hubmaier", group: null }];
  assertEquals(sharedNames(two, 3, [], 2).map((s) => s.name), ["Balthasar Hubmaier"]);
});

Deno.test("pickShelves merges shelves sharing more than half their rows", () => {
  const got = pickShelves([
    { name: "Balthasar Hubmaier", ids: ["1", "2", "3", "4"] },
    { name: "Critical Reformation", ids: ["1", "2", "3"] },
    { name: "Mil Beluir", ids: ["7", "8", "9"] },
  ]);
  assertEquals(got.map((s) => s.names), [["Balthasar Hubmaier", "Critical Reformation"], ["Mil Beluir"]]);
  assertEquals(mentionTitle(got[0].names), "Pages that mention Balthasar Hubmaier and Critical Reformation");
});

Deno.test("cardImage: a row's picture column first, then the first picture in the text", () => {
  const schema = [{ key: "link", type: "url" }, { key: "image", type: "image" }];
  assertEquals(cardImage("![x](https://a.test/b.jpg)", { image: "https://shop.test/p.jpg" }, schema), "https://shop.test/p.jpg");
  assertEquals(cardImage("Some words\n\n![A hoard](https://a.test/b.jpg)", {}, schema), "https://a.test/b.jpg");
  assertEquals(cardImage("No pictures here", { link: "https://shop.test/p" }, schema), null);
  assertEquals(cardImage("![x](http://insecure.test/a.jpg)", null, null), null);
});
