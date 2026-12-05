import { describe, expect, it } from "vitest";
import { matchProducts, normalizeGtin, productKey, sameFamily } from "./identity";

// Titles and identifiers as they appear on real Hungarian store pages (see __fixtures__).
const konzolVenu3 = { title: "Garmin Venu 3 okosóra - Fekete (010-02784-01)", brand: null, model: null, gtin: "0753759314743", sku: "010-02784-01" };
const alzaVenu3 = { title: "Garmin Venu 3 fekete, fekete kerettel, szilikon szíjjal", brand: "Garmin", model: null, gtin: null };
const pcxVenu3Ed = { title: "VENU 3 BLACK WITH BLACK BEZEL LEATHER AND SILICONE BAND (ED) 010-02784-52", brand: "Garmin", model: null, gtin: null };
const emagVenu3s = { title: "Garmin Venu 3S Okosóra elefántcsont krémarany, szilikon szíjjal", brand: "Garmin", model: "010-02785-04", gtin: null, sku: "DWG4FYYBM" };
const notebookVenu3s = { title: "GARMIN Venu 3S okosóra francia szürke-krémarany, szilikon szíjjal (505365)", brand: "GARMIN", model: "505365", gtin: null, sku: "4413226" };

describe("normalizeGtin", () => {
  it("treats EAN-13 with a leading zero and UPC-A as the same", () => {
    expect(normalizeGtin("0753759314743")).toBe(normalizeGtin("753759314743"));
  });
  it("strips spaces and dashes; rejects junk", () => {
    expect(normalizeGtin(" 0753-7593-14743 ")).toBe("753759314743");
    expect(normalizeGtin("12")).toBeNull();
    expect(normalizeGtin(null)).toBeNull();
  });
});

describe("productKey", () => {
  it("reads the model family, colours and part numbers from structured fields", () => {
    expect(productKey(konzolVenu3)).toMatchObject({ brand: "garmin", family: "venu 3", colors: ["black"], partNumbers: ["010-02784-01"] });
    expect(productKey(emagVenu3s)).toMatchObject({ brand: "garmin", family: "venu 3s", colors: ["gold", "ivory"] });
    expect(productKey(notebookVenu3s).colors).toEqual(["gold", "gray"]);
  });
  it("reads case size", () => {
    expect(productKey({ title: "Garmin Forerunner 965 47 mm", brand: "Garmin", model: null, gtin: null }).sizeMm).toBe(47);
  });
});

describe("matchProducts", () => {
  it("GTIN match is exact", () => {
    expect(matchProducts(konzolVenu3, { ...alzaVenu3, gtin: "753759314743" })).toBe("gtin");
  });
  it("different GTINs are never the same product, even with the same title", () => {
    expect(matchProducts(konzolVenu3, { ...konzolVenu3, gtin: "0753759314750" })).toBeNull();
  });
  it("same brand + family + colour without GTIN is a likely match", () => {
    expect(matchProducts(konzolVenu3, alzaVenu3)).toBe("model_variant");
  });
  it("different manufacturer part numbers are different variants", () => {
    expect(matchProducts(konzolVenu3, pcxVenu3Ed)).toBeNull();
  });
  it("Venu 3 vs Venu 3S is a different model", () => {
    expect(matchProducts(alzaVenu3, emagVenu3s)).toBeNull();
  });
  it("same model in a different colour is a different variant", () => {
    expect(matchProducts(emagVenu3s, notebookVenu3s)).toBeNull();
  });
  it("42 mm vs 46 mm is never exact without a GTIN match", () => {
    const a = { title: "Garmin Forerunner 265S 42 mm fekete", brand: "Garmin", model: null, gtin: null };
    const b = { title: "Garmin Forerunner 265S 46 mm fekete", brand: "Garmin", model: null, gtin: null };
    expect(matchProducts(a, b)).toBeNull();
    expect(matchProducts(a, { ...b, title: "Garmin Forerunner 265S 42mm fekete" })).toBe("model_variant");
  });
  it("the leather-band edition is a different variant (seen on notebook.hu)", () => {
    const leather = { title: "GARMIN Venu 3 okosóra fekete, bőr és szilikon szíjjal (505360)", brand: "GARMIN", model: "505360", gtin: null };
    expect(matchProducts(konzolVenu3, leather)).toBeNull();
    expect(matchProducts(alzaVenu3, leather)).toBeNull();
    expect(matchProducts(leather, { ...leather, title: "Garmin Venu 3 fekete, bőr szíjjal" })).toBe("model_variant");
  });
  it("a bundle is not the bare watch", () => {
    expect(matchProducts(alzaVenu3, { ...alzaVenu3, title: `${alzaVenu3.title} + mellkasi pánt csomag` })).toBeNull();
  });
  it("different brands never match", () => {
    expect(matchProducts(alzaVenu3, { ...alzaVenu3, brand: "Polar" })).toBeNull();
  });
});

describe("colours and generations", () => {
  it("an orchid watch isn't the same product as a blue one", () => {
    const amazon = { title: "Garmin Vivoactive 5 42mm GPS Fitness Smart Watch Orchid", brand: null, model: null, gtin: null };
    expect(matchProducts(amazon, { title: "Garmin Vívoactive 5 kék, szilikon szíjjal", brand: "Garmin", model: null, gtin: null })).toBeNull();
    expect(matchProducts(amazon, { title: "Garmin Vívoactive 5 orchidea, szilikon szíjjal", brand: "Garmin", model: null, gtin: null })).toBe("model_variant");
  });
  it("'(3. generáció)', '3rd Gen' and '(3. Gen)' all mean model 3", () => {
    const pro3 = { title: "Apple AirPods Pro 3", brand: "Apple", model: null, gtin: null };
    for (const t of ["Apple AirPods Pro fülhallgató (3. generáció), MagSafe", "Apple AirPods Pro 3rd Gen. with MagSafe", "Apple AirPods Pro (3. Gen), USB-C, fehér"]) {
      expect(productKey({ ...pro3, title: t }).family).toBe("airpods pro 3");
    }
    expect(matchProducts(pro3, { ...pro3, title: "Apple AirPods Pro (2. generáció)" })).toBeNull();
  });
});

describe("titles that don't start with the brand", () => {
  const appleking = { title: "Eredeti Apple AirPods Pro 3 vezeték nélküli fülhallgató MagSafe tokkal USB-C fehér", brand: "Apple", model: null, gtin: null };
  it("skips marketing words before the brand", () => {
    expect(productKey(appleking)).toMatchObject({ brand: "apple", family: "airpods pro 3" });
  });
  it("matches the same product listed plainly elsewhere; Pro 2 is a different model", () => {
    expect(matchProducts(appleking, { title: "Apple AirPods Pro 3 MagSafe töltőtokkal (USB-C)", brand: "Apple", model: null, gtin: null })).toBe("model_variant");
    expect(matchProducts(appleking, { title: "Apple AirPods Pro 2 USB-C", brand: "Apple", model: null, gtin: null })).toBeNull();
  });
});

describe("sameFamily", () => {
  it("Venu 3 and Venu 3S are related (alternatives), Polar isn't", () => {
    expect(sameFamily(alzaVenu3, emagVenu3s)).toBe(true);
    expect(sameFamily(alzaVenu3, { title: "Polar Ignite 3", brand: "Polar", model: null, gtin: null })).toBe(false);
  });
});
