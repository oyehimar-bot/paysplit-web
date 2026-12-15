import type { ReactNode } from "react";
import { AppHeader } from "@/components/app/app-header";
import { BottomNav } from "@/components/app/bottom-nav";
import { AuthGuard } from "@/lib/auth/auth-guard";

/** Every route in (app) is private: rendered only behind the client AuthGuard, under the top nav (desktop) / bottom nav (mobile). */
export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      {/* SC 2.4.1: skip the header and nav. */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-(--z-toast) focus:rounded-(--radius-md) focus:bg-(--color-bg-surface) focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-fg focus:shadow-(--focus-ring)"
      >
        Skip to content
      </a>
      <AppHeader />
      <main
        id="main"
        tabIndex={-1}
        className="flex flex-1 flex-col outline-none pb-[calc(var(--layout-bottomnav-height)+env(safe-area-inset-bottom))] lg:pb-0"
      >
        {children}
      </main>
      <BottomNav />
    </AuthGuard>
  );
}
