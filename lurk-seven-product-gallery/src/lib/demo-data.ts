// Demonstration data only. Swap `demoItems` for the real backend's wishlist response:
// the `WishlistItem` shape is the contract the screens read.
import bag from "@/assets/bag.jpg.asset.json";
import camera from "@/assets/camera.jpg.asset.json";
import coat from "@/assets/coat.jpg.asset.json";
import espresso from "@/assets/espresso.jpg.asset.json";
import headphonesAlt from "@/assets/headphones-alt.jpg.asset.json";
import headphones from "@/assets/headphones.jpg.asset.json";
import lamp from "@/assets/lamp.jpg.asset.json";
import sneakersAlt from "@/assets/sneakers-alt.jpg.asset.json";
import sneakers from "@/assets/sneakers.jpg.asset.json";
import watch from "@/assets/watch.jpg.asset.json";

export type StatusKind = "deal" | "watching" | "deadline" | "later" | "alternative" | "saved";

export interface Offer {
  retailer: string;
  price: number;
  delivery: string;
  availability: string;
}

export interface Alternative {
  name: string;
  brand: string;
  image: string;
  price: number;
  why: string;
}

export interface WishlistItem {
  id: string;
  name: string;
  brand: string;
  image: string | null;
  /** Current best-known price. */
  price: number;
  /** Price when the item was saved. */
  savedPrice: number;
  note: string;
  status: StatusKind;
  priority: boolean;
  /** ISO date (YYYY-MM-DD). */
  deadline?: string;
  occasion?: string;
  targetPrice?: number;
  timing: string;
  recommendation: { title: string; reasoning: string };
  offers: Offer[];
  alternatives: Alternative[];
  /** Oldest to newest. */
  history: number[];
}

const offers = (best: number, list: number): Offer[] => [
  { retailer: "Northwind", price: best, delivery: "Free delivery", availability: "In stock" },
  {
    retailer: "Atlas Store",
    price: Math.round((best + list) / 2 + 9),
    delivery: "€4.90 delivery",
    availability: "In stock",
  },
  { retailer: "Maison & Co", price: list, delivery: "Free delivery", availability: "2–3 weeks" },
];

