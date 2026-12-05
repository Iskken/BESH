import type { CaptureView } from "@lurk/shared";
import { Chip } from "./badges";

const AVAILABILITY = {
  in_stock: ["In stock", "green"],
  out_of_stock: ["Out of stock", "red"],
  preorder: ["Pre-order", "orange"],
  limited: ["Limited stock", "orange"],
} as const;

/** Facts the extension read from the product page when it was saved. Plain text; never sent to the LLM. */
export function ProductFacts({ c }: { c: CaptureView }) {
  const d = c.details ?? {};
  const facts: { label: string; value: string }[] = [];
  if (c.brand) facts.push({ label: "Brand", value: c.brand });
  if (c.model) facts.push({ label: "Model", value: c.model });
  if (d.color) facts.push({ label: "Colour", value: d.color });
  if (d.sku) facts.push({ label: "SKU", value: d.sku });
  if (c.gtin) facts.push({ label: "EAN", value: c.gtin });
  const avail = d.availability ? AVAILABILITY[d.availability] : null;
  if (!avail && d.rating == null && !d.category && facts.length === 0) return null;
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
        {avail && (
          <Chip tone={avail[1]} title="As shown on the shop page when you saved it">
            {avail[0]} when saved
          </Chip>
        )}
        {d.rating != null && (
          <Chip title="Shop rating, out of 5">
            ★ {d.rating.toFixed(1)}
            {d.reviewCount ? <span className="font-medium opacity-70">· {d.reviewCount} reviews</span> : null}
          </Chip>
        )}
        {d.category && <Chip>{d.category}</Chip>}
      </div>
      {facts.length > 0 && (
        <dl className="flex flex-wrap gap-x-5 gap-y-1 text-[13px]">
          {facts.map((f) => (
            <div key={f.label} className="flex gap-1.5">
              <dt className="muted">{f.label}</dt>
              <dd className="font-medium">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Description and extra photos from the shop page, collapsed by default. */
export function ProductAbout({ c }: { c: CaptureView }) {
  const d = c.details ?? {};
  const images = (d.images ?? []).filter((u) => u !== c.imageUrl).slice(0, 5);
  if (!d.description && images.length === 0) return null;
  return (
    <details className="group mt-4 border-t border-[var(--hairline)] pt-3">
      <summary className="cursor-pointer list-none text-[14px] font-medium text-[var(--blue)]">
        <span className="group-open:hidden">About this product</span>
        <span className="hidden group-open:inline">Hide details</span>
        <span className="muted font-normal"> · from the shop page</span>
      </summary>
      {d.description && <p className="mt-2 max-w-[72ch] text-[14px] leading-relaxed secondary">{d.description}</p>}
      {images.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto">
          {images.map((u) => (
            <a key={u} href={u} target="_blank" rel="noreferrer" className="shrink-0">
              <img src={u} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-16 w-16 rounded-[12px] bg-white object-contain p-1 shadow-[inset_0_0_0_1px_var(--glass-edge)]" />
            </a>
          ))}
        </div>
      )}
    </details>
  );
}
