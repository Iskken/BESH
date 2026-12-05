import { fetchProductPage } from "./fetch";
import { hostOf } from "./store";

/**
 * Hungarian stores Lurk supports (WP10). Each one was checked on 5 Dec 2026: robots.txt allows us, the
 * product page loads for our polite bot, and it carries a structured price (JSON-LD, microdata or og).
 * Discovery only reads pages from these stores; other stores found on Google Shopping are listed as
 * unverified with the Google Shopping price labelled. Re-check them any time on /test.
 */
export interface SupportedStore {
  host: string;
  name: string;
  /** A real product page, used by the store check. */
  sample: string;
  /** Known limitation, shown on /test. */
  note?: string;
}

export const SUPPORTED_STORES: SupportedStore[] = [
  { host: "emag.hu", name: "eMAG", sample: "https://www.emag.hu/garmin-venu-3s-okosora-elefantcsont-kremarany-szilikon-szijjal-010-02785-04/pd/DWG4FYYBM" },
  { host: "pcx.hu", name: "PCX", sample: "https://www.pcx.hu/garmin-venu-3s-elefantcsont-kremarany-szilikon-szijjal-okosora-010-02785-04-596899" },
  { host: "ipon.hu", name: "iPon", sample: "https://ipon.hu/shop/termek/garmin-venu-3s-elefantcsont-kremarany-szilikon-szijjal/2226509", note: "Blocks requests from Vercel's servers (403); works locally." },
  { host: "notebook.hu", name: "Notebook.hu", sample: "https://www.notebook.hu/garmin-venu-3s-okosora-francia-szurke-kremarany-szilikon-szijjal-505365-363039" },
  { host: "aqua.hu", name: "Aqua", sample: "https://aqua.hu/okosorak-aktivitasmerok/garmin-venu-3-okosora-fekete-fekete-szilikon-szijjal-010-02784-01-t1397928" },
  { host: "konzolstudio.hu", name: "Konzol Stúdió", sample: "https://www.konzolstudio.hu/garmin-venu-3s-okosora-zsalya-zoldezust-010-02785-01" },
  { host: "bestbyte.hu", name: "BestByte", sample: "https://www.bestbyte.hu/outlet/garmin-venu-3s-szurke-szurke-kerettel-szilikon-szijjal-okosora-ujracsomagolt--p490965.html" },
  { host: "officedepot.hu", name: "Office Depot", sample: "https://www.officedepot.hu/outlet/garmin-venu-3s-szurke-szurke-kerettel-szilikon-szijjal-okosora-ujracsomagolt--p490965.html" },
  { host: "patronbolt.hu", name: "Patronbolt", sample: "https://www.patronbolt.hu/venu-3s-szurke-szurke-kerettel-szilikon-szijjal-p87091.html" },
  { host: "pepita.hu", name: "Pepita", sample: "https://pepita.hu/okosorak-c2317/garmin-venu-3s-szurke-szurke-kerettel-szilikon-szijjal-okosora-p22269511" },
  { host: "oaziscomputer.hu", name: "Oázis Computer", sample: "https://oaziscomputer.hu/termek/35169/garmin-venu-3---fekete-010-02784-01" },
  { host: "futobolt.hu", name: "Futóbolt", sample: "https://www.futobolt.hu/garmin-venu-3s-francia-szurke-kremarany-szilikon-szijjal-ed-010-02785-02" },
  // Added after an AirPods Pro search (5 Dec 2026): Apple / electronics specialists.
  { host: "oneclick.hu", name: "OneClick", sample: "https://www.oneclick.hu/termek/apple-airpods-pro-3-true-wireless-fulhallgato-headset-feher-11341052" },
  { host: "iphonemuhely.hu", name: "iPhone Műhely", sample: "https://webshop.iphonemuhely.hu/Apple-AirPods-Pro-3-MagSafe-toltotokkal-USB-C" },
  { host: "digitalko.hu", name: "Digitalko", sample: "https://www.digitalko.hu/fulhallgato/apple/airpods-pro-3-fulhallgato/" },
  { host: "bovito.hu", name: "Bovito", sample: "https://bovito.hu/termekek/apple-airpods-pro-3-usb-c-wireless-bluetooth-fulhallgato-es-magsafe-toltotok" },
  { host: "appleking.hu", name: "Appleking", sample: "https://www.appleking.hu/eredeti-apple-airpods-pro-3-vezetek-nelkuli-fulhallgato-magsafe-tokkal-usb-c-feher" },
  { host: "nyomtassolcson.hu", name: "NyomtassOlcsón", sample: "https://www.nyomtassolcson.hu/apple-airpods-pro-3-with-magsafe-case-usb-c-125723" },
  { host: "220volt.hu", name: "220volt", sample: "https://www.220volt.hu/Apple-Airpods-Pro-3-Magsafe-toltotokkal-USB-C-MFHP4ZMA" },
  { host: "kamerapro.hu", name: "KameraPro", sample: "https://www.kamerapro.hu/apple-airpods-pro-3-with-magsafe-charging-case-usb-c-white-eu-mfhp4" },
  { host: "firstphone.hu", name: "FirstPhone", sample: "https://firstphone.hu/shop/mfhp4zm-a-apple-airpods-pro-3-magsafe-mfhp4zm-a-13624" },
];

/** LIVE_STORES=all lets discovery try any store (for exploring); default is the supported list. */
const onlySupported = () => (process.env.LIVE_STORES ?? "supported") !== "all";

export function supportedStore(urlOrHost: string): SupportedStore | null {
  const host = (urlOrHost.includes("/") ? hostOf(urlOrHost) : urlOrHost).toLowerCase().replace(/^www\./, "");
  return SUPPORTED_STORES.find((s) => host === s.host || host.endsWith(`.${s.host}`)) ?? null;
}

/** Match a Google Shopping store label ("Pepita.hu", "KameraPro.HU", "eMAG") to a supported store. */
export function supportedStoreByName(label: string): SupportedStore | null {
  const l = label.toLowerCase().replace(/^www\./, "");
  return SUPPORTED_STORES.find((s) => l === s.host || l === s.name.toLowerCase() || l.startsWith(`${s.host.split(".")[0]}`)) ?? null;
}

/** Whether discovery should read this store's page. */
export function shouldFetchStore(url: string): boolean {
  return !onlySupported() || supportedStore(url) != null;
}

export interface StoreCheck {
  host: string;
  name: string;
  ok: boolean;
  price: number | null;
  via: string | null;
  error: string | null;
  ms: number;
  note?: string;
}

/** Read every supported store's sample page now (in parallel; one request per store). */
export async function checkStores(): Promise<StoreCheck[]> {
  return Promise.all(
    SUPPORTED_STORES.map(async (s) => {
      const t = Date.now();
      const r = await fetchProductPage(s.sample);
      const ok = r.ok && !r.notModified;
      return {
        host: s.host,
        name: s.name,
        ok,
        price: ok ? r.product.price : null,
        via: ok ? (r.product.extraction.price ?? null) : null,
        error: r.ok ? (r.notModified ? "not modified" : null) : `${r.reason}: ${r.detail}`,
        ms: Date.now() - t,
        note: s.note,
      };
    }),
  );
}
