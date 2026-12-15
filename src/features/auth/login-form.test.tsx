import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ACCESS_TOKEN_KEY, getAccessToken } from "@/lib/auth/token-store";
import { routerMock } from "@/test/router-mock";
import { mockApi, renderWithProviders } from "@/test/utils";
import { useAuthFlow } from "./flow-context";
import { LoginForm } from "./login-form";

const session = { accessToken: "login-token", user: { id: "u1", email: "ada@example.com", firstName: "Ada" }, onboarding: {} };

async function logIn(user: ReturnType<typeof userEvent.setup>, { remember = false } = {}) {
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.type(screen.getByLabelText("Password"), "Str0ng!Pass");
  if (remember) await user.click(screen.getByRole("checkbox", { name: "Remember me for 30 days" }));
  await user.click(screen.getByRole("button", { name: "Log in" }));
}

function FlowProbe() {
  const { pendingVerification } = useAuthFlow();
  return <output data-testid="flow">{pendingVerification ? JSON.stringify(pendingVerification) : ""}</output>;
}

describe("LoginForm", () => {
  it("rememberMe=true persists the token to localStorage only", async () => {
    const { calls } = mockApi({ "POST /auth/login": { status: 200, body: session } });
    const user = userEvent.setup();
    renderWithProviders(<LoginForm />);
    await logIn(user, { remember: true });

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/dashboard"));
    expect(calls[0].body).toEqual({ email: "ada@example.com", password: "Str0ng!Pass", rememberMe: true });
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBe("login-token");
    expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
  });

  it("rememberMe=false keeps the token in sessionStorage only", async () => {
    const { calls } = mockApi({ "POST /auth/login": { status: 200, body: session } });
    const user = userEvent.setup();
    renderWithProviders(<LoginForm />);
    await logIn(user);

    await waitFor(() => expect(routerMock.replace).toHaveBeenCalledWith("/dashboard"));
    expect(calls[0].body).toMatchObject({ rememberMe: false });
    expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBe("login-token");
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
  });

  it("routes ACCOUNT_SETUP_INCOMPLETE to email verification with the email handed over", async () => {
    mockApi({
      "POST /auth/login": {
        status: 401,
        body: { statusCode: 401, code: "ACCOUNT_SETUP_INCOMPLETE", message: "Account setup incomplete" },
      },
    });
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <LoginForm />
        <FlowProbe />
      </>,
    );
    await logIn(user);

    await waitFor(() => expect(routerMock.push).toHaveBeenCalledWith("/signup"));
    expect(JSON.parse(screen.getByTestId("flow").textContent ?? "{}")).toEqual({
      email: "ada@example.com",
      reason: "setup-incomplete",
      rememberMe: false,
      resendAvailableInSeconds: null,
    });
    expect(routerMock.replace).not.toHaveBeenCalled();
    expect(getAccessToken()).toBeNull();
  });

  it("shows invalid credentials as an alert and stores nothing", async () => {
    mockApi({
      "POST /auth/login": {
        status: 401,
        body: { message: "Invalid email or password", error: "Unauthorized", statusCode: 401 },
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<LoginForm />);
    await logIn(user);

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password");
    expect(getAccessToken()).toBeNull();
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it("validates fields before calling the API", async () => {
    const { calls } = mockApi({});
    const user = userEvent.setup();
    renderWithProviders(<LoginForm />);
    await user.click(screen.getByRole("button", { name: "Log in" }));

    expect(screen.getByLabelText("Email")).toHaveAccessibleDescription("Enter your email address");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("Enter your password");
    expect(calls).toHaveLength(0);
  });
});
