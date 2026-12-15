import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi, renderWithProviders } from "@/test/utils";
import { ForgotPasswordFlow } from "./forgot-password-flow";

describe("ForgotPasswordFlow", () => {
  it("sends a code, verifies it and resets the password", async () => {
    const { calls } = mockApi({
      "POST /auth/password/forgot": { status: 200, body: { message: "Sent if exists" } },
      "POST /auth/password/verify-code": { status: 200, body: {} },
      "POST /auth/password/reset": { status: 200, body: { message: "Password reset" } },
    });
    const user = userEvent.setup();
    renderWithProviders(<ForgotPasswordFlow />);

    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset code" }));

    expect(await screen.findByRole("heading", { name: "Enter your reset code" })).toHaveFocus();
    expect(screen.getByRole("button", { name: /resend code in 1:00/i })).toBeDisabled();
    await user.type(screen.getByLabelText("Reset code"), "654321");
    await user.click(screen.getByRole("button", { name: "Continue" }));

    expect(await screen.findByRole("heading", { name: "Choose a new password" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("New password"), "N3w!Password");
    await user.type(screen.getByLabelText("Confirm new password"), "N3w!Password");
    await user.click(screen.getByRole("button", { name: "Reset password" }));

    expect(await screen.findByText("Your password has been reset")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to log in" })).toHaveAttribute("href", "/login");
    expect(calls.map((c) => [c.path, c.body])).toEqual([
      ["/auth/password/forgot", { email: "ada@example.com" }],
      ["/auth/password/verify-code", { email: "ada@example.com", code: "654321" }],
      ["/auth/password/reset", { email: "ada@example.com", newPassword: "N3w!Password" }],
    ]);
  });

  it("goes back to the code step when the server says the code is not verified", async () => {
    mockApi({
      "POST /auth/password/forgot": { status: 200, body: {} },
      "POST /auth/password/verify-code": { status: 200, body: {} },
      "POST /auth/password/reset": { status: 401, body: { message: "Reset code not verified", statusCode: 401 } },
    });
    const user = userEvent.setup();
    renderWithProviders(<ForgotPasswordFlow />);
    await user.type(screen.getByLabelText("Email"), "ada@example.com");
    await user.click(screen.getByRole("button", { name: "Send reset code" }));
    await user.type(await screen.findByLabelText("Reset code"), "654321");
    await user.click(screen.getByRole("button", { name: "Continue" }));
    await user.type(await screen.findByLabelText("New password"), "N3w!Password");
    await user.type(screen.getByLabelText("Confirm new password"), "N3w!Password");
    await user.click(screen.getByRole("button", { name: "Reset password" }));

    expect(await screen.findByRole("heading", { name: "Enter your reset code" })).toBeInTheDocument();
    expect(screen.getByText("Verify your code again")).toBeInTheDocument();
  });
});
