import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Figma's landing line. The auth pages show it behind the card, where it is decoration. */
export function LandingHeading({ decorative = false, className, ...props }: ComponentProps<"h1"> & { decorative?: boolean }) {
  const Tag = decorative ? "p" : "h1";
  return (
    <Tag {...props} className={cn("max-w-[16ch] text-4xl leading-[1.05] font-medium text-(--hero-fg) sm:text-6xl", className)}>
      We automate salary partitions that ignite financial clarity.
    </Tag>
  );
}
