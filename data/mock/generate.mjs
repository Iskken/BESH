// Generates data/mock/wishlists.json: mock agent input (wishlist items, alternatives,
// prices, intention comments) for four fictional users.
// Everything here is MOCK DATA. Prices are rough estimates in whole HUF, not read from
// any shop. URLs are shop search links, not product pages.
// Run: node data/mock/generate.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SEARCH = {
  eMAG: (q) => `https://www.emag.hu/search/${encodeURIComponent(q)}`,
  Alza: (q) => `https://www.alza.hu/search.htm?exps=${encodeURIComponent(q)}`,
  MediaMarkt: (q) => `https://www.mediamarkt.hu/hu/search.html?query=${encodeURIComponent(q)}`,
  Euronics: (q) => `https://www.euronics.hu/search?q=${encodeURIComponent(q)}`,
  Decathlon: (q) => `https://www.decathlon.hu/search?Ntt=${encodeURIComponent(q)}`,
  IKEA: (q) => `https://www.ikea.com/hu/hu/search/?q=${encodeURIComponent(q)}`,
  "Árukereső": (q) => `https://www.arukereso.hu/CategorySearch.php?st=${encodeURIComponent(q)}`,
};

// Product: [title, brand, model, category, retailer, price, shipping, inStock, condition?]
// price/shipping: integer HUF or null (unknown). shipping 0 = free.
const P = (title, brand, model, category, retailer, price, shipping, inStock = true, condition = "new") => ({
  title, brand, model, category, retailer, price, shipping, inStock, condition,
});
// Alternative: kind is "same_product" (identical model elsewhere) or "substitute" (different model).
const A = (kind, product, note) => ({ kind, product, note });

