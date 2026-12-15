import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { getWallets } from "@/lib/api/wallets";
import { makeQueryClient } from "@/lib/query/client";
import { deferred, mockApi, renderWithProviders, type MockResponse } from "@/test/utils";
import { BeneficiaryDialog } from "./beneficiary-dialog";
import { accountEnding, DestinationPage } from "./destination-page";
import { WalletMoveDialog } from "./wallet-move-dialog";

const NUBAN = "0123456789";
const categoryId = "1bfbd459-e6ff-4907-aaf2-5472b99cbd9d";
const formRoutes = {
  "GET /banks": { status: 200, body: [{ code: "058", name: "GTBank" }] },
  "GET /categories": { status: 200, body: [{ id: categoryId, name: "Savings", slug: "savings" }] },
};
const resolved: MockResponse = { status: 200, body: { bankCode: "058", accountNumber: NUBAN, accountName: "Ada Dabbs" } };

async function fillAccount(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByRole("option", { name: "GTBank" });
  await user.selectOptions(screen.getByLabelText("Bank"), "058");
  await screen.findByRole("option", { name: "Savings" });
  await user.selectOptions(screen.getByLabelText("Category"), categoryId);
  await user.type(screen.getByLabelText("10-digit account number"), NUBAN);
}

function cacheHolds(queryClient: { getMutationCache: () => { getAll: () => { state: { variables?: unknown } }[] } }, text: string) {
  return queryClient.getMutationCache().getAll().some((mutation) => JSON.stringify(mutation.state.variables ?? null).includes(text));
}

