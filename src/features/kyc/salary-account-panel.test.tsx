import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { saveAccessToken } from "@/lib/auth/token-store";
import { makeQueryClient } from "@/lib/query/client";
import { mockApi, renderWithProviders } from "@/test/utils";
import { SalaryAccountPanel } from "./salary-account-panel";

const ok = (body: unknown) => ({ status: 200, body });
const fail = (status: number, code: string) => ({ status, body: { statusCode: status, code, message: "Failed" } });

const ACTIVE = {
  status: "active",
  balance: 12_345_050,
  currency: "NGN",
  accounts: [{ accountNumber: "0123456789", bankName: "Partner Bank", accountName: "PaySplit / Ada Obi" }],
};
const NEEDS_ID = { status: "failed", actionRequired: "add_bvn_or_nin", failureReason: "BVN required" };

function setup(account: unknown, extra: Parameters<typeof mockApi>[0] = {}) {
  saveAccessToken("tok", { rememberMe: false });
  const api = mockApi({ "GET /salary-account": ok(account), ...extra });
  const user = userEvent.setup();
  renderWithProviders(<SalaryAccountPanel currency="NGN" />);
  return { ...api, user };
}

const panel = () => screen.getByRole("region", { name: "Salary Account" });

describe("Salary Account panel", () => {
  it.each([
    [{ status: "not_issued" }, "Not issued", "Verify your identity first"],
    [{ status: "pending" }, "Being set up", "being set up"],
    [{ status: "failed", failureReason: "Duplicate request" }, "Setup failed", "Our banking partner declined the request."],
    [{ status: "closed" }, "Closed", "can no longer receive salary"],
  ])("shows status %# as icon + label with next steps", async (account, label, copy) => {
    setup(account);
    expect(await screen.findByText(new RegExp(copy))).toBeInTheDocument();
    expect(within(panel()).getByText(label)).toBeInTheDocument();
  });

  it("shows an active account with exact balance and a copy button", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const { user } = setup(ACTIVE);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    expect(await screen.findByText("₦123,450.50")).toBeInTheDocument();
    expect(screen.getByText("0123456789")).toBeInTheDocument();
    expect(screen.getByText("Partner Bank")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Copy account number" }));
    expect(writeText).toHaveBeenCalledWith("0123456789");
    expect(await screen.findByRole("status")).toHaveTextContent("Account number copied");
  });

  it("shows an error with Retry when the account can't load", async () => {
    let n = 0;
    const { user } = setup(null, {
      "GET /salary-account": () => (++n === 1 ? { status: 500, body: { statusCode: 500, message: "boom" } } : ok({ status: "pending" })),
    });
    await screen.findByText("We couldn't load your Salary Account");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText(/being set up/)).toBeInTheDocument();
  });
});

describe("add_bvn_or_nin recovery", () => {
  it("collects a BVN, posts it and shows the new status", async () => {
    const { user, calls } = setup(NEEDS_ID, { "POST /salary-account/identity": ok({ status: "pending" }) });
    // The generic failure banner is hidden; the recovery action replaces it.
    expect(await screen.findByText(/needs a Nigerian ID number/)).toBeInTheDocument();
    expect(screen.queryByText("We couldn't open your Salary Account")).not.toBeInTheDocument();

    const trigger = screen.getByRole("button", { name: "Add BVN or NIN" });
    await user.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Add your BVN or NIN" });
    await user.click(within(dialog).getByRole("button", { name: "Submit" }));
    expect(await within(dialog).findByText("Enter the 11 digits of your number.")).toBeInTheDocument();

    // A pasted number with spaces is accepted.
    await user.click(within(dialog).getByRole("textbox", { name: "ID number" }));
    await user.paste("222 349 182 39");
    await user.click(within(dialog).getByRole("button", { name: "Submit" }));

    expect(await screen.findByText(/being set up/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calls.find((c) => c.path === "/salary-account/identity")?.body).toEqual({ method: "bvn", idNumber: "22234918239" });
    // Focus lands on the panel heading and the change is announced.
    await waitFor(() => expect(screen.getByRole("heading", { name: "Salary Account" })).toHaveFocus());
    expect(screen.getByText("Thanks. We're opening your Salary Account.")).toBeInTheDocument();
  });

  it("keeps the BVN out of the mutation cache after success", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi({ "GET /salary-account": ok(NEEDS_ID), "POST /salary-account/identity": ok({ status: "pending" }) });
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<SalaryAccountPanel currency="NGN" />, { queryClient: makeQueryClient() });
    await user.click(await screen.findByRole("button", { name: "Add BVN or NIN" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "ID number" }), "22234918239");
    await user.click(within(dialog).getByRole("button", { name: "Submit" }));
    await screen.findByText(/being set up/);
    const cached = JSON.stringify(queryClient.getMutationCache().getAll().map((m) => m.state.variables ?? null));
    expect(cached).not.toMatch(/\d{11}/);
  });

  it("refreshes the dashboard summary when the polled status changes", async () => {
    let n = 0;
    saveAccessToken("tok", { rememberMe: false });
    mockApi({ "GET /salary-account": () => ok(++n === 1 ? { status: "pending" } : ACTIVE) });
    const { queryClient } = renderWithProviders(<SalaryAccountPanel currency="NGN" />);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    await screen.findByText(/being set up/);
    await queryClient.refetchQueries({ queryKey: ["salary-account"] });
    await screen.findByText("₦123,450.50");
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["dashboard"] }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["setup", "progress"] });
  });

  it.each([
    ["ID_ALREADY_USED", 409, "already linked to another PaySplit account"],
    ["NAME_MISMATCH", 422, "doesn't match the name on your PaySplit account"],
    ["ATTEMPTS_EXCEEDED", 429, "today's attempt limit"],
    ["SALARY_ACCOUNT_IDENTITY_NOT_NEEDED", 409, "doesn't need another ID"],
  ])("explains %s and keeps the typed number", async (code, status, copy) => {
    const { user } = setup(NEEDS_ID, { "POST /salary-account/identity": fail(status, code) });
    await user.click(await screen.findByRole("button", { name: "Add BVN or NIN" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: /NIN/ }));
    await user.type(within(dialog).getByRole("textbox", { name: "ID number" }), "22234918239");
    await user.click(within(dialog).getByRole("button", { name: "Submit" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(copy);
    expect(within(dialog).getByRole("textbox", { name: "ID number" })).toHaveValue("22234918239");
  });

  it("returns focus to the trigger on Cancel", async () => {
    const { user } = setup(NEEDS_ID);
    const trigger = await screen.findByRole("button", { name: "Add BVN or NIN" });
    await user.click(trigger);
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});
