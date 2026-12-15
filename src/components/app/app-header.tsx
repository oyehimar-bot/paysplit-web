"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useRef, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { ChevronDownIcon, LogOutIcon, SettingsIcon, ShieldCheckIcon } from "@/components/ui/icons";
import { NotificationsBell } from "@/features/notifications/notifications-bell";
import { useLogout, useMe } from "@/lib/auth/queries";
import { cn } from "@/lib/utils";
import { isActive, NAV_ITEMS } from "./nav-items";

/**
 * Top nav (desktop) / §8.3 top bar (mobile, tabs move to BottomNav).
 */
export function AppHeader() {
  const pathname = usePathname();

  return (
    <header data-app-header className="sticky top-0 z-(--z-sticky) border-b border-(--topnav-border) bg-(--topnav-bg)">
      <div className="mx-auto flex h-(--layout-topbar-height-mobile) w-full max-w-(--layout-content-max) items-center gap-4 px-4 sm:px-6 lg:h-(--layout-topbar-height) lg:px-8">
        <Link href="/dashboard" aria-label="PaySplit dashboard" className="rounded-(--radius-sm) text-fg no-underline hover:text-fg">
          <Logo />
        </Link>

        <nav aria-label="Main" className="mx-auto hidden h-full lg:block">
          <ul className="flex h-full items-stretch gap-(--topnav-tab-gap)">
            {NAV_ITEMS.map((item) => {
              const active = isActive(pathname, item.href);
              return (
                <li key={item.href} className="flex">
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center border-b-(length:--topnav-tab-indicator-height) px-(--topnav-tab-padding-x) text-(length:--topnav-tab-font-size) no-underline",
                      active
                        ? "border-(--topnav-tab-indicator) font-(--topnav-tab-weight-active) text-(--topnav-tab-fg-active)"
                        : "border-transparent font-(--topnav-tab-weight) text-(--topnav-tab-fg) hover:text-(--topnav-tab-fg-hover)",
                    )}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          <NotificationsBell />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}

const itemClass =
  "flex min-h-(--target-touch) cursor-pointer items-center gap-2 rounded-(--radius-md) px-3 text-sm text-fg no-underline outline-none data-highlighted:bg-hover hover:text-fg";

function MenuLink({ href, icon, children }: { href: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Menu.Item asChild className={itemClass}>
      <Link href={href}>
        <span aria-hidden="true">{icon}</span>
        {children}
      </Link>
    </Menu.Item>
  );
}

function AccountMenu() {
  const me = useMe();
  const signOut = useLogout();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstName = me.data?.user.firstName ?? "";
  const initial = firstName.charAt(0).toUpperCase() || "?";

  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          ref={triggerRef}
          className="inline-flex min-h-(--target-touch) items-center gap-2 rounded-(--radius-full) py-1 pr-2 pl-1 text-sm font-medium text-fg hover:bg-hover lg:min-h-(--topnav-icon-button-size) lg:border lg:border-line-default"
        >
          <span
            aria-hidden="true"
            className="flex size-(--topnav-avatar-size) items-center justify-center rounded-(--radius-full) bg-brand-subtle text-xs font-semibold text-fg-brand"
          >
            {initial}
          </span>
          {/* The visible name is part of the accessible name (SC 2.5.3). */}
          <span className="sr-only">Account menu{firstName && ","}</span>{" "}
          <span className="sr-only sm:not-sr-only">{firstName}</span>
          <ChevronDownIcon width={16} height={16} aria-hidden="true" className="text-fg-secondary" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            align="end"
            sideOffset={8}
            className="z-(--z-dropdown) min-w-56 rounded-(--radius-lg) border border-line bg-raised p-1 text-fg shadow-(--shadow-md)"
          >
            <MenuLink href="/kyc" icon={<ShieldCheckIcon width={16} height={16} />}>
              Identity verification
            </MenuLink>
            <MenuLink href="/settings" icon={<SettingsIcon width={16} height={16} />}>
              Settings
            </MenuLink>
            <Menu.Separator className="my-1 h-px bg-line" />
            <Menu.Item onSelect={() => setConfirmOpen(true)} className={itemClass}>
              <LogOutIcon width={16} height={16} aria-hidden="true" />
              Log out
            </Menu.Item>
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>

      <Dialog open={confirmOpen} onOpenChange={(open) => !signOut.isPending && setConfirmOpen(open)}>
        <DialogContent
          title="Log out of PaySplit?"
          description="You'll need your email and password to log back in."
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            triggerRef.current?.focus();
          }}
          footer={
            <>
              <DialogClose asChild>
                <Button variant="secondary" disabled={signOut.isPending}>
                  Cancel
                </Button>
              </DialogClose>
              <Button variant="danger" loading={signOut.isPending} loadingLabel="Logging out…" onClick={() => signOut.mutate()}>
                Log out
              </Button>
            </>
          }
        />
      </Dialog>
    </>
  );
}
