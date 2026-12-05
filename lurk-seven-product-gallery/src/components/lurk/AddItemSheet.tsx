import { ChevronDown } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { WishlistItem } from "@/lib/demo-data";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

import { GlassSheet } from "./GlassSheet";
import { ProductImage } from "./ProductImage";
import { field } from "./ui";

function parseLink(raw: string): URL | null {
  const value = raw.trim();
  if (!value || /\s/.test(value)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    return url.hostname.includes(".") ? url : null;
  } catch {
    return null;
  }
}

export function AddItemSheet() {
  const { addOpen, closeAdd, addItem } = useStore();
  const [step, setStep] = useState<"input" | "details">("input");
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [more, setMore] = useState(false);
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [occasion, setOccasion] = useState("");

  useEffect(() => {
    if (!addOpen) return;
    setStep("input");
    setLink("");
    setError(null);
    setName("");
    setPrice("");
    setNote("");
    setMore(false);
    setTarget("");
    setDeadline("");
    setOccasion("");
  }, [addOpen]);

  function onContinue(e: FormEvent) {
    e.preventDefault();
    const url = parseLink(link);
    if (!url) {
      setError("That doesn't look like a link. Paste the full product address.");
      return;
    }
    setName(`Item from ${url.hostname.replace(/^www\./, "")}`);
    setError(null);
    setStep("details");
  }

  function onSave(e: FormEvent) {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError("Give it a name so you can find it later.");
      return;
    }
    const amount = price.trim() === "" ? 0 : Number(price);
    const targetAmount = target.trim() === "" ? null : Number(target);
    if (!Number.isFinite(amount) || amount < 0 || (targetAmount !== null && !(targetAmount >= 0))) {
      setError("Prices need to be numbers, like 120.");
      return;
    }
    const item: WishlistItem = {
      id: `saved-${Date.now()}`,
      name: cleanName,
      brand: parseLink(link)?.hostname.replace(/^www\./, "") ?? "",
      url: parseLink(link)?.toString() ?? null,
      image: null,
      price: amount,
      savedPrice: amount,
      note: note.trim(),
      status: deadline ? "deadline" : "saved",
      priority: false,
      timing: "Not tracked yet",
      recommendation: { title: "Saved.", reasoning: "Your agent is sorting it into your list now." },
      offers: [],
      alternatives: [],
      history: [],
      ...(deadline ? { deadline } : {}),
      ...(occasion.trim() ? { occasion: occasion.trim() } : {}),
      ...(targetAmount !== null ? { targetPrice: targetAmount } : {}),
    };
    addItem(item);
    closeAdd();
    toast.success("Saved to your wishlist.");
  }

  return (
    <GlassSheet
      open={addOpen}
      onOpenChange={(open) => !open && closeAdd()}
      title={step === "input" ? "Add item" : "What made you want this?"}
      description={
        step === "input"
          ? "Paste a product link to save it to your wishlist."
          : "Optional. A few words help me prioritize."
      }
    >
      {step === "input" ? (
        <form onSubmit={onContinue} noValidate>
          <label htmlFor="add-link" className="mb-2 block text-sm font-medium">
            Paste a product link
          </label>
          <input
            id="add-link"
            type="url"
            inputMode="url"
            autoFocus
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="https://shop.com/product"
            className={field}
          />

          {error ? (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <Button type="submit" size="lg" className="mt-5 w-full">
            Continue
          </Button>
        </form>
      ) : (
        <form onSubmit={onSave} noValidate>
          <div className="flex items-center gap-3 rounded-2xl bg-surface p-2.5">
            <ProductImage
              src={null}
              alt=""
              className="size-16 rounded-xl"
            />
            <div className="grid min-w-0 flex-1 gap-1.5">
              <label htmlFor="add-name" className="sr-only">
                Name
              </label>
              <input
                id="add-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg bg-transparent px-1 text-[15px] font-semibold"
              />
              <label htmlFor="add-price" className="sr-only">
                Price in forints (optional)
              </label>
              <input
                id="add-price"
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="Price in Ft (optional)"
                className="w-full rounded-lg bg-transparent px-1 text-sm text-muted-foreground placeholder:text-muted-foreground"
              />
            </div>
          </div>
          <p className="mt-2 px-1 text-[12px] text-muted-foreground">
            Product recognition isn't connected yet, so this is saved as you entered it.
          </p>

          <label htmlFor="add-note" className="sr-only">
            What made you want this?
          </label>
          <textarea
            id="add-note"
            autoFocus
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="A gift for someone, something I need, or just something I love..."
            className={cn(field, "mt-4")}
          />

          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore((v) => !v)}
            className="mt-3 flex cursor-pointer items-center gap-1 rounded-full px-1 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            More options
            <ChevronDown
              className={cn("size-4 transition-transform duration-200", more && "rotate-180")}
              aria-hidden="true"
            />
          </button>
          {more ? (
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <label className="grid gap-1 text-[13px] font-medium text-muted-foreground">
                Target price (Ft)
                <input
                  inputMode="decimal"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                  placeholder="100"
                  className={field}
                />
              </label>
              <label className="grid gap-1 text-[13px] font-medium text-muted-foreground">
                Buy before
                <input
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className={field}
                />
              </label>
              <label className="col-span-2 grid gap-1 text-[13px] font-medium text-muted-foreground">
                Occasion
                <input
                  value={occasion}
                  onChange={(e) => setOccasion(e.target.value)}
                  placeholder="Birthday, trip, new flat..."
                  className={field}
                />
              </label>
            </div>
          ) : null}

          {error ? (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <div className="mt-5 flex gap-2">
            <Button
              type="button"
              variant="secondary"
              size="lg"
              onClick={() => {
                setError(null);
                setStep("input");
              }}
            >
              Back
            </Button>
            <Button type="submit" size="lg" variant="brand" className="flex-1">
              Save to wishlist
            </Button>
          </div>
        </form>
      )}
    </GlassSheet>
  );
}
