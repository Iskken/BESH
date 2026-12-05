import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canonicalizeUrl, htmlToRawPage, parseProduct } from "@lurk/shared";

/** Real Hungarian store pages for Garmin Venu 3 / 3S, saved 5 Dec 2026 (trimmed). */
const fixture = (name: string) => fs.readFileSync(path.join(__dirname, "__fixtures__", name), "utf8");
const parse = (html: string, url: string) => parseProduct(htmlToRawPage(html, url), canonicalizeUrl);

describe("shared product parser on real store pages", () => {
  it("eMAG (JSON-LD): price, currency, MPN, stock; no GTIN on the page", () => {
    const p = parse(fixture("page-www.emag.hu.html"), "https://www.emag.hu/garmin-venu-3s/pd/DWG4FYYBM?utm_source=google");
    expect(p).toMatchObject({
      title: "Garmin Venu 3S Okosóra elefántcsont krémarany, szilikon szíjjal",
      brand: "Garmin",
      model: "010-02785-04",
      gtin: null,
      price: 159990,
      currency: "HUF",
      availability: "in_stock",
    });
    expect(p.canonicalUrl).toBe("https://www.emag.hu/garmin-venu-3s-okosora-elefantcsont-kremarany-szilikon-szijjal-010-02785-04/pd/DWG4FYYBM");
    expect(p.extraction.price).toBe("json_ld");
  });

  it("notebook.hu (JSON-LD): missing shipping stays null, never 0", () => {
    const p = parse(fixture("page-www.notebook.hu.html"), "https://www.notebook.hu/x");
    expect(p.price).toBe(129900);
    expect(p.currency).toBe("HUF");
    expect(p.shipping).toBeNull();
  });

  it("Konzol Stúdió (microdata only): price, GTIN and SKU from itemprop tags", () => {
    const p = parse(fixture("page-www.konzolstudio.hu.html"), "https://www.konzolstudio.hu/x");
    expect(p).toMatchObject({ title: "Garmin Venu 3 okosóra - Fekete (010-02784-01)", price: 131990, currency: "HUF", gtin: "0753759314743", sku: "010-02784-01" });
    expect(p.extraction.price).toBe("microdata");
  });

  it("an anti-bot challenge page has no product data", () => {
    const p = parse(fixture("page-garmin.hu.html"), "https://garmin.hu/termek/venu-3/");
    expect(p.price).toBeNull();
    expect(p.gtin).toBeNull();
  });

  it("keeps a non-HUF currency so the caller can reject it", () => {
    const html = fixture("page-www.notebook.hu.html").replace(/"priceCurrency"\s*:\s*"HUF"/g, '"priceCurrency":"EUR"');
    const p = parse(html, "https://www.notebook.hu/x");
    expect(p.currency).toBe("EUR");
  });

  it("reads shipping only when the page states it; an explicit 0 means free", () => {
    const ld = (rate: unknown) =>
      `<script type="application/ld+json">${JSON.stringify({
        "@type": "Product",
        name: "Garmin Venu 3",
        offers: { "@type": "Offer", price: "134990", priceCurrency: "HUF", shippingDetails: rate === undefined ? undefined : { shippingRate: rate } },
      })}</script>`;
    expect(parse(ld(undefined), "https://shop.example/a").shipping).toBeNull();
    expect(parse(ld({ value: 1290, currency: "HUF" }), "https://shop.example/a").shipping).toBe(1290);
    expect(parse(ld({ value: "0", currency: "HUF" }), "https://shop.example/a").shipping).toBe(0);
    expect(parse(ld({ value: 5, currency: "EUR" }), "https://shop.example/a").shipping).toBeNull();
  });

  it("decodes entities in meta tags and finds the canonical link", () => {
    const raw = htmlToRawPage(
      `<html><head><title>X &amp; Y</title><link href="/p/1" rel="canonical"><meta content="Garmin &quot;Venu&quot;" property="og:title"></head><body><h1> Garmin  Venu </h1></body></html>`,
      "https://shop.example/p/1?utm_source=x",
    );
    expect(raw).toMatchObject({ documentTitle: "X & Y", canonical: "/p/1", h1: "Garmin Venu" });
    expect(raw.meta["og:title"]).toBe('Garmin "Venu"');
  });
});