const users = [
  {
    id: "usr_anna",
    name: "Anna",
    persona: "Careful saver",
    about: "University student in Budapest on a tight monthly budget. Saves things and waits for a deal.",
    items: [
      {
        savedAt: "2026-11-02T18:40:00+01:00",
        comment: "My old earbuds died. I take the tram every day so I really need noise cancelling, but I don't want to spend more than 30k.",
        product: P("Soundcore Liberty 4 NC vezeték nélküli fülhallgató, fekete", "Anker Soundcore", "Liberty 4 NC", "headphones", "MediaMarkt", 32990, 0),
        alternatives: [
          A("same_product", P("Anker Soundcore Liberty 4 NC True Wireless, fekete", "Anker Soundcore", "Liberty 4 NC", "headphones", "eMAG", 28490, 1290), "Same model, cheaper even with shipping."),
          A("same_product", P("Soundcore Liberty 4 NC", "Anker Soundcore", "Liberty 4 NC", "headphones", "Alza", 29990, 0), "Same model, free pickup at AlzaBox."),
          A("substitute", P("Xiaomi Redmi Buds 6 Pro", "Xiaomi", "Redmi Buds 6 Pro", "headphones", "eMAG", 21990, 1290), "Has ANC, cheaper, weaker app support."),
          A("substitute", P("JBL Tune Flex 2", "JBL", "Tune Flex 2", "headphones", "MediaMarkt", 24990, 0), "Has ANC, open-fit style."),
        ],
      },
      {
        savedAt: "2026-10-20T21:15:00+02:00",
        comment: "For reading on the train instead of scrolling my phone. Waiting for Black Friday.",
        product: P("Amazon Kindle Paperwhite 16GB (2024) e-book olvasó", "Amazon", "Kindle Paperwhite 16GB 2024", "ereader", "Alza", 64990, 0),
        alternatives: [
          A("same_product", P("Kindle Paperwhite 2024 16GB, fekete", "Amazon", "Kindle Paperwhite 16GB 2024", "ereader", "eMAG", 61990, null), "Shipping cost not shown before checkout."),
          A("substitute", P("Amazon Kindle (2024) 16GB", "Amazon", "Kindle 16GB 2024", "ereader", "Alza", 44990, 0), "Smaller screen, not waterproof."),
          A("substitute", P("PocketBook Verse Pro", "PocketBook", "Verse Pro", "ereader", "MediaMarkt", 54990, 0), "Waterproof, reads more file formats."),
        ],
      },
      {
        savedAt: "2026-11-18T09:05:00+01:00",
        comment: "Need a warm winter jacket, mine is falling apart. Size M.",
        product: P("Columbia Puffect II férfi kabát, M", "Columbia", "Puffect II", "jacket", "Decathlon", 47990, 0),
        alternatives: [
          A("substitute", P("Quechua SH500 U-Warm téli túrakabát", "Quechua", "SH500 U-Warm", "jacket", "Decathlon", 27990, 0), "Decathlon's own brand, rated to -10 °C."),
          A("same_product", P("Columbia Puffect II Jacket", "Columbia", "Puffect II", "jacket", "Árukereső", 41500, 1990, false), "Cheapest listing on Árukereső, size M out of stock."),
        ],
      },
      {
        savedAt: "2026-09-30T14:22:00+02:00",
        comment: "desk lamp for studying at night",
        product: P("Xiaomi Mi LED Desk Lamp 1S asztali lámpa", "Xiaomi", "Mi LED Desk Lamp 1S", "lamp", "eMAG", 14990, 1290),
        alternatives: [
          A("same_product", P("Xiaomi Mi LED Desk Lamp 1S", "Xiaomi", "Mi LED Desk Lamp 1S", "lamp", "Alza", 13990, 0), "Same lamp, free shipping."),
          A("substitute", P("IKEA FORSÅ munkalámpa", "IKEA", "FORSÅ", "lamp", "IKEA", 7990, null), "Basic, no dimming. Bulb not included."),
        ],
      },
      {
        savedAt: "2026-11-25T19:48:00+01:00",
        comment: "Starting to run in spring. Not urgent at all.",
        product: P("Nike Pegasus 41 női futócipő", "Nike", "Pegasus 41", "shoes", "Árukereső", 49990, null),
        alternatives: [
          A("substitute", P("Kiprun KS900 Light női futócipő", "Kiprun", "KS900 Light", "shoes", "Decathlon", 29990, 0), "Good beginner shoe, half the price."),
          A("same_product", P("Nike Air Zoom Pegasus 41", "Nike", "Pegasus 41", "shoes", "eMAG", 44990, 1290), "Same model from a marketplace seller."),
        ],
      },
    ],
  },
  {
    id: "usr_bence",
    name: "Bence",
    persona: "Impulse buyer",
    about: "Software developer and gamer. Saves a lot when excited, buys fast, regrets sometimes.",
    items: [
      {
        savedAt: "2026-12-01T23:12:00+01:00",
        comment: "GTA 6 is out, I need a console NOW",
        product: P("Sony PlayStation 5 Slim Digital Edition 1TB", "Sony", "PS5 Slim Digital", "console", "MediaMarkt", 169990, 0),
        alternatives: [
          A("same_product", P("PlayStation 5 Slim Digital 1TB", "Sony", "PS5 Slim Digital", "console", "Alza", 164990, 0), "Same console."),
          A("same_product", P("Sony PS5 Slim Digital Edition", "Sony", "PS5 Slim Digital", "console", "eMAG", 159990, 0, true, "refurbished"), "Refurbished, 12 months warranty."),
          A("substitute", P("Sony PlayStation 5 Pro", "Sony", "PS5 Pro", "console", "MediaMarkt", 299990, 0), "Much more expensive. Better graphics."),
        ],
      },
      {
        savedAt: "2026-12-02T00:03:00+01:00",
        comment: "pro controller to go with the PS5",
        product: P("Sony DualSense Edge vezeték nélküli kontroller", "Sony", "DualSense Edge", "gamepad", "MediaMarkt", 84990, 0),
        alternatives: [
          A("same_product", P("DualSense Edge Wireless Controller", "Sony", "DualSense Edge", "gamepad", "eMAG", 79990, 0), "Same controller."),
          A("substitute", P("Sony DualSense vezeték nélküli kontroller", "Sony", "DualSense", "gamepad", "Alza", 26990, 0), "The standard controller. A PS5 already comes with one."),
        ],
      },
      {
        savedAt: "2026-11-10T13:30:00+01:00",
        comment: "My mouse double clicks. Want something light for FPS games.",
        product: P("Logitech G Pro X Superlight 2 vezeték nélküli egér, fekete", "Logitech", "G Pro X Superlight 2", "mouse", "Alza", 59990, 0),
        alternatives: [
          A("same_product", P("Logitech G PRO X SUPERLIGHT 2", "Logitech", "G Pro X Superlight 2", "mouse", "eMAG", 54990, 0), "Same mouse."),
          A("substitute", P("Razer DeathAdder V3 HyperSpeed", "Razer", "DeathAdder V3 HyperSpeed", "mouse", "Alza", 34990, 0), "Light, wireless, cheaper."),
          A("substitute", P("Logitech G305 Lightspeed", "Logitech", "G305", "mouse", "MediaMarkt", 13990, 0), "Budget wireless, heavier."),
        ],
      },
      {
        savedAt: "2026-11-28T22:41:00+01:00",
        comment: "27 inch 1440p monitor, 144Hz minimum",
        product: P("Samsung Odyssey G5 27\" QHD 165Hz gaming monitor", "Samsung", "Odyssey G5 LS27CG510", "monitor", "eMAG", 89990, 0),
        alternatives: [
          A("same_product", P("Samsung Odyssey G5 LS27CG510EUXEN", "Samsung", "Odyssey G5 LS27CG510", "monitor", "MediaMarkt", 94990, 0), "Same monitor, more expensive."),
          A("substitute", P("LG 27GR75Q-B UltraGear 27\" QHD 165Hz", "LG", "27GR75Q-B", "monitor", "Alza", 84990, 0), "IPS panel, same resolution and refresh rate."),
          A("substitute", P("AOC Q27G3XMN 27\" QHD 180Hz Mini-LED", "AOC", "Q27G3XMN", "monitor", "Árukereső", null, null), "Price not listed right now."),
        ],
      },
      {
        savedAt: "2026-11-15T20:00:00+01:00",
        comment: "looks cool",
        product: P("LEGO Technic 42171 Mercedes-AMG F1 W14 E Performance", "LEGO", "42171", "toy", "Alza", 74990, 0),
        alternatives: [
          A("same_product", P("LEGO Technic 42171 Mercedes-AMG F1 W14", "LEGO", "42171", "toy", "eMAG", 69990, 0), "Same set."),
        ],
      },
      {
        savedAt: "2026-12-03T01:20:00+01:00",
        comment: "maybe a switch too for traveling?",
        product: P("Nintendo Switch 2 konzol", "Nintendo", "Switch 2", "console", "MediaMarkt", 179990, 0),
        alternatives: [
          A("same_product", P("Nintendo Switch 2", "Nintendo", "Switch 2", "console", "Alza", 176990, 0), "Same console."),
          A("substitute", P("Nintendo Switch OLED", "Nintendo", "Switch OLED", "console", "eMAG", 119990, 0), "Previous generation, cheaper."),
        ],
      },
    ],
  },
  {
    id: "usr_dora",
    name: "Dóra",
    persona: "Big-purchase planner",
    about: "Moving into her first flat in February. Planning the appliances in one go with a fixed budget.",
    items: [
      {
        savedAt: "2026-11-05T10:10:00+01:00",
        comment: "Mosógép az új lakásba. Keskeny kell, max 45 cm mély, mert kicsi a fürdő.",
        product: P("Samsung WW80CGC04DAELE elöltöltős mosógép, 8 kg", "Samsung", "WW80CGC04DAELE", "washing_machine", "Euronics", 154990, 9990),
        alternatives: [
          A("same_product", P("Samsung WW80CGC04DAELE mosógép", "Samsung", "WW80CGC04DAELE", "washing_machine", "eMAG", 149990, 0), "Same machine, free delivery. 55 cm deep."),
          A("substitute", P("Whirlpool FFL 6238 W EE keskeny mosógép, 6 kg", "Whirlpool", "FFL 6238 W EE", "washing_machine", "MediaMarkt", 119990, 7990), "Slim, 43.5 cm deep, fits the stated limit."),
          A("substitute", P("Bosch WAN24063BY Serie 4 mosógép, 8 kg", "Bosch", "WAN24063BY", "washing_machine", "Alza", 169990, 0), "59 cm deep: too deep for the bathroom."),
        ],
      },
      {
        savedAt: "2026-11-06T19:30:00+01:00",
        comment: "Need a vacuum. Cordless would be nice.",
        product: P("Dyson V15 Detect Absolute akkumulátoros porszívó", "Dyson", "V15 Detect Absolute", "vacuum", "MediaMarkt", 279990, 0),
        alternatives: [
          A("same_product", P("Dyson V15 Detect Absolute", "Dyson", "V15 Detect Absolute", "vacuum", "Alza", 264990, 0), "Same vacuum."),
          A("substitute", P("Dyson V12 Detect Slim Absolute", "Dyson", "V12 Detect Slim", "vacuum", "eMAG", 189990, 0), "Lighter, smaller bin."),
          A("substitute", P("Xiaomi Vacuum Cleaner G20 Max", "Xiaomi", "G20 Max", "vacuum", "eMAG", 89990, 0), "Cordless, a third of the price."),
        ],
      },
      {
        savedAt: "2026-11-12T08:45:00+01:00",
        comment: "Robot vacuum so I never have to vacuum. Or should I just get the Dyson?",
        product: P("Roborock Q8 Max+ robotporszívó ürítőállomással", "Roborock", "Q8 Max+", "vacuum", "Alza", 159990, 0),
        alternatives: [
          A("substitute", P("Xiaomi Robot Vacuum X20+", "Xiaomi", "Robot Vacuum X20+", "vacuum", "eMAG", 139990, 0), "Also mops, self-emptying."),
          A("same_product", P("Roborock Q8 Max+ fekete", "Roborock", "Q8 Max+", "vacuum", "MediaMarkt", 169990, 0), "Same robot, more expensive."),
        ],
      },
      {
        savedAt: "2026-11-20T17:00:00+01:00",
        comment: "I drink 3 coffees a day, a proper bean to cup machine will pay for itself.",
        product: P("De'Longhi Magnifica S ECAM22.110.B automata kávéfőző", "De'Longhi", "ECAM22.110.B", "coffee_machine", "eMAG", 109990, 0),
        alternatives: [
          A("same_product", P("DeLonghi ECAM 22.110.B Magnifica S", "De'Longhi", "ECAM22.110.B", "coffee_machine", "MediaMarkt", 114990, 0), "Same machine."),
          A("substitute", P("Philips Series 2200 EP2220/10 LatteGo", "Philips", "EP2220/10", "coffee_machine", "Alza", 119990, 0), "Milk system included."),
          A("same_product", P("De'Longhi Magnifica S ECAM22.110.B", "De'Longhi", "ECAM22.110.B", "coffee_machine", "Árukereső", 94990, 2990, true, "refurbished"), "Open box, from a smaller shop."),
        ],
      },
      {
        savedAt: "2026-11-21T12:12:00+01:00",
        comment: "Air fryer, for two people",
        product: P("Philips Airfryer XXL HD9285/90 forrólevegős sütő", "Philips", "HD9285/90", "air_fryer", "MediaMarkt", 69990, 0),
        alternatives: [
          A("substitute", P("Philips Airfryer 3000 Series L HD9200/90", "Philips", "HD9200/90", "air_fryer", "eMAG", 27990, 0), "Smaller, plenty for two people."),
          A("substitute", P("Tefal Easy Fry Max EY245840", "Tefal", "EY245840", "air_fryer", "Alza", 29990, 0), "5 L basket."),
        ],
      },
      {
        savedAt: "2026-11-22T16:30:00+01:00",
        comment: "Kanapé a nappaliba, szürke, kihúzható legyen vendégeknek.",
        product: P("IKEA FRIHETEN sarok kanapéágy tárolóval, Skiftebo sötétszürke", "IKEA", "FRIHETEN", "sofa", "IKEA", 199990, 14990),
        alternatives: [
          A("substitute", P("IKEA HYLTARP 3 személyes kanapé", "IKEA", "HYLTARP", "sofa", "IKEA", 249990, 14990), "Not a sofa bed."),
          A("substitute", P("IKEA BALKARP kanapéágy, Vissle szürke", "IKEA", "BALKARP", "sofa", "IKEA", 69990, 14990), "Sofa bed, small and basic."),
        ],
      },
    ],
  },
  {
    id: "usr_gergo",
    name: "Gergő",
    persona: "Gift shopper",
    about: "Buying Christmas presents for the family. Deadline is 20 December.",
    items: [
      {
        savedAt: "2026-11-29T20:20:00+01:00",
        comment: "Karácsonyi ajándék apának, most kezdett futni. Dec 20-ig meg kell érkeznie.",
        product: P("Garmin Forerunner 265 futóóra, fekete", "Garmin", "Forerunner 265", "smartwatch", "MediaMarkt", 154990, 0),
        alternatives: [
          A("same_product", P("Garmin Forerunner 265 Black/Powder Gray", "Garmin", "Forerunner 265", "smartwatch", "eMAG", 139990, 0), "Same watch, delivery in 5 to 7 days."),
          A("substitute", P("Garmin Forerunner 165", "Garmin", "Forerunner 165", "smartwatch", "Alza", 84990, 0), "Entry model, fine for a new runner."),
          A("substitute", P("Coros Pace 3", "Coros", "Pace 3", "smartwatch", "Árukereső", 89990, null, false), "Out of stock until January."),
        ],
      },
      {
        savedAt: "2026-11-30T09:40:00+01:00",
        comment: "Gift for my brother, he keeps borrowing mine",
        product: P("Philips OneBlade Pro 360 QP6541/15 borotva", "Philips", "QP6541/15", "shaver", "eMAG", 24990, 0),
        alternatives: [
          A("same_product", P("Philips OneBlade 360 Pro QP6541/15", "Philips", "QP6541/15", "shaver", "Alza", 26990, 0), "Same shaver, a bit more expensive."),
          A("substitute", P("Philips OneBlade 360 QP2734/20", "Philips", "QP2734/20", "shaver", "MediaMarkt", 15990, 0), "Non-Pro version, shorter battery life."),
        ],
      },
      {
        savedAt: "2026-11-30T10:05:00+01:00",
        comment: "anyának, szereti a virágokat de mindig elhervadnak",
        product: P("LEGO Icons 10328 Rózsacsokor", "LEGO", "10328", "toy", "Alza", 22990, 0),
        alternatives: [
          A("same_product", P("LEGO Botanicals 10328 Bouquet of Roses", "LEGO", "10328", "toy", "eMAG", 19990, 1290), "Same set."),
          A("substitute", P("LEGO Botanicals 10368 Krizantém", "LEGO", "10368", "toy", "MediaMarkt", 8990, 0), "Smaller set."),
        ],
      },
      {
        savedAt: "2026-12-01T18:15:00+01:00",
        comment: "Speaker for my sister's dorm room",
        product: P("JBL Flip 6 hordozható Bluetooth hangszóró, kék", "JBL", "Flip 6", "speaker", "MediaMarkt", 39990, 0),
        alternatives: [
          A("same_product", P("JBL Flip 6 kék", "JBL", "Flip 6", "speaker", "eMAG", 34990, 0), "Same speaker."),
          A("substitute", P("JBL Flip 7", "JBL", "Flip 7", "speaker", "Alza", 49990, 0), "Newer model."),
          A("substitute", P("Anker Soundcore Motion 300", "Anker Soundcore", "Motion 300", "speaker", "Alza", 27990, 0), "Better sound for the price, less known brand."),
        ],
      },
      {
        savedAt: "2026-12-02T21:00:00+01:00",
        comment: "For grandpa, he does small repairs around the house, his hands hurt from manual screwdrivers",
        product: P("Bosch IXO 7 akkus csavarozó", "Bosch", "IXO 7", "screwdriver", "Euronics", 21990, 1990),
        alternatives: [
          A("same_product", P("Bosch IXO 7 Basic 06039E0020", "Bosch", "IXO 7", "screwdriver", "eMAG", 19490, 0), "Same screwdriver."),
          A("substitute", P("Xiaomi Mi 16-in-1 Electric Precision Screwdriver", "Xiaomi", "Mi 16-in-1", "screwdriver", "Alza", 14990, 0), "For electronics only, too weak for furniture."),
        ],
      },
    ],
  },
];

