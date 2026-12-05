import { Camera, ChevronDown, Link2, PencilLine } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { WishlistItem } from "@/lib/demo-data";
import { useStore, type AddMode } from "@/lib/store";
import { cn } from "@/lib/utils";

import { GlassSheet } from "./GlassSheet";
import { ProductImage } from "./ProductImage";
import { field } from "./ui";

const MODES: { id: AddMode; label: string; icon: typeof Link2 }[] = [
  { id: "link", label: "Link", icon: Link2 },
  { id: "photo", label: "Photo", icon: Camera },
  { id: "describe", label: "Describe", icon: PencilLine },
];

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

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
  const { addOpen, addMode, closeAdd, addItem } = useStore();
  const [step, setStep] = useState<"input" | "details">("input");
  const [mode, setMode] = useState<AddMode>("link");
  const [link, setLink] = useState("");
  const [description, setDescription] = useState("");
  const [photo, setPhoto] = useState<{ name: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [note, setNote] = useState("");
  const [more, setMore] = useState(false);
  const [target, setTarget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [occasion, setOccasion] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!addOpen) return;
    setStep("input");
    setMode(addMode);
    setLink("");
    setDescription("");
    setPhoto(null);
    setError(null);
    setName("");
    setPrice("");
    setNote("");
    setMore(false);
    setTarget("");
    setDeadline("");
    setOccasion("");
  }, [addOpen, addMode]);

  function onPhoto(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("That file isn't a photo. Try a JPG or PNG.");
      return;
    }
    if (file.size > MAX_PHOTO_BYTES) {
      setError("That photo is over 10 MB. Try a smaller one.");
      return;
    }
    setError(null);
    setPhoto({ name: file.name, url: URL.createObjectURL(file) });
  }

  function onContinue(e: FormEvent) {
    e.preventDefault();
    if (mode === "link") {
      const url = parseLink(link);
      if (!url) {
        setError("That doesn't look like a link. Paste the full product address.");
        return;
      }
      setName(`Item from ${url.hostname.replace(/^www\./, "")}`);
    } else if (mode === "photo") {
      if (!photo) {
        setError("Add a photo first.");
        return;
      }
      setName("Item from your photo");
    } else {
      const text = description.trim();
      if (text.length < 2) {
        setError("Tell me a little about it first.");
        return;
      }
      setName(text.slice(0, 80));
    }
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
      brand: mode === "link" ? (parseLink(link)?.hostname.replace(/^www\./, "") ?? "") : "",
      url: mode === "link" ? (parseLink(link)?.toString() ?? null) : null,
      image: mode === "photo" && photo ? photo.url : null,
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
          ? "Paste a link, add a photo, or just describe it."
          : "Optional. A few words help me prioritize."
      }
    >
      {step === "input" ? (
        <form onSubmit={onContinue} noValidate>
          <div role="tablist" aria-label="How to add" className="flex rounded-full bg-secondary p-1">
            {MODES.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mode === id}
                onClick={() => {
                  setMode(id);
                  setError(null);
                }}
                className={cn(
                  "flex h-9 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full text-sm font-medium transition-colors",
                  mode === id ? "bg-surface text-foreground shadow-soft" : "text-muted-foreground",
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>

          <div className="mt-4">
            {mode === "link" ? (
              <>
                <label htmlFor="add-link" className="sr-only">
                  Product link
                </label>
                <input
                  id="add-link"
                  type="url"
                  inputMode="url"
                  autoFocus
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="Paste a product link"
                  className={field}
                />
              </>
            ) : null}
            {mode === "photo" ? (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  aria-label="Product photo"
                  onChange={(e) => onPhoto(e.target.files?.[0])}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-2xl bg-secondary/70 p-3 text-left transition-colors hover:bg-secondary"
                >
                  <ProductImage src={photo?.url ?? null} alt="" className="size-14 rounded-xl" />
                  <span className="min-w-0">
                    <span className="block truncate text-[15px] font-medium">
                      {photo ? photo.name : "Choose a photo"}
                    </span>
                    <span className="block text-[13px] text-muted-foreground">
                      {photo ? "Tap to change" : "A snap from a shop works too"}
                    </span>
                  </span>
                </button>
              </>
            ) : null}
            {mode === "describe" ? (
              <>
                <label htmlFor="add-describe" className="sr-only">
                  Describe the item
                </label>
                <textarea
                  id="add-describe"
                  autoFocus
                  rows={3}
                  maxLength={200}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="A warm scarf for winter, under 20 000 Ft"
                  className={field}
                />
              </>
            ) : null}
          </div>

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
              src={mode === "photo" && photo ? photo.url : null}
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