describe("BeneficiaryDialog", () => {
  it("drops the raw NUBAN from the mutation cache after a successful Save", async () => {
    mockApi({
      ...formRoutes,
      "POST /beneficiaries/resolve": resolved,
      "POST /beneficiaries": { status: 201, body: { id: "b1", bankCode: "058", accountNumber: NUBAN, accountName: "Ada Dabbs", status: "active" } },
    });
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<BeneficiaryDialog open onOpenChange={onOpenChange} />, { queryClient: makeQueryClient() });
    await fillAccount(user);
    await screen.findByText("Ada Dabbs");
    expect(cacheHolds(queryClient, NUBAN)).toBe(true);

    await user.click(screen.getByRole("button", { name: /^Save$/ }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    await waitFor(() => expect(cacheHolds(queryClient, NUBAN)).toBe(false));
  });

  it("Save while the name check is running sets a field error instead of doing nothing", async () => {
    const pending = deferred<MockResponse>();
    const { calls } = mockApi({ ...formRoutes, "POST /beneficiaries/resolve": () => pending.promise });
    const user = userEvent.setup();
    renderWithProviders(<BeneficiaryDialog open onOpenChange={() => undefined} />);
    await fillAccount(user);
    expect(await screen.findByText("Checking account details…")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Save$/ }));
    expect(await screen.findByText("Wait while we confirm the account name.")).toBeInTheDocument();
    expect(screen.getByLabelText("10-digit account number")).toHaveFocus();
    expect(calls.some((call) => call.method === "POST" && call.path === "/beneficiaries")).toBe(false);
    pending.resolve(resolved);
    await screen.findByText("Ada Dabbs");
  });

  it("a 503 offers Try again, clears the old error while retrying, then shows the name", async () => {
    let attempt = 0;
    const second = deferred<MockResponse>();
    mockApi({
      ...formRoutes,
      "POST /beneficiaries/resolve": () => (++attempt === 1
        ? { status: 503, body: { statusCode: 503, code: "BANK_LOOKUP_UNAVAILABLE", message: "upstream down" } }
        : second.promise),
    });
    const user = userEvent.setup();
    renderWithProviders(<BeneficiaryDialog open onOpenChange={() => undefined} />);
    await fillAccount(user);
    expect(await screen.findByText(/bank account lookup isn't working right now/)).toBeInTheDocument();
    expect(screen.queryByText(/upstream down/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.queryByText(/bank account lookup isn't working/)).not.toBeInTheDocument();
    expect(screen.getByText("Checking account details…")).toBeInTheDocument();
    second.resolve(resolved);
    expect(await screen.findByText("Ada Dabbs")).toBeInTheDocument();
    expect(attempt).toBe(2);
  });

  it("a 422 asks the Customer to check the number and offers no Try again", async () => {
    mockApi({
      ...formRoutes,
      "POST /beneficiaries/resolve": { status: 422, body: { statusCode: 422, code: "ACCOUNT_NOT_FOUND", message: "nope" } },
    });
    const user = userEvent.setup();
    renderWithProviders(<BeneficiaryDialog open onOpenChange={() => undefined} />);
    await fillAccount(user);
    expect(await screen.findByText(/couldn't find an account with that number/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /^Save$/ }));
    expect(await screen.findByText("We couldn't confirm this account. Check the bank and number.")).toBeInTheDocument();
  });

  it("keeps one live region mounted, and a reopened dialog shows no old result", async () => {
    mockApi({ ...formRoutes, "POST /beneficiaries/resolve": resolved });
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(true);
      return <><button type="button" onClick={() => setOpen(true)}>Reopen</button><BeneficiaryDialog open={open} onOpenChange={setOpen} /></>;
    }
    renderWithProviders(<Harness />);
    const region = document.querySelector("[role=dialog] [aria-live=polite]");
    expect(region).toBeInTheDocument();
    await fillAccount(user);
    await screen.findByText("Ada Dabbs");
    expect(document.querySelector("[role=dialog] [aria-live=polite]")).toBe(region);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Reopen" }));
    await screen.findByRole("dialog");
    expect(screen.queryByText("Ada Dabbs")).not.toBeInTheDocument();
  });
});

describe("WalletMoveDialog", () => {
  const wallet = { id: "w-1", name: "Rent", balance: null, targetAmount: null, progressPercent: null, accentColor: null, categoryId: null, categoryName: null } as never;

  it("an unknown balance is not ₦0; the amount goes to the server to check", async () => {
    const { calls } = mockApi({ "POST /wallets/w-1/move": { status: 200, body: { success: true } } });
    const user = userEvent.setup();
    renderWithProviders(<WalletMoveDialog open wallet={wallet} onOpenChange={() => undefined} />);
    expect(screen.getByText(/Balance not available right now/)).toBeInTheDocument();
    expect(screen.queryByText(/0\.00/)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText(/Amount/), "1000.50");
    await user.click(screen.getByRole("button", { name: "Move money" }));
    await waitFor(() => expect(calls.find((call) => call.path === "/wallets/w-1/move")?.body).toEqual({ amount: 100050 }));
  });

  it("a successful move refreshes the Salary Account balance", async () => {
    mockApi({ "POST /wallets/w-1/move": { status: 200, body: { success: true } } });
    const user = userEvent.setup();
    const { queryClient } = renderWithProviders(<WalletMoveDialog open wallet={{ ...(wallet as object), balance: 500000 } as never} onOpenChange={() => undefined} />);
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    await user.type(screen.getByLabelText(/Amount/), "10");
    await user.click(screen.getByRole("button", { name: "Move money" }));
    await waitFor(() => expect(invalidate).toHaveBeenCalledWith({ queryKey: ["salary-account"] }));
  });
});

describe("Destinations page", () => {
  it("after WALLET_NOT_EMPTY the primary action is Move money, which opens Move with the latest balance", async () => {
    mockApi({
      "GET /wallets": { status: 200, body: [{ id: "w-1", name: "Rent", balance: 250000, targetAmount: null, accentColor: "green" }] },
      "GET /wallets/activity?direction=all&page=1&limit=10": { status: 200, body: [] },
      "DELETE /wallets/w-1": { status: 409, body: { statusCode: 409, code: "WALLET_NOT_EMPTY", message: "not empty" } },
    });
    const user = userEvent.setup();
    renderWithProviders(<DestinationPage />);
    await user.click(await screen.findByRole("button", { name: /Delete/ }));
    const confirm = await screen.findByRole("dialog");
    await user.click(within(confirm).getByRole("button", { name: "Delete Wallet" }));
    expect(await within(confirm).findByText("Move the Wallet balance first")).toBeInTheDocument();
    expect(within(confirm).queryByRole("button", { name: "Delete Wallet" })).not.toBeInTheDocument();

    await user.click(within(confirm).getByRole("button", { name: "Move money" }));
    const move = await screen.findByRole("dialog", { name: "Move to Salary Account" });
    expect(within(move).getByText(/2,500\.00/)).toBeInTheDocument();
  });

  it("shows 'Account number hidden' when no last four digits are known", () => {
    expect(accountEnding("••••")).toBe("Account number hidden");
    expect(accountEnding(null)).toBe("Account number hidden");
    expect(accountEnding("•••• 6789")).toBe("Account ending 6789");
  });

  it("a reported progress of 1 means 1%, not 100%", async () => {
    mockApi({ "GET /wallets": { status: 200, body: [{ id: "w-1", name: "Rent", balance: 100, targetAmount: 10000, progressPercent: 1 }] } });
    const [first] = await getWallets();
    expect(first?.progressPercent).toBe(1);
  });
});

describe("Destination page", () => {
  const WALLET = { id: "w1", name: "Rent", balance: 5_000_000, targetAmount: 10_000_000, progress: 50, accentColor: "teal", category: { id: categoryId, name: "Savings" } };
  const MUM = { id: "b1", accountName: "Ngozi Obi", bankName: "GTBank", accountNumber: "******6789" };
  const page = {
    ...formRoutes,
    "GET /wallets/accent-colors": { status: 200, body: ["teal"] },
    "GET /wallets": { status: 200, body: [WALLET] },
    "GET /beneficiaries": { status: 200, body: [MUM] },
    "GET /wallets/activity": { status: 200, body: { items: [], total: 0 } },
    "GET /kyc/status": { status: 200, body: { status: "approved" } },
    "GET /salary-account": { status: 200, body: { status: "active", balance: 0, currency: "NGN" } },
  };
  const routesFor = (over: Parameters<typeof mockApi>[0] = {}) => {
    const routes: Parameters<typeof mockApi>[0] = { ...page, ...over };
    // Lists are asked for with different queries; the answer is the same.
    for (const query of ["?status=all&page=1&limit=100", "?status=all", "?page=1&limit=100"]) routes[`GET /beneficiaries${query}`] ??= routes["GET /beneficiaries"];
    for (const query of ["?page=1&limit=10", "?filter=all&page=1&limit=10", "?page=1&limit=10&filter=all"]) routes[`GET /wallets/activity${query}`] ??= routes["GET /wallets/activity"];
    return routes;
  };

  it("has a breadcrumb, a created date only when the API sends one, and an icon per category", async () => {
    mockApi(routesFor({ "GET /wallets": { status: 200, body: [{ ...WALLET, createdAt: "2026-11-25T09:00:00Z" }, { ...WALLET, id: "w2", name: "Trip", category: { id: "x", name: "Vacation" } }, { ...WALLET, id: "w3", name: "Other", category: { id: "y", name: "Something new" } }] } }));
    renderWithProviders(<DestinationPage />);
    const trail = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(trail).getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/dashboard");
    expect(within(trail).getByText("Destinations")).toHaveAttribute("aria-current", "page");
    expect(await screen.findAllByText(/^Created /)).toHaveLength(1);
    expect(screen.getByText("Created Nov 25, 2026")).toBeInTheDocument();
    expect(Array.from(document.querySelectorAll("[data-category-icon]"), (icon) => icon.getAttribute("data-category-icon"))).toEqual(["savings", "vacation", "wallet"]);
  });

  it("filters Wallet activity with All, Money in and Money out", async () => {
    const { calls } = mockApi(routesFor());
    const user = userEvent.setup();
    renderWithProviders(<DestinationPage />);
    const tabs = await screen.findByRole("radiogroup", { name: "Activity type" });
    expect(within(tabs).getAllByRole("radio").map((tab) => (tab as HTMLInputElement).value)).toEqual(["all", "in", "out"]);
    await user.click(within(tabs).getByRole("radio", { name: "Money out" }));
    await waitFor(() => expect(calls.some((call) => call.path.startsWith("/wallets/activity") && call.path.includes("out"))).toBe(true));
  });

  it("shows no progress, instead of 0%, when the balance is missing", async () => {
    mockApi(routesFor({ "GET /wallets": { status: 200, body: [{ ...WALLET, balance: null, progress: null }] } }));
    renderWithProviders(<DestinationPage />);
    expect(await screen.findByText("Progress not available yet")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("deletes a Wallet, says so, and moves focus to the list heading", async () => {
    let wallets = [WALLET, { ...WALLET, id: "w2", name: "Trip" }];
    mockApi(routesFor({ "GET /wallets": () => ({ status: 200, body: wallets }), "DELETE /wallets/w2": () => { wallets = [WALLET]; return { status: 200, body: {} }; } }));
    const user = userEvent.setup();
    renderWithProviders(<DestinationPage />);
    await user.click(await screen.findByRole("button", { name: "Delete Trip" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Delete/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete Trip" })).not.toBeInTheDocument());
    expect(document.activeElement).toHaveAttribute("id", "wallet-list-title");
    expect(screen.getAllByText("Trip deleted.").length).toBeGreaterThan(0);
  });

  it("saves a Wallet and confirms it", async () => {
    const { calls } = mockApi(routesFor({ "PATCH /wallets/w1": { status: 200, body: { ...WALLET, name: "Rents" } } }));
    const user = userEvent.setup();
    renderWithProviders(<DestinationPage />);
    await user.click(await screen.findByRole("button", { name: "Edit Rent" }));
    await screen.findByRole("option", { name: "Savings" });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Category")).toHaveValue(categoryId);
    await user.type(within(dialog).getByLabelText("Wallet name"), "s");
    // The button sits outside the form, so it must be linked to it for Enter to work (e2e presses the key).
    const save = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Save" });
    expect(save.type).toBe("submit");
    expect(save.form).toBe(dialog.querySelector("form"));
    await user.click(save);
    await waitFor(() => expect(calls.some((call) => call.method === "PATCH")).toBe(true));
    expect((await screen.findAllByText("Rents saved.")).length).toBeGreaterThan(0);
  });

  it("confirms a move with the exact amount", async () => {
    mockApi(routesFor({ "POST /wallets/w1/move": { status: 200, body: { ...WALLET, balance: 4_990_000 } } }));
    const user = userEvent.setup();
    renderWithProviders(<DestinationPage />);
    await user.click(await screen.findByRole("button", { name: "Move money from Rent" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox"), "100");
    await user.click(within(dialog).getByRole("button", { name: /^Move/ }));
    expect((await screen.findAllByText("₦100.00 moved to your Salary Account.")).length).toBeGreaterThan(0);
  });

  it("offers both Pause and Resume while a Beneficiary's status is unknown", async () => {
    const { calls } = mockApi(routesFor({ "PATCH /beneficiaries/b1": { status: 200, body: { ...MUM, status: "paused" } } }));
    const user = userEvent.setup();
    renderWithProviders(<DestinationPage />);
    await user.click(await screen.findByRole("button", { name: "Beneficiaries" }));
    expect(await screen.findByRole("button", { name: "Resume Ngozi Obi" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pause Ngozi Obi" }));
    await waitFor(() => expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ status: "paused" }));
  });

  it("links to KYC when the API asks for it before a Beneficiary", async () => {
    mockApi({ ...formRoutes, "POST /beneficiaries/resolve": { status: 403, body: { statusCode: 403, error: "Forbidden", code: "KYC_REQUIRED", message: "raw backend text" } } });
    const user = userEvent.setup();
    renderWithProviders(<BeneficiaryDialog open onOpenChange={() => undefined} />);
    await fillAccount(user);
    expect(await screen.findByRole("link", { name: "Verify your identity" })).toHaveAttribute("href", "/kyc");
    expect(screen.queryByText(/raw backend text/)).not.toBeInTheDocument();
  });
});
