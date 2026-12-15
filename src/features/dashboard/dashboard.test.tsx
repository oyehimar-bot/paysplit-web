import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { saveAccessToken } from "@/lib/auth/token-store";
import { clearSetupDismissals } from "@/lib/setup-dismissal";
import { deferred, mockApi, type MockResponse, renderWithProviders } from "@/test/utils";
import { Dashboard } from "./dashboard";

const ok = (body: unknown) => ({ status: 200, body });

const SUMMARY = {
  currency: "NGN",
  salaryAccount: { balance: 25_000_000, accountNumber: "0123452345", accountName: "Ada Obi", status: "active" },
  salaryReceived: { amount: 85_000_000, period: "December" },
  allocated: { amount: 61_250_000, activeRules: 6, percentOfSalary: 72 },
  wallets: { total: 40_000_050, count: 4, withTargetCount: 2 },
  nextSplitRun: { date: "2026-12-25", fundStatus: "unavailable" },
  nextPayday: "2026-12-25",
  partition: { remaining: 23_750_000, wallets: 40_000_000, beneficiaries: 21_250_000 },
};

function routes(overrides: Record<string, unknown> = {}) {
  return {
    "GET /auth/me": ok({ user: { id: "u1", email: "ada@example.com", firstName: "Ada" } }),
    "GET /dashboard/summary": ok(SUMMARY),
    "GET /dashboard/cash-flow": ok({ currency: "NGN", buckets: [{ label: "Nov", wallets: 30_000_000, beneficiaries: 10_000_000 }] }),
    "GET /setup/progress": ok({
      onboarding: {
        setupChecklist: { salaryDateSet: true, hasWallet: true, hasBeneficiary: false, hasSplitRule: false, completed: false },
        progress: { signupCompleted: true, kycCompleted: true, setupCompleted: false, percent: 67 },
        nextStep: "beneficiary",
      },
    }),
    "GET /transactions?limit=5": ok({
      items: [
        { id: "t1", description: "Salary credit", amount: 85_000_000, direction: "in", status: "completed", createdAt: "2026-11-25T09:00:00Z" },
        { id: "t2", description: "Rent Wallet", amount: 20_000_000, direction: "out", status: "pending", createdAt: "2026-11-25T09:05:00Z" },
      ],
    }),
    "GET /kyc/status": ok({ status: "approved" }),
    "GET /wallets": ok([]),
    "GET /kyc/countries": ok([]),
    "GET /salary-account": ok({ status: "active", balance: 25_000_000, currency: "NGN", accountNumber: "0123452345", bankName: "Example MFB", accountName: "Ada Obi" }),
    "GET /notifications?limit=5": ok({ unreadCount: 0, items: [] }),
    ...overrides,
  } as Parameters<typeof mockApi>[0];
}

