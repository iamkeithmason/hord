import { assertEquals } from "jsr:@std/assert@1";
import { coverY, fetchPicture, hopperPicture, pictureAddress, pictureId, picturesIn, pictureType, searchWords } from "./pictures.ts";

Deno.test("a record's pictures: image columns, then the text, each once", () => {
  const schema = [{ key: "image", type: "image" }, { key: "link", type: "url" }];
  const body = 'A ![view](https://a.test/x.png "Title") and ![](https://a.test/b_(1).jpg)\n\n<img alt="y" src="https://a.test/c.gif?a=1&amp;b=2">\n\n![again](https://a.test/x.png) [not](https://a.test/d.png) ![data](data:image/png;base64,AA)';
  assertEquals(picturesIn(body, { image: "https://shop.test/p.jpg", link: "https://shop.test/p" }, schema),
    ["https://shop.test/p.jpg", "https://a.test/x.png", "https://a.test/b_(1).jpg", "https://a.test/c.gif?a=1&b=2"]);
  assertEquals(picturesIn("no pictures", null, null), []);
});

Deno.test("an address has one spelling, and only web addresses count", async () => {
  assertEquals(pictureAddress(" https://A.test/x y.png "), "https://a.test/x%20y.png");
  assertEquals(pictureAddress("ftp://a.test/x.png"), null);
  assertEquals(pictureAddress(null), null);
  assertEquals((await pictureId("https://a.test/x.png")).length, 64);
});

Deno.test("a picture kept in Hopper is found by its id alone, and shares its copy with the covers", async () => {
  const id = "0a1b2c3d-1111-4222-8333-444455556666";
  assertEquals(picturesIn(`A ![helm](hopper:${id.toUpperCase()}) and ![again](hopper:${id}) ![no](hopper:../x) ![no](hopper:123)`), [`hopper:${id}`]);
  assertEquals(hopperPicture(`hopper:${id}`), id);
  assertEquals([hopperPicture("https://a.test/x.png"), hopperPicture(`hopper:${id}/../x`), pictureAddress("hopper:")], [null, null, null]);
  assertEquals(await pictureId(pictureAddress(` hopper:${id} `)!), await pictureId(`hopper:${id}`));
});

Deno.test("a file is known by its first bytes, not its label", () => {
  const b = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  assertEquals(pictureType(b("\xff\xd8\xff\xe0")), "image/jpeg");
  assertEquals(pictureType(b("\x89PNG\r\n")), "image/png");
  assertEquals(pictureType(b("RIFF0000WEBPVP8 ")), "image/webp");
  assertEquals(pictureType(b("\0\0\0\x20ftypavif\0\0\0\0avifmif1")), "image/avif");
  assertEquals(pictureType(b("<!doctype html><html>")), null);
  assertEquals(pictureType(b("<svg xmlns='http://www.w3.org/2000/svg'>")), null);
  assertEquals(pictureType(new Uint8Array()), null);
});

Deno.test("a fetch keeps a picture and says why not otherwise", async () => {
  const real = globalThis.fetch;
  const png = new Uint8Array(400); png.set([0x89, 0x50, 0x4e, 0x47]);
  const answer = (body: BodyInit, status = 200) => { globalThis.fetch = () => Promise.resolve(new Response(body, { status })); };
  try {
    answer(png); assertEquals(((await fetchPicture("https://a.test/x")) as any).type, "image/png");
    answer("gone", 404); assertEquals(await fetchPicture("https://a.test/x"), { reason: "the site refused it (404)" });
    answer("<html>"); assertEquals(await fetchPicture("https://a.test/x"), { reason: "the address doesn't give a picture" });
    answer(new Uint8Array(6 * 1024 * 1024)); assertEquals(await fetchPicture("https://a.test/x"), { reason: "it is over 5 MB" });
    answer("GIF89a tiny"); assertEquals(await fetchPicture("https://a.test/x"), { reason: "the site gave a blank picture" });
    globalThis.fetch = () => Promise.reject(new TypeError("dns")); assertEquals(await fetchPicture("https://a.test/x"), { reason: "the site couldn't be reached" });
  } finally { globalThis.fetch = real; }
});

Deno.test("a cover sits between the picture's top and foot, and in the middle when nobody says", () => {
  assertEquals([0, 33.4, 100, -5, 400].map(coverY), [0, 33, 100, 0, 100]);
  assertEquals([undefined, null, "20", NaN].map(coverY), [50, 50, 50, 50]);
});

Deno.test("a search matches its words as written", () => {
  assertEquals(searchWords("  green   tiles "), ["%green%", "%tiles%"]);
  assertEquals(searchWords("50%_\\"), ["%50\\%\\_\\\\%"]);
  assertEquals(searchWords(undefined), []);
});
