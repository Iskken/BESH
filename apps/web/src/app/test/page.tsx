import { SearchUI } from "./search-ui";

export const dynamic = "force-dynamic";

/** Product search test page (WP11): paste a link, choose how flexible the search is, see verified offers. */
export default function TestPage() {
  return (
    <main className="mx-auto max-w-[860px] space-y-6">
      <h1 className="text-[28px] font-bold tracking-[-0.02em]">Find alternatives</h1>
      <SearchUI />
    </main>
  );
}
