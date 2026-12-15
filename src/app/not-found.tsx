import type { Metadata } from "next";
import Link from "next/link";
import { HeroBackdrop, SiteHeader } from "@/components/marketing/site-header";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <HeroBackdrop>
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-(--layout-content-max) flex-1 flex-col justify-center gap-6 px-4 py-16 sm:px-8">
        <h1 className="text-4xl font-medium text-(--hero-fg) sm:text-5xl">We can&apos;t find that page</h1>
        <p className="max-w-xl text-lg text-(--hero-fg-muted)">The link may be old, or the address may have a typo.</p>
        <Link href="/" className={cn(buttonVariants({ size: "lg" }), "self-start no-underline hover:text-on-brand")}>
          Go to the home page
        </Link>
      </main>
    </HeroBackdrop>
  );
}
