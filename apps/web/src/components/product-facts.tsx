import type { CaptureView } from "@lurk/shared";

const AVAILABILITY = {
  in_stock: "In stock",
  out_of_stock: "Out of stock",
  preorder: "Pre-order",
  limited: "Limited stock",
} as const;

/** Facts the extension read from the product page when it was saved, as one line. Plain text; never sent to the LLM. */
export function ProductFacts({ c }: { c: CaptureView }) {
  const d = c.details ?? {};
  const parts: React.ReactNode[] = [];
  if (d.availability)
    parts.push(
      <span key="a" className={d.availability === "in_stock" ? "text-[var(--moss)]" : "text-[var(--rust)]"} title="As shown on the shop page when you saved it">
        {AVAILABILITY[d.availability]} when saved
      </span>,
    );
  if (d.rating != null) parts.push(<span key="r">Rated {d.rating.toFixed(1)}/5{d.reviewCount ? ` by ${d.reviewCount}` : ""}</span>);
  if (d.category) parts.push(<span key="c">{d.category}</span>);
  if (c.brand) parts.push(<span key="b">{c.brand}{c.model ? ` ${c.model}` : ""}</span>);
  if (d.color) parts.push(<span key="col">{d.color}</span>);
  if (d.sku) parts.push(<span key="s">SKU {d.sku}</span>);
  if (parts.length === 0) return null;
  return (
    <p className="mt-1 text-[14px] muted">
      {parts.map((p, i) => (
        <span key={i}>
          {i > 0 && " · "}
          {p}
        </span>
      ))}
    </p>
  );
}

/** Description and extra photos from the shop page, collapsed by default. */
export function ProductAbout({ c }: { c: CaptureView }) {
  const d = c.details ?? {};
  const images = (d.images ?? []).filter((u) => u !== c.imageUrl).slice(0, 5);
  if (!d.description && images.length === 0) return null;
  return (
    <details className="group mt-3">
      <summary className="act cursor-pointer list-none text-[14px]">
        <span className="group-open:hidden">From the shop page</span>
        <span className="hidden group-open:inline">Hide shop description</span>
      </summary>
      {d.description && <p className="mt-2 max-w-[68ch] text-[14px] leading-relaxed secondary">{d.description}</p>}
      {images.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto">
          {images.map((u) => (
            <a key={u} href={u} target="_blank" rel="noreferrer" className="shrink-0">
              <img src={u} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-14 w-14 rounded-[8px] border border-[var(--line)] bg-white object-contain p-1" />
            </a>
          ))}
        </div>
      )}
    </details>
  );
}
