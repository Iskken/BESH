import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { WishlistItem } from "@/lib/demo-data";
import { useStore } from "@/lib/store";
import { formatPrice } from "@/lib/wishlist";

import { GlassSheet } from "./GlassSheet";
import { field } from "./ui";

/** "Mark as purchased": asks what the user paid for the item (same basis as the saved price: no delivery). */
export function PurchaseDialog({
  item,
  onClose,
}: {
  item: WishlistItem | null;
  onClose: () => void;
}) {
  const { markPurchased } = useStore();
  const [paid, setPaid] = useState("");
  const [busy, setBusy] = useState(false);
  const currency = item?.currency ?? "HUF";
  useEffect(() => {
    if (item) setPaid(String(item.purchase?.paid ?? (item.price || "")));
  }, [item]);
  const amount = Number(paid);
  const valid = paid.trim() !== "" && Number.isInteger(amount) && amount >= 0;

  return (
    <GlassSheet
      open={item !== null}
      onOpenChange={(open) => !open && onClose()}
      title={item?.purchase ? "Edit what you paid" : "Mark as purchased"}
      {...(item ? { description: item.name } : {})}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!item || !valid || busy) return;
          setBusy(true);
          try {
            toast.success(await markPurchased(item.id, amount));
            onClose();
          } catch (err) {
            toast.error((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label htmlFor="paid" className="text-sm font-semibold">
          What did you pay? ({currency})
        </label>
        <input
          id="paid"
          autoFocus
          inputMode="numeric"
          value={paid}
          onChange={(e) => setPaid(e.target.value.replace(/[^\d]/g, ""))}
          className={`${field} mt-2 tabular-nums`}
        />
        <p className="mt-2 text-[13px] text-muted-foreground">
          The item’s price, without delivery
          {item?.priceWhenSaved
            ? `, so it compares with the ${formatPrice(item.priceWhenSaved, currency)} it cost when you saved it.`
            : ". This item had no price when you saved it, so it won’t count toward your savings."}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={!valid || busy}>
            {busy ? "Saving…" : item?.purchase ? "Save" : "Confirm purchase"}
          </Button>
        </div>
      </form>
    </GlassSheet>
  );
}
