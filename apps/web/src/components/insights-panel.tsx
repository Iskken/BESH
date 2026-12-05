/** Cross-mission insights (architecture §10). TODO(WP7): real insights. */
export function InsightsPanel() {
  return (
    <div className="rounded-xl border border-stone-200 bg-white p-4">
      <h2 className="font-semibold">Insights</h2>
      <p className="mt-1 text-sm text-stone-500">When two or more missions overlap, Lurk will suggest how to combine them here.</p>
    </div>
  );
}
