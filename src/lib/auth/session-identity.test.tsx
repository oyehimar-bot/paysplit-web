import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { Providers } from "@/app/providers";
import { RedirectIfSignedIn } from "@/features/auth/redirect-if-signed-in";
import { LoginForm } from "@/features/auth/login-form";
import { SignupFlow } from "@/features/auth/signup-flow";
import { makeQueryClient } from "@/lib/query/client";
import { routerMock } from "@/test/router-mock";
import { mockApi, renderWithProviders } from "@/test/utils";
import { meQueryKey } from "./queries";
import { ACCESS_TOKEN_KEY, saveAccessToken } from "./token-store";

/** Exposes the app's real QueryClient (from <Providers>) to the test. */
function renderProviders() {
  let client!: QueryClient;
  function Capture() {
    client = useQueryClient();
    return null;
  }
  render(
    <Providers>
      <Capture />
    </Providers>,
  );
  return () => client;
}

const ada = { id: "u1", email: "ada@example.com", firstName: "Ada" };

describe("session identity", () => {
  it("drops the cache when another tab's re-login changes this tab's identity", () => {
    saveAccessToken("customer-X", { rememberMe: true });
    const client = renderProviders();
    client().setQueryData(["dashboard", "summary"], { balance: 1 });

    act(() => {
      localStorage.setItem(ACCESS_TOKEN_KEY, "customer-Y");
      window.dispatchEvent(new StorageEvent("storage", { key: ACCESS_TOKEN_KEY, newValue: "customer-Y" }));
    });
    expect(client().getQueryData(["dashboard", "summary"])).toBeUndefined();
  });

  it("keeps the cache of a tab signed in for itself when another tab remembers a login", () => {
    saveAccessToken("customer-X", { rememberMe: false });
    const client = renderProviders();
    client().setQueryData(["dashboard", "summary"], { balance: 1 });

    act(() => {
      localStorage.setItem(ACCESS_TOKEN_KEY, "customer-Y");
      window.dispatchEvent(new StorageEvent("storage", { key: ACCESS_TOKEN_KEY, newValue: "customer-Y" }));
    });
    expect(client().getQueryData(["dashboard", "summary"])).toEqual({ balance: 1 });
  });

  it("re-login as another Customer clears the previous Customer's cache", async () => {
    saveAccessToken("customer-X", { rememberMe: false });
    const queryClient = makeQueryClient();
    queryClient.setQueryData(meQueryKey, { user: { id: "x", email: "x@example.com", firstName: "Xena" } });
    queryClient.setQueryData(["dashboard", "summary"], { balance: 1 });
    // The login body carries no `user`, so nothing re-seeds /auth/me.
    mockApi({ "POST /auth/login": { status: 200, body: { accessToken: "customer-Y" } } });
    const user = userEvent.setup();
    renderWithProviders(<LoginForm />, { queryClient });

    await user.type(screen.getByLabelText("Email"), "yemi@example.com");
    await user.type(screen.getByLabelText("Password"), "Str0ng!Pass");
    await user.click(screen.getByRole("button", { name: "Log in" }));

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/dashboard"));
    expect(queryClient.getQueryData(meQueryKey)).toBeUndefined();
    expect(queryClient.getQueryData(["dashboard", "summary"])).toBeUndefined();
  });

  it("sends a signed-in visitor from /login or /signup to the dashboard", () => {
    saveAccessToken("customer-X", { rememberMe: false });
    render(<RedirectIfSignedIn />);
    expect(routerMock.replace).toHaveBeenCalledWith("/dashboard");
  });

  it("leaves a signed-out visitor on the page", () => {
    render(<RedirectIfSignedIn />);
    expect(routerMock.replace).not.toHaveBeenCalled();
  });
});

describe("no secrets in TanStack's mutation cache", () => {
  const dump = (queryClient: QueryClient) =>
    JSON.stringify(
      queryClient
        .getMutationCache()
        .getAll()
        .map((m) => ({ variables: m.state.variables, data: m.state.data })),
    );

  it("login leaves no password or access token behind", async () => {
    const queryClient = makeQueryClient();
    mockApi({ "POST /auth/login": { status: 200, body: { accessToken: "ACCESS-SECRET", user: ada } } });
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(<LoginForm />, { queryClient });
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.type(screen.getByLabelText("Password"), "Hunter2!x");
    await user.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/dashboard"));
    expect(dump(queryClient)).not.toContain("ACCESS-SECRET");

    unmount(); // the app navigates away
    await waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(0));
  });

  it("signup leaves no setupToken, password or access token behind", async () => {
    const queryClient = makeQueryClient();
    mockApi({
      "POST /auth/email/verify": { status: 200, body: { setupToken: "SETUP-SECRET" } },
      "POST /auth/password/set": { status: 200, body: { accessToken: "ACCESS-SECRET", user: ada } },
    });
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(<SignupFlow />, {
      queryClient,
      pendingVerification: { email: "ada@example.com", reason: "signup", resendAvailableInSeconds: 0 },
    });
    await user.type(screen.getByLabelText("Verification code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    await screen.findByRole("heading", { name: "Create your password" });
    expect(dump(queryClient)).not.toContain("SETUP-SECRET");

    await user.type(screen.getByLabelText("Password"), "Hunter2!xY");
    await user.type(screen.getByLabelText("Confirm password"), "Hunter2!xY");
    await user.click(screen.getByRole("button", { name: "Create password" }));
    await screen.findByRole("heading", { name: /welcome/i });

    // Each finished step's form has unmounted, so its mutation is gone.
    await waitFor(() => expect(dump(queryClient)).not.toMatch(/SETUP-SECRET|ACCESS-SECRET|Hunter2/));
    unmount();
    await waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(0));
  });
});