export const demoItems: WishlistItem[] = [
  {
    id: "aria-headphones",
    name: "Aria Over-Ear Headphones",
    brand: "Sonora",
    image: headphones.url,
    price: 269,
    savedPrice: 349,
    note: "For the long train rides.",
    status: "deal",
    priority: true,
    timing: "Now looks good",
    recommendation: {
      title: "Same thing. Better price.",
      reasoning:
        "It's €80 below what you saved it at, and the lowest it has been in the last twelve weeks.",
    },
    offers: offers(269, 349),
    alternatives: [
      {
        name: "Halo Wireless",
        brand: "Kumo",
        image: headphonesAlt.url,
        price: 189,
        why: "Similar sound and battery life, a little less padding.",
      },
    ],
    history: [349, 349, 339, 349, 329, 329, 319, 329, 299, 289, 279, 269],
  },
  {
    id: "dome-lamp",
    name: "Dome Table Lamp",
    brand: "Studio Ora",
    image: lamp.url,
    price: 220,
    savedPrice: 220,
    note: "Gift for Maya. She loved it in the shop.",
    status: "deadline",
    priority: true,
    deadline: "2026-12-18",
    occasion: "Maya's birthday",
    timing: "Order by December 14 to be safe",
    recommendation: {
      title: "Let's get that gift sorted.",
      reasoning:
        "The price has been steady for months, so waiting won't help. Delivery takes a few days.",
    },
    offers: offers(220, 235),
    alternatives: [],
    history: [220, 220, 225, 220, 220, 220, 220, 220, 220, 220, 220, 220],
  },
  {
    id: "court-sneakers",
    name: "Court Low Sneakers",
    brand: "Nord",
    image: sneakers.url,
    price: 180,
    savedPrice: 180,
    note: "My old pair is done.",
    status: "alternative",
    priority: false,
    timing: "No rush",
    recommendation: {
      title: "Found something you might love.",
      reasoning:
        "A very similar pair costs €85 less. Still love the original? I'll keep an eye on it.",
    },
    offers: offers(180, 195),
    alternatives: [
      {
        name: "Canvas Low",
        brand: "Field",
        image: sneakersAlt.url,
        price: 95,
        why: "Same clean shape in canvas with a gum sole.",
      },
    ],
    history: [180, 180, 180, 189, 180, 180, 180, 180, 185, 180, 180, 180],
  },
  {
    id: "weekender-bag",
    name: "Leather Weekender",
    brand: "Corvin",
    image: bag.url,
    price: 310,
    savedPrice: 310,
    note: "For the Lisbon trip.",
    status: "deadline",
    priority: false,
    deadline: "2027-02-10",
    occasion: "Lisbon trip",
    timing: "Worth the wait until January",
    recommendation: {
      title: "Worth the wait.",
      reasoning: "You have until February 10. There's time to see whether January brings it down.",
    },
    offers: offers(310, 329),
    alternatives: [],
    history: [329, 329, 319, 329, 329, 310, 310, 319, 310, 310, 310, 310],
  },
  {
    id: "piccolo-espresso",
    name: "Piccolo Espresso Machine",
    brand: "Brava",
    image: espresso.url,
    price: 479,
    savedPrice: 549,
    note: "Better mornings.",
    status: "deal",
    priority: false,
    targetPrice: 450,
    timing: "Close to your target",
    recommendation: {
      title: "Getting close.",
      reasoning: "It's €70 lower than when you saved it and €29 above the price you're hoping for.",
    },
    offers: offers(479, 549),
    alternatives: [],
    history: [549, 549, 549, 529, 549, 519, 519, 499, 499, 489, 479, 479],
  },
  {
    id: "wool-overcoat",
    name: "Wool Overcoat",
    brand: "Alder",
    image: coat.url,
    price: 420,
    savedPrice: 420,
    note: "Something I'll wear for years.",
    status: "watching",
    priority: false,
    timing: "No rush. I'll keep watching.",
    recommendation: {
      title: "No rush. I'll keep watching.",
      reasoning: "The price hasn't moved since you saved it. Nothing to act on yet.",
    },
    offers: offers(420, 420),
    alternatives: [],
    history: [420, 420, 420, 420, 420, 420, 420, 420, 420, 420, 420, 420],
  },
  {
    id: "x-compact-camera",
    name: "X-Compact Camera",
    brand: "Lumen",
    image: camera.url,
    price: 1299,
    savedPrice: 1299,
    note: "Just something I love.",
    status: "watching",
    priority: false,
    targetPrice: 1100,
    timing: "Waiting for your target price",
    recommendation: {
      title: "Still love it? Let's find the best deal.",
      reasoning: "It rarely drops, so I'm watching for €1,100 or lower like you asked.",
    },
    offers: offers(1299, 1349),
    alternatives: [],
    history: [1349, 1349, 1299, 1349, 1349, 1299, 1299, 1299, 1349, 1299, 1299, 1299],
  },
  {
    id: "pace-watch",
    name: "Pace Sports Watch",
    brand: "Vero",
    image: watch.url,
    price: 279,
    savedPrice: 279,
    note: "Maybe when I start running again.",
    status: "later",
    priority: false,
    timing: "Saved for later",
    recommendation: {
      title: "Parked for now.",
      reasoning: "You saved this for later, so I won't nudge you about it.",
    },
    offers: offers(279, 299),
    alternatives: [],
    history: [299, 299, 289, 299, 279, 279, 289, 279, 279, 279, 279, 279],
  },
];

export interface Profile {
  name: string;
  email: string;
  monthlyBudget: number | null;
  country: string;
  currency: string;
  preferences: string[];
  retailers: string[];
  notifications: { deals: boolean; deadlines: boolean; weekly: boolean };
}

export const demoProfile: Profile = {
  name: "Alex Demo",
  email: "alex@example.com",
  monthlyBudget: 300,
  country: "Germany",
  currency: "EUR",
  preferences: ["Free returns", "Buy to last"],
  retailers: ["Northwind", "Atlas Store"],
  notifications: { deals: true, deadlines: true, weekly: false },
};
