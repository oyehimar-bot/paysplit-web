import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { ACCESS_TOKEN_KEY } from "@/lib/auth/token-store";
import { routerMock } from "@/test/router-mock";
import { deferred, mockApi, renderWithProviders, storageContains, type MockResponse } from "@/test/utils";
import { SignupFlow } from "./signup-flow";

const SETUP_TOKEN = "setup-token-7f3a";
const GOOD_PASSWORD = "Str0ng!Pass";

async function fillDetails(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText("First name"), "Ada");
  await user.type(screen.getByLabelText("Last name"), "Obi");
  await user.type(screen.getByLabelText("Email"), "ada@example.com");
  await user.click(screen.getByRole("button", { name: "Continue" }));
}

describe("SignupFlow", () => {
  it("walks details -> verify -> password and keeps the setupToken out of storage", async () => {
    const { calls } = mockApi({
      "POST /auth/signup": { status: 201, body: { message: "Code sent", resendAvailableInSeconds: 60 } },
      "POST /auth/email/verify": { status: 200, body: { setupToken: SETUP_TOKEN } },
      "POST /auth/password/set": {
        status: 200,
        body: { accessToken: "access-9", user: { id: "u1", email: "ada@example.com", firstName: "Ada" }, onboarding: { kycStatus: "not_started" } },
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<SignupFlow />);

    expect(screen.getByText("Step 1 of 3")).toBeInTheDocument();
    await fillDetails(user);

    // Step 2: verify, with the resend cooldown running
    expect(await screen.findByRole("heading", { name: "Check your email" })).toHaveFocus();
    expect(screen.getByText("Step 2 of 3")).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /resend code in 1:00/i })).toBeDisabled();
    expect(calls[0].body).toEqual({ firstName: "Ada", lastName: "Obi", email: "ada@example.com" });

    await user.type(screen.getByLabelText("Verification code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify email" }));

    // Step 3: password, setupToken only in memory
    expect(await screen.findByRole("heading", { name: "Create your password" })).toHaveFocus();
    expect(storageContains(SETUP_TOKEN)).toBe(false);

    await user.type(screen.getByLabelText("Password"), GOOD_PASSWORD);
    await user.type(screen.getByLabelText("Confirm password"), GOOD_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Create password" }));

    // Done: Figma welcome modal, then on to the dashboard
    expect(await screen.findByRole("heading", { name: "Welcome to PaySplit, Ada" })).toHaveFocus();
    expect(screen.getByRole("link", { name: "Go to Dashboard" })).toHaveAttribute("href", "/dashboard");
    expect(screen.getByRole("link", { name: "Continue to KYC" })).toHaveAttribute("href", "/kyc");
    const setCall = calls.find((c) => c.path === "/auth/password/set");
    expect(setCall?.headers.authorization).toBe(`Bearer ${SETUP_TOKEN}`);
    expect(setCall?.body).toEqual({ password: GOOD_PASSWORD, confirmPassword: GOOD_PASSWORD });

    // New account: session-only storage, and the setupToken never persisted
    expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBe("access-9");
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
    expect(storageContains(SETUP_TOKEN)).toBe(false);
  });

  it("shows accessible field errors bound with aria-describedby", async () => {
    const { calls } = mockApi({});
    const user = userEvent.setup();
    renderWithProviders(<SignupFlow />);

    await user.type(screen.getByLabelText("Email"), "not-an-email");
    await user.click(screen.getByRole("button", { name: "Continue" }));

    const email = screen.getByLabelText("Email");
    expect(email).toHaveAttribute("aria-invalid", "true");
    expect(email).toHaveAccessibleDescription(/enter a valid email address/i);
    expect(screen.getByLabelText("First name")).toHaveAccessibleDescription("Enter your first name");
    expect(screen.getByLabelText("First name")).toHaveFocus();
    expect(calls).toHaveLength(0);
  });

  it("flags an existing email on the email field (409)", async () => {
    mockApi({ "POST /auth/signup": { status: 409, body: { message: "Email exists", statusCode: 409 } } });
    const user = userEvent.setup();
    renderWithProviders(<SignupFlow />);
    await fillDetails(user);
    expect(await screen.findByText(/an account with this email already exists/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveAttribute("aria-invalid", "true");
  });

  it("blocks duplicate submits while a request is in flight", async () => {
    const gate = deferred<MockResponse>();
    const { calls } = mockApi({ "POST /auth/signup": () => gate.promise });
    const user = userEvent.setup();
    renderWithProviders(<SignupFlow />);
    await fillDetails(user);

    const button = screen.getByRole("button", { name: /continue|creating your account/i });
    // Stays focusable (aria-disabled), so keyboard focus is not lost.
    expect(button).not.toBeDisabled();
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveAttribute("aria-busy", "true");
    await user.click(button);
    await user.type(screen.getByLabelText("Email"), "{Enter}");
    expect(calls).toHaveLength(1);

    gate.resolve({ status: 201, body: { message: "Code sent" } });
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
  });

  it("validates the 6-digit code and reports a wrong one", async () => {
    const { calls } = mockApi({
      "POST /auth/email/verify": {
        status: 401,
        body: { message: "Invalid or expired code", error: "Unauthorized", statusCode: 401 },
      },
    });
    const user = userEvent.setup();
    renderWithProviders(<SignupFlow />, {
      pendingVerification: { email: "ada@example.com", reason: "signup", resendAvailableInSeconds: 0 },
    });

    await user.type(screen.getByLabelText("Verification code"), "12345");
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(screen.getByLabelText("Verification code")).toHaveAccessibleDescription(
      "Enter the 6-digit code from your email",
    );
    expect(calls).toHaveLength(0);

    await user.type(screen.getByLabelText("Verification code"), "9");
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    expect(await screen.findByText(/that code is wrong or has expired/i)).toBeInTheDocument();
    expect(calls[0].body).toEqual({ email: "ada@example.com", code: "123459" });
  });

  it("resends a code and restarts the countdown from the API", async () => {
    const { calls } = mockApi({
      "POST /auth/email/resend": { status: 200, body: { resendAvailableInSeconds: 30 } },
    });
    const user = userEvent.setup();
    renderWithProviders(<SignupFlow />, {
      pendingVerification: { email: "ada@example.com", reason: "signup", resendAvailableInSeconds: 0 },
    });

    await user.click(screen.getByRole("button", { name: "Resend code" }));
    expect(await screen.findByRole("button", { name: /resend code in 0:30/i })).toBeDisabled();
    expect(calls[0]).toMatchObject({ path: "/auth/email/resend", body: { email: "ada@example.com" } });
    expect(screen.getByText("We sent a new code to ada@example.com.")).toBeInTheDocument();
  });

  it("enforces password complexity and matching confirmation", async () => {
    mockApi({ "POST /auth/email/verify": { status: 200, body: { setupToken: SETUP_TOKEN } } });
    const user = userEvent.setup();
    renderWithProviders(<SignupFlow />, {
      pendingVerification: { email: "ada@example.com", reason: "signup", resendAvailableInSeconds: 0 },
    });
    await user.type(screen.getByLabelText("Verification code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    await screen.findByRole("heading", { name: "Create your password" });

    await user.type(screen.getByLabelText("Password"), "password1!");
    await user.type(screen.getByLabelText("Confirm password"), "different");
    await user.click(screen.getByRole("button", { name: "Create password" }));
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(/add an uppercase letter/i);

    await user.clear(screen.getByLabelText("Password"));
    await user.type(screen.getByLabelText("Password"), GOOD_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Create password" }));
    expect(screen.getByLabelText("Confirm password")).toHaveAccessibleDescription("Passwords don't match");
  });

  it("returns to verification when the setupToken has expired", async () => {
    mockApi({
      "POST /auth/email/verify": { status: 200, body: { setupToken: SETUP_TOKEN } },
      "POST /auth/password/set": { status: 401, body: { message: "Expired", statusCode: 401 } },
    });
    const user = userEvent.setup();
    renderWithProviders(<SignupFlow />, {
      pendingVerification: { email: "ada@example.com", reason: "signup", resendAvailableInSeconds: 0 },
    });
    await user.type(screen.getByLabelText("Verification code"), "123456");
    await user.click(screen.getByRole("button", { name: "Verify email" }));
    await screen.findByRole("heading", { name: "Create your password" });
    await user.type(screen.getByLabelText("Password"), GOOD_PASSWORD);
    await user.type(screen.getByLabelText("Confirm password"), GOOD_PASSWORD);
    await user.click(screen.getByRole("button", { name: "Create password" }));

    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeInTheDocument();
    expect(screen.getByText("Your verification expired")).toBeInTheDocument();
    expect(routerMock.replace).not.toHaveBeenCalled();
  });

  it("starts at verification after ACCOUNT_SETUP_INCOMPLETE from login", () => {
    renderWithProviders(<SignupFlow />, {
      pendingVerification: { email: "late@example.com", reason: "setup-incomplete", resendAvailableInSeconds: null },
    });
    // The heading takes focus and the reason is a status message.
    expect(screen.getByRole("heading", { name: "Check your email" })).toHaveFocus();
    expect(screen.getByText("Finish setting up your account to log in.").closest("[role=status]")).not.toBeNull();
    expect(screen.getByText("late@example.com")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /resend code in 1:00/i })).toBeDisabled();
  });
});