describe("Dashboard", () => {
  it("shows each money figure separately, in exact Minor Units", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi(routes());
    renderWithProviders(<Dashboard />);

    expect(await screen.findByText("Salary Account balance")).toBeInTheDocument();
    expect(screen.getAllByText("₦250,000.00").length).toBeGreaterThan(0); // Salary Account (card + panel)
    expect(screen.getByText("₦850,000.00")).toBeInTheDocument(); // salary received
    expect(screen.getByText("₦612,500.00")).toBeInTheDocument(); // allocated
    expect(screen.getByText("₦400,000.50")).toBeInTheDocument(); // Wallets, kobo kept exact
    expect(screen.getByText("72% of salary")).toBeInTheDocument();
    // Nothing sums Salary Account + Wallets (₦650,000.50) into one "total".
    expect(screen.queryByText("₦650,000.50")).not.toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Split allocation/ })).toHaveAttribute("href", "/split-rules");
  });

  it("links unfinished checklist steps and reports progress accessibly", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi(routes());
    renderWithProviders(<Dashboard />);

    const checklist = await screen.findByRole("region", { name: "Complete your account setup" });
    expect(await within(checklist).findByRole("progressbar", { name: "Setup progress" })).toHaveAttribute("aria-valuenow", "50");
    expect(within(checklist).getByRole("link", { name: /Add your salary and Payday.*done/ })).toHaveAttribute("href", "/setup/income");
    expect(within(checklist).getByRole("link", { name: /Add a Beneficiary.*to do/ })).toHaveAttribute("href", "/destination");
    expect(within(checklist).getByRole("link", { name: /Create a Split Rule/ })).toHaveAttribute("href", "/split-rules");
  });

  it("can dismiss the checklist and bring it back", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi(routes());
    const user = userEvent.setup();
    renderWithProviders(<Dashboard />);
    await screen.findByText("Salary Account balance"); // the Customer is known by now
    await user.click(await screen.findByRole("button", { name: "Dismiss setup checklist" }));
    expect(screen.queryByRole("region", { name: "Complete your account setup" })).not.toBeInTheDocument();
    // Focus follows the swap both ways, instead of falling back to the top of the page.
    expect(screen.getByRole("button", { name: "Show setup checklist" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Show setup checklist" }));
    expect(screen.getByRole("region", { name: "Complete your account setup" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Complete your account setup" })).toHaveFocus();
  });

  it("keeps the dismissed checklist per Customer and forgets it on logout", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi(routes());
    const user = userEvent.setup();
    const first = renderWithProviders(<Dashboard />);
    await waitFor(() => expect(first.queryClient.getQueryData(["auth", "me"])).toBeDefined());
    await user.click(await screen.findByRole("button", { name: "Dismiss setup checklist" }));
    expect(localStorage.getItem("paysplit.setupChecklist.dismissed.u1")).toBe("1");
    first.unmount();

    mockApi(routes({ "GET /auth/me": ok({ user: { id: "u2", email: "ben@example.com", firstName: "Ben" } }) }));
    const second = renderWithProviders(<Dashboard />);
    await waitFor(() => expect(second.queryClient.getQueryData(["auth", "me"])).toBeDefined());
    expect(await screen.findByRole("region", { name: "Complete your account setup" })).toBeInTheDocument();
    second.unmount();

    localStorage.setItem("paysplit.setupChecklist.dismissed", "1"); // the old shared key
    clearSetupDismissals();
    expect(Object.keys(localStorage).filter((key) => key.includes("setupChecklist"))).toEqual([]);
  });

  it("shows no currency symbol until the Customer's currency is known", async () => {
    saveAccessToken("tok", { rememberMe: false });
    const account = deferred<MockResponse>();
    const summary = { ...SUMMARY, currency: undefined };
    mockApi(routes({ "GET /dashboard/summary": ok(summary), "GET /dashboard/cash-flow": ok({ buckets: [] }), "GET /salary-account": () => account.promise }));
    renderWithProviders(<Dashboard />);
    expect((await screen.findAllByText("250,000.00")).length).toBeGreaterThan(0);
    expect(document.body).not.toHaveTextContent("₦");
    expect(document.body).not.toHaveTextContent("NGN");

    account.resolve(ok({ status: "active", balance: 25_000_000, currency: "GBP", accountNumber: "0123452345", bankName: "Example MFB", accountName: "Ada Obi" }));
    expect((await screen.findAllByText("£250,000.00")).length).toBeGreaterThan(0);
    expect(document.body).not.toHaveTextContent("₦");
  });

  it("signs recent activity explicitly instead of by colour alone", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi(routes());
    renderWithProviders(<Dashboard />);
    const region = await screen.findByRole("region", { name: "Recent activity" });
    expect((await within(region).findAllByText("+₦850,000.00")).length).toBeGreaterThan(0);
    expect(within(region).getAllByText("−₦200,000.00").length).toBeGreaterThan(0);
    expect(within(region).getAllByText("Pending").length).toBeGreaterThan(0);
  });

  it("shows empty states for a brand-new Customer", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi(
      routes({
        "GET /dashboard/summary": ok({}),
        "GET /dashboard/cash-flow": ok({ buckets: [] }),
        "GET /transactions?limit=5": ok({ items: [], total: 0 }),
        "GET /kyc/status": ok({ status: "not_started" }),
        "GET /salary-account": ok({ status: "not_issued" }),
      }),
    );
    renderWithProviders(<Dashboard />);
    expect(await screen.findByText("No transactions yet")).toBeInTheDocument();
    expect(screen.getByText("No Split Runs yet")).toBeInTheDocument();
    // An empty summary means "unknown", which is not the same as ₦0 received.
    expect(screen.queryByText("No salary received yet")).not.toBeInTheDocument();
    expect(screen.getByText("Your full salary partition isn't available yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start verification" })).toHaveAttribute("href", "/kyc");
    expect(screen.getByText("Verify your identity first")).toBeInTheDocument();
  });

  it("shows an error with Retry per widget and recovers", async () => {
    saveAccessToken("tok", { rememberMe: false });
    let fail = true;
    mockApi(
      routes({
        "GET /dashboard/cash-flow": () =>
          fail ? { status: 503, body: { message: "down", statusCode: 503 } } : ok({ buckets: [{ label: "Nov", wallets: 100, beneficiaries: 0 }] }),
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<Dashboard />);
    const region = await screen.findByRole("region", { name: "Cash flow" });
    expect(await within(region).findByText("We couldn't load your cash flow")).toBeInTheDocument();
    // Other widgets still render.
    expect(await screen.findByText("₦612,500.00")).toBeInTheDocument();
    fail = false;
    await user.click(within(region).getByRole("button", { name: "Retry" }));
    expect(await within(region).findByText("View as table")).toBeInTheDocument();
  });
});

describe("maskAccountNumber", () => {
  it("shows only the last visible digits, even when the server pre-masks", async () => {
    const { maskAccountNumber } = await import("./summary-cards");
    expect(maskAccountNumber("0123456789")).toBe("•••• 6789");
    expect(maskAccountNumber("012****789")).toBe("•••• 789");
    expect(maskAccountNumber("****")).toBeNull();
    expect(maskAccountNumber(null)).toBeNull();
  });
});

describe("Dashboard with missing amounts", () => {
  it("shows no share of the salary when one part is missing", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi(routes({ "GET /dashboard/summary": ok({ ...SUMMARY, partition: { remaining: 23_750_000, wallets: 40_000_000 } }) }));
    renderWithProviders(<Dashboard />);
    expect(await screen.findByText("Your full salary partition isn't available yet.")).toBeInTheDocument();
  });

  it("marks a missing cash flow amount instead of drawing ₦0", async () => {
    saveAccessToken("tok", { rememberMe: false });
    mockApi(routes({ "GET /dashboard/cash-flow": ok({ currency: "NGN", buckets: [{ label: "Nov", wallets: 30_000_000 }] }) }));
    renderWithProviders(<Dashboard />);
    expect(await screen.findByText(/Some amounts aren't available yet/)).toBeInTheDocument();
  });
});
