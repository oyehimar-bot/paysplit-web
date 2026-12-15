"use client";

import * as Menu from "@radix-ui/react-dropdown-menu";
import Link from "next/link";
import { BellIcon } from "@/components/ui/icons";
import { Skeleton } from "@/components/ui/states";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useLatestNotifications, useMarkAllRead, useMarkRead } from "./queries";

const itemClasses = "rounded-(--radius-md) px-2 py-2 text-sm outline-none data-highlighted:bg-hover";

const timeFormat = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Bell with unread badge; the count is in the accessible name, not colour alone. The full feed is on /notifications. */
export function NotificationsBell() {
  const feed = useLatestNotifications();
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const unread = feed.data?.unreadCount ?? 0;
  const label = unread > 0 ? `Notifications, ${unread} unread` : "Notifications";

  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={label}
        className="relative inline-flex size-(--target-touch) items-center justify-center rounded-(--radius-full) text-fg-secondary hover:text-fg lg:size-(--topnav-icon-button-size) lg:border lg:border-line-default"
      >
        <BellIcon width={18} height={18} />
        {unread > 0 && (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-(--radius-full) bg-danger px-1 text-[11px] leading-none font-semibold text-fg-inverse"
          >
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Content
          align="end"
          sideOffset={8}
          className="z-(--z-dropdown) w-[min(22rem,calc(100vw-2rem))] rounded-(--radius-lg) border border-line bg-raised p-2 text-fg shadow-(--shadow-md)"
        >
          <Menu.Label className="px-2 py-1.5 text-sm font-semibold">Notifications</Menu.Label>
          {feed.isPending && (
            <div className="flex flex-col gap-2 p-2" aria-busy="true">
              <span role="status" className="sr-only">
                Loading notifications…
              </span>
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          )}
          {feed.isError && (
            <Menu.Item className={cn(itemClasses, "text-danger")} onSelect={() => feed.refetch()}>
              {getErrorMessage(feed.error)} Retry
            </Menu.Item>
          )}
          {feed.isSuccess && feed.data.items.length === 0 && (
            <p className="px-2 py-3 text-sm text-fg-secondary">You&apos;re all caught up.</p>
          )}
          {feed.isSuccess &&
            feed.data.items.map((item) => (
              <Menu.Item
                key={item.id}
                className={cn(itemClasses, "flex flex-col gap-0.5")}
                onSelect={() => {
                  if (!item.read && item.serverId) markRead.mutate(item.serverId);
                }}
              >
                <span className={cn("text-sm", item.read ? "text-fg-secondary" : "font-semibold text-fg")}>
                  {!item.read && <span className="sr-only">Unread:</span>} {item.title}
                </span>
                {item.date && <span className="text-xs text-fg-muted">{timeFormat.format(new Date(item.date))}</span>}
              </Menu.Item>
            ))}
          <Menu.Separator className="my-1 h-px bg-line" />
          {unread > 0 && (
            <Menu.Item className={cn(itemClasses, "font-medium text-link")} onSelect={() => markAll.mutate()}>
              Mark all as read
            </Menu.Item>
          )}
          <Menu.Item asChild className={cn(itemClasses, "block font-medium text-link")}>
            <Link href="/notifications">View all notifications</Link>
          </Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
