import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "rounded-(--card-radius) border border-(--card-border) bg-(--card-bg) p-(--card-padding) shadow-(--card-shadow) sm:p-(--card-padding-lg)",
        className,
      )}
      {...props}
    />
  );
}
