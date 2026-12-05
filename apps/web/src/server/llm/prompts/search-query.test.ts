import { describe, expect, it } from "vitest";
import { deterministicQuery } from "./search-query";

describe("deterministicQuery", () => {
  it("brand + model in the title's casing + the product's own category noun", () => {
    expect(deterministicQuery({ title: "Eredeti Apple AirPods Pro 3 vezeték nélküli fülhallgató MagSafe tokkal", brand: "Apple", model: null, category: null })).toBe("Apple AirPods Pro 3 fülhallgató");
    expect(deterministicQuery({ title: "Garmin Venu 3S okosóra elefántcsont krémarany", brand: "Garmin", model: null, category: null })).toBe("Garmin Venu 3S okosóra");
  });
  it("a watch whose title has no category word gets 'okosóra' from the page's category", () => {
    expect(deterministicQuery({ title: "Garmin Venu 3 fekete, fekete kerettel", brand: "Garmin", model: null, category: "Okosóra, aktivitásmérő" })).toBe("Garmin Venu 3 okosóra");
    expect(deterministicQuery({ title: "Garmin Venu 3 fekete, fekete kerettel", brand: "Garmin", model: null, category: null })).toBe("Garmin Venu 3");
  });
});
