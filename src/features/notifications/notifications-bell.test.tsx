import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { saveAccessToken } from "@/lib/auth/token-store";
import { mockApi, renderWithProviders } from "@/test/utils";
import { NotificationsBell } from "./notifications-bell";

describe("Notifications bell", () => {
  it("announces the unread count and lists the latest items", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi({
      "GET /notifications?limit=5": {
        status: 200,
        body: { items: [{ id: "n1", title: "Salary received", read: false }, { id: "n2", title: "Split Run done", read: true }], unreadCount: 3 },
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<NotificationsBell />);
    const bell = await screen.findByRole("button", { name: "Notifications, 3 unread" });
    expect(bell).toHaveTextContent("3");
    await user.click(bell);
    expect(await screen.findByRole("menuitem", { name: /Unread: Salary received/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Split Run done/ })).toBeInTheDocument();
  });

  it("shows an empty state with no badge", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi({ "GET /notifications?limit=5": { status: 200, body: { items: [], unreadCount: 0 } } });
    const user = userEvent.setup();
    renderWithProviders(<NotificationsBell />);
    await user.click(await screen.findByRole("button", { name: "Notifications" }));
    expect(await screen.findByText("You're all caught up.")).toBeInTheDocument();
  });
});
