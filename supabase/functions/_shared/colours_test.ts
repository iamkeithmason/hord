import { assert, assertEquals } from "jsr:@std/assert@1";
import { colourOf, colourShare, paletteScore } from "./colours.ts";

const one = (hex: string) => [{ hex, share: 100 }];

Deno.test("each colour word holds the colours people call by it, and not its neighbours", () => {
  for (const [name, yes, no] of [
    ["yellow", ["#ffff14", "#f7d038", "#ffd700"], ["#ff8c1a", "#5c7a3a", "#fbfaf6"]],
    ["orange", ["#ff7a22", "#f28c28"], ["#ffff14", "#c0201f", "#8a5a3a"]],
    ["red", ["#c63d3c", "#b00d0e", "#6b0f24"], ["#ff8c1a", "#f4b6c2"]],
    ["pink", ["#f4b6c2", "#ff69b4"], ["#c0201f", "#6d3b6b"]],
    ["green", ["#1f5c3a", "#8fbc5a"], ["#1fa3a3", "#ffff14"]],
    ["teal", ["#1fa3a3", "#92c4c6"], ["#1f5c3a", "#2040c0"]],
    ["blue", ["#2040c0", "#7aa7e0"], ["#6d3b6b", "#1f5c3a"]],
    ["purple", ["#6d3b9b", "#b090d8"], ["#2040c0", "#c0201f"]],
    ["brown", ["#6b4a2f", "#8a5a3a"], ["#ff7a22", "#252020"]],
    ["black", ["#0c0c0c", "#1a1817"], ["#4d4846"]],
    ["white", ["#ffffff", "#fafafa"], ["#dad0c5"]],
    ["grey", ["#808080", "#c8c8c8"], ["#ffffff", "#0c0c0c"]],
    ["cream", ["#f5ecd7", "#efe6d8"], ["#ffffff", "#ffff14"]],
  ] as [string, string[], string[]][]) {
    for (const hex of yes) assertEquals(colourShare(name, one(hex)), 100, `${hex} is ${name}`);
    for (const hex of no) assertEquals(colourShare(name, one(hex)), 0, `${hex} isn't ${name}`);
  }
});

Deno.test("colour words are known in the forms people type; other words aren't colours", () => {
  assertEquals(["Yellow", "yellows", "gray", "turquoise", "garden", "constructor", ""].map(colourOf), ["yellow", "yellow", "grey", "teal", null, null, null]);
});

Deno.test("a picture needs every colour asked for, more than a speck of it", () => {
  const p = [{ hex: "#ffff14", share: 40 }, { hex: "#ff7a22", share: 30 }, { hex: "#2040c0", share: 2 }];
  assertEquals(paletteScore(["yellow"], p), 40);
  assertEquals(paletteScore(["yellow", "orange"], p), 30);
  assertEquals(paletteScore(["yellow", "blue"], p), 0);
  assert(paletteScore(["yellow"], null) === 0 && paletteScore(["yellow"], [{ hex: "nope", share: 90 }, null]) === 0);
});
