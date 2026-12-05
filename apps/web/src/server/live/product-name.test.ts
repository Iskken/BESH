import { describe, expect, it } from "vitest";
import { cleanTitle, nameFromUrl } from "./product-name";

describe("product names for pages we can't price", () => {
  it("reads the name from shop URLs", () => {
    expect(nameFromUrl("https://www.amazon.de/-/en/Garmin-Vivoactive-Fitness-Display-Analysis/dp/B0CG6LMQHH/ref=x")).toBe("Garmin Vivoactive Fitness Display Analysis");
    expect(nameFromUrl("https://www.alza.hu/garmin-venu-3-fekete-fekete-kerettel-szilikon-szijjal-d7897440.htm")).toBe("garmin venu 3 fekete fekete kerettel szilikon szijjal");
  });
  it("finds nothing in Facebook Marketplace item URLs", () => {
    expect(nameFromUrl("https://www.facebook.com/marketplace/item/1234567890123456/")).toBeNull();
  });
  it("strips shop suffixes and rejects generic titles", () => {
    expect(cleanTitle("Garmin vívoactive 5 Smartwatch : Amazon.de: Sport & Freizeit", "www.amazon.de")).toBe("Garmin vívoactive 5 Smartwatch");
    expect(cleanTitle("Garmin Venu 3S Okosóra elefántcsont - eMAG.hu", "www.emag.hu")).toBe("Garmin Venu 3S Okosóra elefántcsont");
    expect(cleanTitle("Facebook", "www.facebook.com")).toBeNull();
    expect(cleanTitle("Log in or sign up to view", "www.facebook.com")).not.toBeNull(); // long enough: caller still prefers the user's name
    expect(cleanTitle("Just a moment...", "garmin.hu")).toBeNull();
    expect(cleanTitle("Amazon", "www.amazon.de")).toBeNull();
    // Amazon's real <title>: the name comes first, features after " | ".
    expect(cleanTitle("Garmin Vivoactive 5 42mm GPS Fitness Smart Watch Orchid | AMOLED Display, Up to 11 Days Battery Life", "www.amazon.de")).toBe(
      "Garmin Vivoactive 5 42mm GPS Fitness Smart Watch Orchid",
    );
  });
});
