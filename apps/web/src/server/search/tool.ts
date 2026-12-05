import { toJsonSchema } from "../llm/json-schema";
import { searchProducts } from "./engine";
import { SearchSpec, type SearchSpecInput } from "./spec";

/**
 * The `search_products` tool for the agent (WP11). The agent chooses WHAT to look for and by which rules;
 * the results it gets back carry prices read from store pages by code. Its own text is post-checked as
 * everywhere else: it never states prices, it refers to results by id.
 */
export const searchProductsTool = {
  name: "search_products",
  description: [
    "Search Hungarian online stores for a product and its alternatives, with matching rules.",
    "You choose the Google queries (`queries`, 1–5): Hungarian shop wording works best; for the same product use its part number in quotes",
    "or brand + model + variant; for alternatives name SPECIFIC models (\"Sennheiser Momentum 4 fejhallgató\"), never generic categories.",
    "Add Google minus words to keep accessories out where it fits. `excludeWords`: title words that mean a wrong match for this product",
    "(accessories, spare parts); `productWords`: words naming this kind of product (other models must show one). Every result page is read by code.",
    "scope sets how far results may differ from the anchor: exact (same model and variant) < variant (any colour/size)",
    "< generation (older/newer model of the same line) < brand (other models, same brand) < category (any brand meeting `must`).",
    "Results include a closeness tier (decided by code from barcode/model/colour), requirement checks (yes = the product title states it,",
    "unknown otherwise) and price/stock/shipping read from the store's own page. Refer to results by id; never restate prices.",
  ].join(" "),
  input_schema: toJsonSchema(SearchSpec),
  async run(input: SearchSpecInput) {
    const r = await searchProducts(input);
    return {
      results: r.results.map((x, id) => ({ id: `r${id + 1}`, ...x })),
      searched: r.stats.searchQueries,
      dropped: r.stats.dropped,
    };
  },
};
