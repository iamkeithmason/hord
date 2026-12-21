import { assertEquals } from "jsr:@std/assert@1";
import { amazonAsin, imageFromHtml, isbnIn, linkAndImageKeys, notOneItem, priceFromHtml } from "./linkimage.ts";

Deno.test("og:image, either attribute order, made absolute", () => {
  assertEquals(imageFromHtml(`<meta content="//cdn.shop.com/a.jpg?v=1&amp;w=800" property="og:image">`, "https://shop.com/products/x"),
    "https://cdn.shop.com/a.jpg?v=1&w=800");
  assertEquals(imageFromHtml(`<meta property='og:image' content='/img/b.png'>`, "https://shop.com/p/1"), "https://shop.com/img/b.png");
});

Deno.test("a product's JSON-LD picture comes before og:image", () => {
  const html = `<meta property="og:image" content="https://shop.com/banner.jpg">
  <script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Product","image":["https://shop.com/item.jpg"]}]}</script>`;
  assertEquals(imageFromHtml(html, "https://shop.com/p"), "https://shop.com/item.jpg");
});

Deno.test("twitter:image and Amazon's main image as fallbacks; logos skipped", () => {
  assertEquals(imageFromHtml(`<meta name="twitter:image" content="https://x.com/t.jpg">`, "https://x.com"), "https://x.com/t.jpg");
  assertEquals(imageFromHtml(`<meta property="og:image" content="https://x.com/logo.png"><img id="landingImage" data-old-hires="https://m.media-amazon.com/images/I/91.jpg" src="s">`, "https://www.amazon.co.uk/dp/B0"),
    "https://m.media-amazon.com/images/I/91.jpg");
  assertEquals(imageFromHtml(`<html>nothing</html>`, "https://x.com"), null);
});

Deno.test("search, category and home pages aren't one item", () => {
  assertEquals(notOneItem("https://ffern.co/") !== null, true);
  assertEquals(notOneItem("https://www.amazon.co.uk/ogx-hair-shampoo/s?k=ogx+hair+shampoo") !== null, true);
  assertEquals(notOneItem("https://www.earlofeast.com/collections/candles") !== null, true);
  assertEquals(notOneItem("https://www.thewhitecompany.com/uk/search?text=fireside") !== null, true);
  assertEquals(notOneItem("https://bosie.co/products/blue-mogganer?variant=5"), null);
  assertEquals(notOneItem("https://homebarnshop.co.uk/collections/all/products/x"), null);
});

Deno.test("Amazon ASINs from product links", () => {
  assertEquals(amazonAsin("https://www.amazon.co.uk/Atomic-Habits-Proven-Build-Break/dp/1847941834"), "1847941834");
  assertEquals(amazonAsin("https://www.amazon.co.uk/dp/0008261407"), "0008261407");
  assertEquals(amazonAsin("https://www.amazon.co.uk/15-Minute/dp/B0FH1V4VSZ/"), "B0FH1V4VSZ");
  assertEquals(amazonAsin("https://www.ebay.co.uk/itm/146371895425"), null);
});

Deno.test("the first link and image columns", () => {
  assertEquals(linkAndImageKeys([{ key: "title", type: "title" }, { key: "link", type: "url" }, { key: "image", type: "image" }]), { link: "link", image: "image" });
  assertEquals(linkAndImageKeys([{ key: "link", type: "url" }]), null);
});

Deno.test("a page naming itself as its picture is passed over", () => {
  const page = "https://oldspeakbookshop.co.uk/products/Tolkien-p764169137";
  assertEquals(imageFromHtml(`<meta property="og:image" content="${page}"><meta name="twitter:image" content="https://cdn.x.net/t.jpg">`, page), "https://cdn.x.net/t.jpg");
  assertEquals(imageFromHtml(`<meta property="og:image" content="${page}">`, page), null);
});

Deno.test("ISBN-13s in bookshop links", () => {
  assertEquals(isbnIn("https://www.wordery.com/book/every-moment-holy-volume-iii/douglas-kaine-mckelvey/9781951872168"), "9781951872168");
  assertEquals(isbnIn("https://www.ospreypublishing.com/uk/stargrave-acceptable-losses-9781472875587/"), "9781472875587");
  assertEquals(isbnIn("https://www.ebay.co.uk/itm/146371895425"), null);
});

Deno.test("priceFromHtml reads JSON-LD offers, meta tags and Amazon's buy box", () => {
  assertEquals(priceFromHtml(`<script type="application/ld+json">{"@type":"Product","name":"Lantern","offers":{"@type":"Offer","price":"24.50","priceCurrency":"GBP"}}</script>`), 24.5);
  assertEquals(priceFromHtml(`<meta property="product:price:amount" content="1,299.00">`), 1299);
  assertEquals(priceFromHtml(`<span itemprop="price" content="12,99"></span>`), 12.99);
  assertEquals(priceFromHtml(`<div id="corePrice_feature_div"><span class="a-price"><span class="a-offscreen">£89.00</span></span></div>`), 89);
  assertEquals(priceFromHtml(`{"priceAmount":34.99,"currencySymbol":"£"}`), 34.99);
  assertEquals(priceFromHtml(`<p>No price here</p>`), null);
});
