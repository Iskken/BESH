import { ImageIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface Props {
  src: string | null;
  alt: string;
  className?: string;
  priority?: boolean;
}

/** Square product photo on a neutral tile; the tile doubles as the loading and no-photo state. */
export function ProductImage({ src, alt, className, priority = false }: Props) {
  return (
    <div className={cn("aspect-square overflow-hidden rounded-3xl bg-secondary", className)}>
      {src ? (
        <img
          src={src}
          alt={alt}
          width={1024}
          height={1024}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          draggable={false}
          className="size-full object-cover transition-transform duration-500 ease-fluid group-hover:scale-[1.03]"
        />
      ) : (
        <div className="flex size-full items-center justify-center text-muted-foreground">
          <ImageIcon className="size-8" strokeWidth={1.5} aria-hidden="true" />
          <span className="sr-only">No photo yet</span>
        </div>
      )}
    </div>
  );
}
