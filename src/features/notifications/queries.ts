"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/ui/toast";
import {
  getErrorMessage,
  getNotificationPage,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type NotificationFeed,
} from "@/lib/api";

const ROOT = ["notifications"] as const;
export const NOTIFICATIONS_PAGE_SIZE = 20;

/** The bell: the latest 5, refreshed every minute. */
export const useLatestNotifications = () =>
  useQuery({ queryKey: [...ROOT, "latest"], queryFn: ({ signal }) => getNotifications(signal), refetchInterval: 60_000 });

export const useNotificationPage = (page: number, unreadOnly: boolean) =>
  useQuery({
    queryKey: [...ROOT, "list", unreadOnly ? "unread" : "all", page],
    queryFn: ({ signal }) => getNotificationPage({ page, limit: NOTIFICATIONS_PAGE_SIZE, unreadOnly }, signal),
    placeholderData: keepPreviousData,
  });

/** Every cached feed (bell and page) changes at once, rolls back on failure and then syncs with the API. */
function useOptimisticFeed<V>(mutationFn: (variables: V) => Promise<unknown>, update: (feed: NotificationFeed, variables: V) => NotificationFeed) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationKey: ROOT,
    mutationFn,
    onMutate: async (variables: V) => {
      await client.cancelQueries({ queryKey: ROOT });
      const before = client.getQueriesData<NotificationFeed>({ queryKey: ROOT });
      client.setQueriesData<NotificationFeed>({ queryKey: ROOT }, (feed) => feed && update(feed, variables));
      return { before };
    },
    onError: (error, _variables, context) => {
      context?.before.forEach(([key, feed]) => client.setQueryData(key, feed));
      toast.show(`We couldn't mark that as read. ${getErrorMessage(error)}`, "danger");
    },
    // Several in a row: only the last one refetches, so an older answer can't undo a newer click.
    onSettled: () => {
      if (client.isMutating({ mutationKey: ROOT }) <= 1) void client.invalidateQueries({ queryKey: ROOT });
    },
  });
}

export const useMarkRead = () =>
  useOptimisticFeed<string>(markNotificationRead, (feed, id) => {
    // The bell only knows 5 items, but the unread count covers them all.
    const known = feed.items.find((item) => item.serverId === id);
    return {
      ...feed,
      unreadCount: known?.read ? feed.unreadCount : Math.max(0, feed.unreadCount - 1),
      items: feed.items.map((item) => (item.serverId === id ? { ...item, read: true } : item)),
    };
  });

export const useMarkAllRead = () =>
  useOptimisticFeed<void>(markAllNotificationsRead, (feed) => ({
    ...feed,
    unreadCount: 0,
    items: feed.items.map((item) => ({ ...item, read: true })),
  }));
