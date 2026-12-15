import type { SVGProps } from "react";
import { cn } from "@/lib/utils";

/** PaySplit mark from Figma: an octagon with a diagonal cut whose ends stick out. Decorative; pair with text or a label. */
export function LogoMark({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className={cn("size-8", className)}
      {...props}
    >
      <g fill="currentColor">
        <path d="M4 11.5 11.5 4H21l2.5 2.5-17 17L4 21Z" />
        <path d="M28 20.5 20.5 28H11l-2.5-2.5 17-17L28 11Z" />
      </g>
      <path d="M25.5 6.5 28 4M6.5 25.5 4 28" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" />
    </svg>
  );
}

/** Mark + wordmark, as in the Figma top bars. */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-heading text-base font-bold", className)}>
      <LogoMark className="size-7 text-brand" />
      Paysplit
    </span>
  );
}
