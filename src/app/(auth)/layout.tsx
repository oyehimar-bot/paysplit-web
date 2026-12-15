import type { ReactNode } from "react";
import Link from "next/link";
import { DashboardPreview } from "@/components/marketing/dashboard-preview";
import { LandingHeading } from "@/components/marketing/landing-heading";
import { HeroBackdrop, SiteHeader } from "@/components/marketing/site-header";
import { Card } from "@/components/ui/card";
import { XIcon } from "@/components/ui/icons";
import { AuthFlowProvider } from "@/features/auth/flow-context";

/** Figma auth pattern: a white modal-style card over the dimmed landing page. Real routes, no focus trap. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <AuthFlowProvider>
      <HeroBackdrop>
        <SiteHeader />
        <main className="relative flex flex-1 flex-col items-center justify-center gap-6 px-4 py-10">
          {/* The landing page behind the card: a picture only, out of reach for keyboard and assistive technology. */}
          <div aria-hidden="true" inert className="pointer-events-none absolute inset-0 hidden items-center overflow-hidden opacity-40 select-none md:flex">
            <div className="mx-auto flex w-full max-w-(--layout-content-max) items-center gap-12 px-8">
              <LandingHeading decorative className="lg:max-w-[13ch] lg:shrink-0 lg:text-5xl xl:text-6xl" />
              <DashboardPreview />
            </div>
          </div>
          <Card className="relative w-full max-w-(--auth-card-max) rounded-(--radius-xl) text-fg shadow-(--shadow-lg)">
            <Link
              href="/"
              aria-label="Close and go to the home page"
              className="absolute top-3 right-3 flex size-(--target-touch) items-center justify-center rounded-(--radius-full) text-fg-secondary hover:bg-hover hover:text-fg"
            >
              <XIcon width={20} height={20} />
            </Link>
            {children}
          </Card>
        </main>
      </HeroBackdrop>
    </AuthFlowProvider>
  );
}
