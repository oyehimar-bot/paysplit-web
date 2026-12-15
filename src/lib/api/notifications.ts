import { apiRequest } from "./client";
import { adapter, isRecord, readBoolean, readDate, readNumber, readString, readText, requireList, type Ctx } from "./normalize";
import { ackSchema } from "./schemas";

export interface NotificationItem {
  /** React key. */
  id: string;
  /** The API's own id; null when it sent none, so the item can't be marked as read on its own. */
  serverId: string | null;
  title: string;
  body: string | null;
  date: string | null;
  read: boolean;
}
export interface NotificationFeed {
  unreadCount: number;
  items: NotificationItem[];
  total: number | null;
}

function normalizeNotifications(raw: unknown, ctx: Ctx): NotificationFeed {
  const items = requireList(raw, ctx, "notifications", ["notifications"])
    .filter(isRecord)
    .map((item, index): NotificationItem => {
      const serverId = readString(item, ["id", "_id"]);
      // The bell and the page share this adapter, so neither caches a full account number.
      const title = readText(item, ["title", "subject", "message", "body"]) ?? "Notification";
      const body = readText(item, ["body", "message", "description"]);
      return {
        id: serverId ?? `n-${index}`,
        serverId,
        title,
        body: body === title ? null : body,
        date: readDate(item, ["createdAt", "date"]),
        read: readBoolean(item, ["read", "isRead"]) ?? Boolean(readString(item, ["readAt"])),
      };
    });
  const unread = readNumber(raw, ["unreadCount", "meta.unreadCount", "unread"]);
  return {
    unreadCount: Math.max(0, Math.round(unread ?? items.filter((n) => !n.read).length)),
    items,
    total: readNumber(raw, ["total", "meta.total", "pagination.total", "totalItems"]),
  };
}

export const notificationFeedSchema = adapter(normalizeNotifications);

export const getNotifications = (signal?: AbortSignal) =>
  apiRequest("/notifications?limit=5", { schema: notificationFeedSchema, signal });

export const getNotificationPage = (
  { page, limit, unreadOnly }: { page: number; limit: number; unreadOnly: boolean },
  signal?: AbortSignal,
) =>
  apiRequest(`/notifications?page=${page}&limit=${limit}${unreadOnly ? "&unreadOnly=true" : ""}`, {
    schema: notificationFeedSchema,
    signal,
  });

export const markNotificationRead = (id: string) =>
  apiRequest(`/notifications/${encodeURIComponent(id)}/read`, { method: "POST", schema: ackSchema });

export const markAllNotificationsRead = () => apiRequest("/notifications/read-all", { method: "POST", schema: ackSchema });
