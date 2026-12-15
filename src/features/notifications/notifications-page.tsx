"use client";

import { useRef, useState, type MouseEvent } from "react";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { BellIcon } from "@/components/ui/icons";
import { Pager } from "@/components/ui/pager";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { formatDate } from "@/features/dashboard/widget";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { NOTIFICATIONS_PAGE_SIZE, useMarkAllRead, useMarkRead, useNotificationPage } from "./queries";

const DATE_TIME: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" };
const VIEWS = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
] as const;

export function NotificationsPage() {
  const [view, setView] = useState<"all" | "unread">("all");
  const [page, setPage] = useState(1);
  const feed = useNotificationPage(page, view === "unread");
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const items = feed.data?.items ?? [];
  const unread = feed.data?.unreadCount ?? 0;

  /** The pressed button disappears: go on to the next one, or back to the heading. */
  const moveFocus = (event: MouseEvent<HTMLButtonElement>) => {
    const buttons = [...(event.currentTarget.closest("ul")?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    (buttons[buttons.indexOf(event.currentTarget) + 1] ?? headingRef.current)?.focus();
  };

  return (
    <PageContainer narrow>
      <PageHeader
        title="Notifications"
        description="News about your salary, Split Runs, transfers and account."
        action={
          unread > 0 ? (
            <Button
              variant="secondary"
              onClick={() => {
                markAll.mutate();
                headingRef.current?.focus();
              }}
            >
              Mark all as read
            </Button>
          ) : undefined
        }
      />
      <Segmented
        label="Show"
        value={view}
        options={VIEWS}
        onChange={(next) => {
          setView(next);
          setPage(1);
        }}
      />
      <Card className="flex flex-col gap-4">
        <h2 ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-fg">
          {view === "unread" ? "Unread notifications" : "All notifications"}
        </h2>
        <p aria-live="polite" className="text-sm text-fg-secondary empty:hidden">
          {feed.data && !feed.isPlaceholderData && unread > 0 ? `${unread.toLocaleString()} unread` : ""}
        </p>
        {feed.isRefetchError && (
          <Banner tone="danger" role="alert" title="We couldn't refresh your notifications">{getErrorMessage(feed.error)}</Banner>
        )}
        {feed.isPending ? (
          <div aria-busy="true" className="flex flex-col gap-3">
            <LoadingLabel>Loading notifications…</LoadingLabel>
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}
          </div>
        ) : feed.isLoadingError ? (
          <ErrorState title="We couldn't load your notifications" error={feed.error} onRetry={() => void feed.refetch()} retrying={feed.isRefetching} />
        ) : items.length > 0 ? (
          <ul aria-busy={feed.isPlaceholderData || undefined} className={cn("flex flex-col divide-y divide-line", feed.isPlaceholderData && "opacity-60")}>
            {items.map((item) => (
              <li key={item.id} className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div className="flex min-w-0 flex-col gap-1">
                  <h3 className={cn("break-words text-fg", item.read ? "font-medium" : "font-bold")}>
                    {!item.read && <span className="mr-2 rounded-(--badge-radius) bg-info-bg px-2 py-0.5 text-xs font-semibold text-info">Unread</span>}
                    {item.title}
                  </h3>
                  {item.body && <p className="text-sm break-words text-fg-secondary">{item.body}</p>}
                  {item.date && <p className="text-xs text-fg-muted">{formatDate(item.date, DATE_TIME)}</p>}
                </div>
                {!item.read && item.serverId && (
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Mark as read: ${item.title}`}
                    className="self-start"
                    onClick={(event) => {
                      moveFocus(event);
                      markRead.mutate(item.serverId!);
                    }}
                  >
                    Mark as read
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : page > 1 ? (
          <EmptyState icon={BellIcon} title="No notifications on this page" action={<Button variant="secondary" onClick={() => setPage(1)}>Go to the first page</Button>} />
        ) : (
          <EmptyState icon={BellIcon} title={view === "unread" ? "You're all caught up" : "No notifications yet"}>
            {view === "unread" ? "You have no unread notifications." : "We'll tell you here when your salary arrives or a Split Run finishes."}
          </EmptyState>
        )}
        {items.length > 0 && (
          <Pager
            label="Notification pages"
            page={page}
            pageSize={NOTIFICATIONS_PAGE_SIZE}
            total={feed.data?.total ?? null}
            count={items.length}
            busy={feed.isPlaceholderData}
            onChange={(next) => {
              setPage(next);
              headingRef.current?.focus();
            }}
          />
        )}
      </Card>
    </PageContainer>
  );
}