let n = 0;
const id = (p) => `${p}_${String(++n).padStart(3, "0")}`;
const withUrl = (p) => ({ ...p, url: SEARCH[p.retailer](`${p.brand} ${p.model}`), currency: "HUF" });

const out = {
  meta: {
    description: "Mock agent input: wishlist items with alternatives, prices and the user's intention comment.",
    mock: true,
    generatedBy: "data/mock/generate.mjs",
    currency: "HUF",
    notes: [
      "All products, prices and users are mock data for the hackathon demo.",
      "Prices are rough estimates in whole forints, not read from any shop. null means unknown, never 0.",
      "shipping: 0 = free, null = not shown before checkout.",
      "URLs are shop search links, not product pages.",
      "kind 'same_product' = identical model elsewhere; 'substitute' = a different model that may meet the need.",
    ],
  },
  users: users.map((u) => ({
    id: u.id,
    name: u.name,
    persona: u.persona,
    about: u.about,
    wishlist: u.items.map((it) => ({
      id: id("wish"),
      savedAt: it.savedAt,
      comment: it.comment,
      product: withUrl(it.product),
      alternatives: it.alternatives.map((a) => ({ id: id("alt"), kind: a.kind, note: a.note, product: withUrl(a.product) })),
    })),
  })),
};

const file = fileURLToPath(new URL("./wishlists.json", import.meta.url));
writeFileSync(file, JSON.stringify(out, null, 2) + "\n");
const items = out.users.reduce((s, u) => s + u.wishlist.length, 0);
const alts = out.users.reduce((s, u) => s + u.wishlist.reduce((t, w) => t + w.alternatives.length, 0), 0);
console.log(`wrote ${file}: ${out.users.length} users, ${items} items, ${alts} alternatives`);
