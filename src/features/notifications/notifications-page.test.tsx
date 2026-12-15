// The notifications feed. Mocked fetch only.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { saveAccessToken } from "@/lib/auth/token-store";
import { deferred, mockApi, renderWithProviders, type MockResponse, type RecordedCall } from "@/test/utils";
import { NotificationsBell } from "./notifications-bell";
import { NotificationsPage } from "./notifications-page";

interface Item { id?: string; title: string; body?: string; read: boolean }
const LIST = "GET /notifications?page=1&limit=20";
const UNREAD = `${LIST}&unreadOnly=true`;
const start = (): Item[] => [
  { id: "n1", title: "Salary received", body: "Your salary arrived.", read: false },
  { id: "n2", title: "Split Run completed", read: false },
  { id: "n3", title: "Welcome", read: true },
];

function setup(routes: Record<string, MockResponse | ((call: RecordedCall) => MockResponse | Promise<MockResponse>)> = {}) {
  saveAccessToken("tok", { rememberMe: false });
  const server = { items: start() };
  const feed = (items: Item[]): MockResponse => ({ status: 200, body: { items, unreadCount: server.items.filter((item) => !item.read).length, total: items.length } });
  const api = mockApi({
    [LIST]: () => feed(server.items),
    [UNREAD]: () => feed(server.items.filter((item) => !item.read)),
    "GET /notifications?limit=5": () => feed(server.items),
    "POST /notifications/n1/read": () => { server.items = server.items.map((item) => (item.id === "n1" ? { ...item, read: true } : item)); return { status: 200, body: {} }; },
    "POST /notifications/read-all": () => { server.items = server.items.map((item) => ({ ...item, read: true })); return { status: 200, body: {} }; },
    ...routes,
  });
  const { queryClient } = renderWithProviders(<><NotificationsBell /><NotificationsPage /></>);
  return { ...api, queryClient, user: userEvent.setup() };
}
const bell = (name: string) => screen.findByRole("button", { name });

describe("Notifications page", () => {
  it("marks one as read at once, in the bell too, and moves focus to the next one", async () => {
    const answer = deferred<MockResponse>();
    const { user, calls } = setup({ "POST /notifications/n1/read": () => answer.promise });
    await bell("Notifications, 2 unread");
    await user.click(await screen.findByRole("button", { name: "Mark as read: Salary received" }));
    expect(await bell("Notifications, 1 unread")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as read: Salary received" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mark as read: Split Run completed" })).toHaveFocus();
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("puts it back when the API refuses", async () => {
    const { user } = setup({ "POST /notifications/n1/read": { status: 500, body: {} } });
    await user.click(await screen.findByRole("button", { name: "Mark as read: Salary received" }));
    expect(await screen.findAllByText(/We couldn't mark that as read/)).not.toHaveLength(0);
    expect(screen.getByRole("button", { name: "Mark as read: Salary received" })).toBeInTheDocument();
    expect(await bell("Notifications, 2 unread")).toBeInTheDocument();
  });

  it("marks everything as read and takes the button away", async () => {
    const { user, calls } = setup();
    await user.click(await screen.findByRole("button", { name: "Mark all as read" }));
    expect(await bell("Notifications")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Mark/ })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "All notifications" })).toHaveFocus();
    await waitFor(() => expect(calls.filter((call) => call.path === "/notifications?page=1&limit=20")).toHaveLength(2));
    expect(screen.queryByText("Unread", { selector: "li span" })).not.toBeInTheDocument();
  });

  it("filters to unread and says when there are none left", async () => {
    const { user } = setup();
    await screen.findByRole("heading", { name: "Welcome" });
    await user.click(screen.getByRole("radio", { name: "Unread" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Welcome" })).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Mark all as read" }));
    expect(await screen.findByText("You're all caught up")).toBeInTheDocument();
  });

  it("pages, and doesn't offer a read button for an item without an id", async () => {
    const page = (title: string): MockResponse => ({ status: 200, body: { items: [{ title, read: false }], unreadCount: 1, total: 21 } });
    const { user } = setup({ [LIST]: page("Newest"), "GET /notifications?page=2&limit=20": page("Oldest") });
    const pager = within(await screen.findByRole("navigation", { name: "Notification pages" }));
    expect(screen.queryByRole("button", { name: /Mark as read:/ })).not.toBeInTheDocument();
    await user.click(pager.getByRole("button", { name: "Older" }));
    expect(await screen.findByRole("heading", { name: /Oldest/ })).toBeInTheDocument();
    expect(screen.getByText("Page 2 of 2")).toBeInTheDocument();
  });

  it("shows a problem instead of an empty list when the answer makes no sense", async () => {
    setup({ [LIST]: { status: 200, body: { ok: true } } });
    expect(await screen.findByText("We couldn't load your notifications")).toBeInTheDocument();
    expect(screen.queryByText("No notifications yet")).not.toBeInTheDocument();
  });

  it("masks account numbers in titles and bodies, in the bell, on the page and in the cache", async () => {
    const answer: MockResponse = {
      status: 200,
      body: { items: [{ id: "n1", title: "Transfer to 0123456789 completed", body: "₦250,000.00 left 0123 456 789 for 9876543210.", read: false }], unreadCount: 1, total: 1 },
    };
    const { user, queryClient } = setup({ [LIST]: answer, "GET /notifications?limit=5": answer });
    const row = await screen.findByRole("listitem");
    expect(row).toHaveTextContent("Transfer to •••• 6789 completed");
    expect(row).toHaveTextContent("₦250,000.00 left •••• 6789 for •••• 3210.");
    await user.click(await bell("Notifications, 1 unread"));
    expect(await screen.findByRole("menuitem", { name: /Transfer to •••• 6789 completed/ })).toBeInTheDocument();
    const cached = JSON.stringify(queryClient.getQueryCache().getAll().map((query) => [query.queryKey, query.state.data]));
    expect(cached).toContain("•••• 6789");
    expect(cached + document.body.innerHTML).not.toMatch(/0123456789|0123 456 789|9876543210/);
  });
});
