import { DashboardPreview } from "@/components/marketing/dashboard-preview";
import { LandingHeading } from "@/components/marketing/landing-heading";
import { HeroBackdrop, SiteHeader } from "@/components/marketing/site-header";

export default function Home() {
  return (
    <HeroBackdrop>
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-(--layout-content-max) flex-1 items-center gap-12 px-4 py-16 sm:px-8">
        <LandingHeading className="lg:max-w-[13ch] lg:shrink-0 lg:text-5xl xl:text-6xl" />
        <DashboardPreview />
      </main>
    </HeroBackdrop>
  );
}
