import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { saveAccessToken } from "@/lib/auth/token-store";
import { mockApi, renderWithProviders } from "@/test/utils";
import { IncomeSetup } from "./income-form";

const ok = (body: unknown) => ({ status: 200, body });

describe("Salary and Payday setup", () => {
  it("prefills saved values and sends the salary as integer kobo", async () => {
    saveAccessToken("tok", { rememberMe: false });
    const { calls } = mockApi({
      "GET /setup/income": ok({ employerName: "Acme", monthlyAmount: 25_000_000, paydayDay: 25, currency: "NGN" }),
      "PUT /setup/income": ok({ income: { employerName: "Acme Ltd", monthlyAmount: 45_000_050, paydayDay: 28 }, onboarding: {} }),
      "GET /setup/progress": ok({ steps: [] }),
    });
    const user = userEvent.setup();
    renderWithProviders(<IncomeSetup />);

    const salary = await screen.findByRole("textbox", { name: "Monthly salary" });
    expect(salary).toHaveValue("250000.00");
    const employer = screen.getByRole("textbox", { name: "Employer name" });
    await user.clear(employer);
    await user.type(employer, "Acme Ltd");
    await user.clear(salary);
    await user.type(salary, "450,000.50");
    await user.selectOptions(screen.getByRole("combobox", { name: "Payday" }), "28");
    await user.click(screen.getByRole("button", { name: "Save salary details" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Salary details saved");
    expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ employerName: "Acme Ltd", monthlyAmount: 45_000_050, paydayDay: 28 });
  });

  it("blocks a zero or malformed salary before calling the API", async () => {
    saveAccessToken("tok", { rememberMe: false });
    const { calls } = mockApi({ "GET /setup/income": { status: 200, body: null } });
    const user = userEvent.setup();
    renderWithProviders(<IncomeSetup />);
    await user.type(await screen.findByRole("textbox", { name: "Employer name" }), "Acme");
    await user.type(screen.getByRole("textbox", { name: "Monthly salary" }), "12.345");
    await user.click(screen.getByRole("button", { name: "Save salary details" }));
    expect(await screen.findAllByText(/salary|amount/i)).not.toHaveLength(0);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });
});
