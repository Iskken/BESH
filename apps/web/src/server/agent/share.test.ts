import { describe, expect, it } from "vitest";
import { findLink, parseProduct, textBesidesLink } from "./share";

describe("share to Lurk", () => {
  it("finds the link and the reason around it", () => {
    const t = "for my trip in January https://www.emag.hu/kabat/pd/D1?ref=x.";
    expect(findLink(t)).toBe("https://www.emag.hu/kabat/pd/D1?ref=x");
    expect(textBesidesLink(t)).toBe("for my trip in January");
    expect(findLink("no link here")).toBeNull();
  });
  it("reads JSON-LD product fields; keeps HUF prices only", () => {
    const html = `<html><head><title>Shop</title>
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Columbia Puffect II","brand":{"@type":"Brand","name":"Columbia"},
      "image":["https://img.test/a.jpg"],"offers":{"@type":"Offer","price":"47990","priceCurrency":"HUF"}}</script></head></html>`;
    expect(parseProduct(html, "https://www.decathlon.hu/p/1")).toEqual({
      url: "https://www.decathlon.hu/p/1", title: "Columbia Puffect II", readOk: true, brand: "Columbia", imageUrl: "https://img.test/a.jpg", price: 47990,
    });
    const eur = html.replace('"HUF"', '"EUR"');
    expect(parseProduct(eur, "https://x.test/p").price).toBeNull();
  });
  it("falls back to Open Graph, then to the site name", () => {
    const og = `<meta property="og:title" content="Garmin Forerunner 265 &amp; strap"><meta property="og:image" content="https://i.test/g.png">
      <meta property="product:price:amount" content="154 990"><meta property="product:price:currency" content="HUF">`;
    expect(parseProduct(og, "https://www.mediamarkt.hu/p")).toMatchObject({ title: "Garmin Forerunner 265 & strap", imageUrl: "https://i.test/g.png", price: 154990 });
    expect(parseProduct("", "https://www.alza.hu/x").title).toBe("Item from alza.hu");
    expect(parseProduct("<title>Attention Required! | Cloudflare</title>", "https://www.hasznaltauto.hu/x")).toMatchObject({ title: "Item from hasznaltauto.hu", readOk: false });
  });
});
