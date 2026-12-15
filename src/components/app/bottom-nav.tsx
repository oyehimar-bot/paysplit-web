"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { isActive, NAV_ITEMS } from "./nav-items";

/** Mobile bottom tab bar, hidden at lg where the top nav shows the same tabs. */
export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-(--z-sticky) border-t border-(--bottomnav-border) bg-(--bottomnav-bg) pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="mx-auto grid h-(--layout-bottomnav-height) max-w-(--layout-content-narrow) grid-cols-4">
        {NAV_ITEMS.map(({ href, label, Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href} className="flex">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative flex flex-1 flex-col items-center justify-center gap-1 text-(length:--bottomnav-label-size) no-underline",
                  active ? "font-semibold text-(--bottomnav-fg-active)" : "text-(--bottomnav-fg) hover:text-fg",
                )}
              >
                {active && (
                  <span aria-hidden="true" className="absolute inset-x-4 top-0 h-0.5 rounded-b-(--radius-full) bg-(--bottomnav-indicator)" />
                )}
                <Icon width={20} height={20} aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
