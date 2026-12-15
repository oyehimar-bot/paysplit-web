import type { ReactNode } from "react";
import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { buttonVariants } from "@/components/ui/button";
import { ArrowRightIcon } from "@/components/ui/icons";
import { cn } from "@/lib/utils";

/** Dark marketing top bar from Figma: logo left, Log in + Get Started right. */
export function SiteHeader() {
  return (
    <header className="mx-auto flex w-full max-w-(--layout-content-max) items-center justify-between gap-2 px-4 py-5 sm:px-8">
      <Link href="/" aria-label="PaySplit home" className="rounded-(--radius-sm) text-(--hero-fg) no-underline hover:text-(--hero-fg)">
        <Logo />
      </Link>
      <nav aria-label="Account" className="flex items-center gap-1 sm:gap-4">
        <Link
          href="/login"
          className={cn(
            buttonVariants({ variant: "ghost", size: "sm" }),
            "px-2 text-(--hero-fg) no-underline sm:px-(--button-padding-x) hover:bg-transparent hover:text-(--hero-fg) hover:underline",
          )}
        >
          Log in <ArrowRightIcon className="hidden sm:block" />
        </Link>
        <Link href="/signup" className={cn(buttonVariants({ size: "sm" }), "px-3 no-underline hover:text-on-brand sm:h-(--button-height-md) sm:px-(--button-padding-x) sm:text-base")}>
          Get Started <ArrowRightIcon className="hidden sm:block" />
        </Link>
      </nav>
    </header>
  );
}

/** Full-bleed dark backdrop with the soft brand glow used behind the landing page and auth modals. */
export function HeroBackdrop({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate flex min-h-full flex-1 flex-col overflow-hidden bg-(--hero-bg) bg-(image:--hero-bg-image) text-(--hero-fg)">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_70%_60%_at_10%_100%,var(--hero-glow),transparent_70%),radial-gradient(ellipse_50%_45%_at_70%_45%,color-mix(in_oklab,var(--hero-glow)_45%,transparent),transparent_70%)]"
      />
      {children}
    </div>
  );
}
