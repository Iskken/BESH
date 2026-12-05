import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import type { WishlistItem } from "@/lib/demo-data";

import { GlassSheet } from "./GlassSheet";
import { field } from "./ui";

interface Props {
  item: WishlistItem | null;
  onClose: () => void;
  onSave: (note: string) => void;
}

export function NoteDialog({ item, onClose, onSave }: Props) {
  const [note, setNote] = useState("");
  useEffect(() => {
    if (item) setNote(item.note);
  }, [item]);

  return (
    <GlassSheet
      open={item !== null}
      onOpenChange={(open) => !open && onClose()}
      title="What made you want this?"
      {...(item ? { description: item.name } : {})}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(note.trim());
        }}
      >
        <label htmlFor="note-edit" className="sr-only">
          Your note
        </label>
        <textarea
          id="note-edit"
          autoFocus
          rows={3}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="A gift for someone, something I need, or just something I love..."
          className={field}
        />
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save note</Button>
        </div>
      </form>
    </GlassSheet>
  );
}
