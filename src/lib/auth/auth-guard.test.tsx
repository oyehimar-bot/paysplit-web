import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AppHeader } from "@/components/app/app-header";
import { Dashboard } from "@/features/dashboard/dashboard";
import { getMe } from "@/lib/api";
import { routerMock } from "@/test/router-mock";
import { mockApi, renderWithProviders } from "@/test/utils";
import { AuthGuard } from "./auth-guard";
import { ACCESS_TOKEN_KEY, clearAccessToken, saveAccessToken } from "./token-store";

describe("AuthGuard", () => {
  it("redirects an unauthenticated visitor to /login without rendering the page", async () => {
    renderWithProviders(
      <AuthGuard>
        <p>Secret dashboard</p>
      </AuthGuard>,
    );
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByText("Secret dashboard")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/log in/i);
  });

  it("renders the protected page when a token is stored (e.g. after reload)", () => {
    sessionStorage.setItem(ACCESS_TOKEN_KEY, "persisted");
    renderWithProviders(
      <AuthGuard>
        <p>Secret dashboard</p>
      </AuthGuard>,
    );
    expect(screen.getByText("Secret dashboard")).toBeInTheDocument();
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it("kicks the Customer out when a 401 clears the session", async () => {
    saveAccessToken("soon-expired", { rememberMe: true });
    mockApi({ "GET /auth/me": { status: 401, body: { message: "Unauthorized", statusCode: 401 } } });
    renderWithProviders(
      <AuthGuard>
        <p>Secret dashboard</p>
      </AuthGuard>,
    );
    expect(screen.getByText("Secret dashboard")).toBeInTheDocument();

    await act(async () => {
      await getMe().catch(() => undefined);
    });
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/login"));
    expect(screen.queryByText("Secret dashboard")).not.toBeInTheDocument();
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
  });

  it("reacts to an explicit sign-out", async () => {
    saveAccessToken("tok", { rememberMe: false });
    renderWithProviders(
      <AuthGuard>
        <p>Secret dashboard</p>
      </AuthGuard>,
    );
    act(() => clearAccessToken());
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/login"));
  });
});

/** Account menu -> "Log out" -> confirm dialog -> "Log out". */
async function logOutViaMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /^Account menu/ }));
  await user.click(await screen.findByRole("menuitem", { name: "Log out" }));
  const dialog = await screen.findByRole("dialog", { name: "Log out of PaySplit?" });
  await user.click(within(dialog).getByRole("button", { name: "Log out" }));
}

describe("protected dashboard + logout", () => {
  it("greets the Customer and logs out, clearing every token copy", async () => {
    saveAccessToken("tok", { rememberMe: true });
    const { calls } = mockApi({
      "GET /auth/me": { status: 200, body: { user: { id: "u1", email: "ada@example.com", firstName: "Ada" }, onboarding: {} } },
      "POST /auth/logout": { status: 200, body: { message: "Signed out" } },
    });
    const user = userEvent.setup();
    renderWithProviders(
      <AuthGuard>
        <AppHeader />
        <Dashboard />
      </AuthGuard>,
    );

    expect(await screen.findByRole("heading", { level: 1, name: /^Good (Morning|Afternoon|Evening), Ada!$/ })).toBeInTheDocument();
    await logOutViaMenu(user);

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/login"));
    expect(calls.find((c) => c.path === "/auth/logout")?.headers.authorization).toBe("Bearer tok");
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
    expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
  });

  it("still clears the session when the logout call fails", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi({
      "GET /auth/me": { status: 200, body: { id: "u1", email: "ada@example.com", firstName: "Ada" } },
      "POST /auth/logout": { status: 503, body: null },
    });
    const user = userEvent.setup();
    renderWithProviders(
      <AuthGuard>
        <AppHeader />
        <Dashboard />
      </AuthGuard>,
    );
    await logOutViaMenu(user);
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/login"));
    expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
  });

  // A hung logout call must not keep the token on disk.
  it("signs out locally at once, even while the logout call hangs", async () => {
    saveAccessToken("tok", { rememberMe: true });
    const { calls } = mockApi({
      "GET /auth/me": { status: 200, body: { id: "u1", email: "ada@example.com", firstName: "Ada" } },
      "POST /auth/logout": () => new Promise(() => {}),
    });
    const user = userEvent.setup();
    renderWithProviders(
      <AuthGuard>
        <AppHeader />
      </AuthGuard>,
    );
    await logOutViaMenu(user);
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/login"));
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
    expect(calls.find((c) => c.path === "/auth/logout")?.headers.authorization).toBe("Bearer tok");
  });

  it("keeps the session when the Customer cancels and returns focus to the menu button", async () => {
    saveAccessToken("tok", { rememberMe: false });
    const { calls } = mockApi({ "GET /auth/me": { status: 200, body: { id: "u1", email: "ada@example.com", firstName: "Ada" } } });
    const user = userEvent.setup();
    renderWithProviders(
      <AuthGuard>
        <AppHeader />
      </AuthGuard>,
    );
    const trigger = await screen.findByRole("button", { name: "Account menu, Ada" });
    await user.click(trigger);
    await user.click(await screen.findByRole("menuitem", { name: "Log out" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    expect(calls.some((c) => c.path === "/auth/logout")).toBe(false);
    expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBe("tok");
  });
});
