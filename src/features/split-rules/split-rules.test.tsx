import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { routerMock } from "@/test/router-mock";
import { createTestQueryClient, deferred, mockApi, renderWithProviders, type MockResponse, type RecordedCall } from "@/test/utils";
import { SplitRunDetailPage } from "./runs";
import { SplitRulesPage } from "./split-rules-page";

const ok = (body: unknown): MockResponse => ({ status: 200, body });

const RENT = { id: "r-rent", name: "Rent", priority: 1, destinationType: "wallet", walletId: "w-rent", method: "fixed", value: 30_000_000, status: "active", createdAt: "2026-11-02T10:00:00Z" };
const MUM = { id: "r-mum", name: "Mum", priority: 2, destinationType: "beneficiary", beneficiaryId: "b-mum", method: "percentage", value: 10, status: "active" };

/** The main button of the create form. */
const SAVE_NEW = "Activate Split Rule";

type Routes = Record<string, MockResponse | ((call: RecordedCall) => MockResponse | Promise<MockResponse>)>;

function routes(overrides: Routes = {}, rules: unknown[] = [RENT, MUM]): Routes {
  return {
    "GET /split-rules?page=1&limit=100": ok({ data: rules }),
    "GET /split-rules/summary": ok({ baselineSalary: 85_000_000, totalAllocated: 38_500_000, remainder: 46_500_000, currency: "NGN" }),
    "GET /wallets": ok([
      { id: "w-rent", name: "Rent", balance: 0, accentColor: "teal" },
      { id: "w-save", name: "Savings", balance: 120_000, accentColor: "purple" },
    ]),
    "GET /beneficiaries?status=all&page=1&limit=100": ok([{ id: "b-mum", accountName: "Mum Obi", bankName: "GTBank", accountNumber: "******6789", status: "active" }]),
    "GET /split-runs?page=1&limit=10": ok({ data: [], meta: { total: 0 } }),
    "GET /kyc/status": ok({ status: "approved" }),
    "GET /kyc/countries": ok([]),
    "GET /salary-account": ok({ status: "active", balance: 25_000_000, currency: "NGN" }),
    ...overrides,
  };
}

describe("Split Rules page", () => {
  it("shows the required empty states", async () => {
    mockApi(routes({}, []));
    renderWithProviders(<SplitRulesPage />);
    expect(await screen.findByRole("heading", { name: "No Split Rules yet" })).toBeInTheDocument();
    expect(screen.getByText("Split Rules decide where your salary goes, in priority order.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Split Rule" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "No Split Runs yet" })).toBeInTheDocument();
    expect(screen.getByText("Split Runs appear here after your salary arrives or when you choose Run now.")).toBeInTheDocument();
  });

  it("is a table with Figma's columns, and every icon button names its Split Rule", async () => {
    mockApi(routes({}, [{ ...RENT, createdAt: "2026-11-25T09:00:00Z", allocatedThisMonth: 1_000_000 }, MUM]));
    renderWithProviders(<SplitRulesPage />);
    const table = await screen.findByRole("table", { name: "Split Rules in priority order" });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["Rule Name", "Destination", "Method", "Date Created", "Allocated This Month", "Action"]);
    const [, first, second] = within(table).getAllByRole("row");
    expect(within(first).getByText("Nov 25, 2026")).toBeInTheDocument();
    expect(within(first).getByText("₦10,000.00")).toBeInTheDocument();
    expect(within(second).getAllByText("Not available yet")).toHaveLength(2); // no created date or amount, nothing made up
    for (const button of within(first).getAllByRole("button")) expect(button).toHaveAccessibleName(/Rent/);
    expect(within(first).getAllByRole("button")).toHaveLength(5);
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText("Split Rules")).toHaveAttribute("aria-current", "page");
  });

  it("draws the allocation bar in priority order with the percentage note", async () => {
    mockApi(routes());
    renderWithProviders(<SplitRulesPage />);
    const bar = await screen.findByRole("img", { name: /allocated across/ });
    expect(bar).toHaveAccessibleName("₦385,000.00 of ₦850,000.00 allocated across 2 Split Rules. ₦465,000.00 unallocated.");
    expect(screen.getByText(/each percentage Split Rule is applied to the balance left at its turn/)).toBeInTheDocument();
    const items = within(screen.getByRole("table", { name: "Split Rules in priority order" })).getAllByRole("row").slice(1);
    expect(items.map((item) => within(item).getByRole("heading").textContent)).toEqual(["Rent", "Mum"]);
    expect(within(items[1]).getByText("10%")).toBeInTheDocument();
    expect(within(items[1]).getByText("about ₦85,000.00")).toBeInTheDocument();
  });

  it("creates a percentage Split Rule with the API's percent value", async () => {
    const { calls } = mockApi(routes({ "POST /split-rules": { status: 201, body: { rule: { ...RENT, id: "r-new", walletId: "w-save", name: "Savings", priority: 3, method: "percentage", value: 12.5 }, onboarding: {} } } }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Add Split Rule" }));
    const dialog = await screen.findByRole("dialog", { name: "Create Split Rule" });
    expect(within(dialog).getByLabelText("Priority")).toHaveValue("3");
    await user.type(within(dialog).getByLabelText("Split Rule name"), "Savings");
    await user.selectOptions(within(dialog).getByLabelText("Wallet"), "w-save");
    await user.click(within(dialog).getByRole("radio", { name: "Percentage (%)" }));
    await user.type(within(dialog).getByLabelText("Percentage of salary"), "12.5");
    expect(within(dialog).getByText("About ₦106,250.00 of your ₦850,000.00 monthly salary.")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: SAVE_NEW }));

    await waitFor(() => expect(calls.some((call) => call.method === "POST" && call.path === "/split-rules")).toBe(true));
    expect(calls.find((call) => call.method === "POST")?.body).toEqual({
      name: "Savings",
      priority: 3,
      destinationType: "wallet",
      walletId: "w-save",
      method: "percentage",
      value: 12.5,
      status: "active",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("blocks Save when the Split Rules go over the monthly salary", async () => {
    const { calls } = mockApi(routes());
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Add Split Rule" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Split Rule name"), "Car");
    await user.selectOptions(within(dialog).getByLabelText("Wallet"), "w-save");
    await user.type(within(dialog).getByLabelText(/Amount each Payday/), "500000");
    expect(within(dialog).getByText("Over by ₦35,000.00. Reduce a Split Rule to continue.")).toBeInTheDocument();
    // The over banner is not an alert, so it doesn't re-announce on every keystroke.
    expect(within(dialog).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: SAVE_NEW })).toBeDisabled();
    expect(calls.some((call) => call.method === "POST")).toBe(false);
  });

  it("points to the existing Split Rule when a Destination already has one", async () => {
    mockApi(routes());
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Add Split Rule" }));
    const dialog = await screen.findByRole("dialog");
    await user.selectOptions(within(dialog).getByLabelText("Wallet"), "w-rent");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Rent already has a Split Rule");
    await user.click(within(dialog).getByRole("button", { name: "Edit that Split Rule" }));
    expect(await screen.findByRole("dialog", { name: "Edit Split Rule" })).toBeInTheDocument();
    expect(screen.getByLabelText("Split Rule name")).toHaveValue("Rent");
  });

  it("maps a 409 DESTINATION_HAS_RULE and keeps the input", async () => {
    mockApi(routes({ "POST /split-rules": { status: 409, body: { statusCode: 409, code: "DESTINATION_HAS_RULE", message: "conflict" } } }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Add Split Rule" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Split Rule name"), "Savings");
    await user.selectOptions(within(dialog).getByLabelText("Wallet"), "w-save");
    await user.type(within(dialog).getByLabelText(/Amount each Payday/), "1000");
    await user.click(within(dialog).getByRole("button", { name: SAVE_NEW }));
    expect(await within(dialog).findByText("Savings already has a Split Rule")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Split Rule name")).toHaveValue("Savings");
  });

  it("shows Customer copy for a 422 and keeps the dialog open", async () => {
    mockApi(routes({ "POST /split-rules": { status: 422, body: { statusCode: 422, code: "ALLOCATION_EXCEEDS_SALARY", message: "raw" } } }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Add Split Rule" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Split Rule name"), "Savings");
    await user.selectOptions(within(dialog).getByLabelText("Wallet"), "w-save");
    await user.type(within(dialog).getByLabelText(/Amount each Payday/), "1000");
    await user.click(within(dialog).getByRole("button", { name: SAVE_NEW }));
    expect(await within(dialog).findByText("These Split Rules add up to more than your monthly salary.")).toBeInTheDocument();
    expect(within(dialog).queryByText("raw")).not.toBeInTheDocument();
  });

  it("sends method and value together when a percentage changes", async () => {
    const { calls } = mockApi(routes({ "PATCH /split-rules/r-mum": (call) => ok({ ...MUM, ...(call.body as object) }) }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Edit Mum" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Split Rule" });
    const value = within(dialog).getByLabelText("Percentage of salary");
    expect(value).toHaveValue("10");
    await user.clear(value);
    await user.type(value, "15");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.some((call) => call.method === "PATCH")).toBe(true));
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ method: "percentage", value: 15 });
  });

  it("reorders with Move up, keeps focus, and rolls back with a toast on failure", async () => {
    const { calls } = mockApi(routes({
      "PATCH /split-rules/r-mum": ok({ ...MUM, priority: 1 }),
      "PATCH /split-rules/r-rent": { status: 500, body: { statusCode: 500, message: "boom" } },
    }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    const moveUp = await screen.findByRole("button", { name: "Move Mum up" });
    await user.click(moveUp);

    const toasts = await screen.findByRole("list", { name: "Notifications" });
    expect(await within(toasts).findByText(/We couldn't change the order/)).toBeInTheDocument();
    const patches = calls.filter((call) => call.method === "PATCH");
    expect(patches.map((call) => [call.path, call.body])).toEqual([
      ["/split-rules/r-mum", { priority: 1 }],
      ["/split-rules/r-rent", { priority: 2 }],
      ["/split-rules/r-mum", { priority: 2 }], // best-effort revert of the change that succeeded
    ]);
    const items = within(screen.getByRole("table", { name: "Split Rules in priority order" })).getAllByRole("row").slice(1);
    await waitFor(() => expect(items.map((item) => within(item).getByRole("heading").textContent)).toEqual(["Rent", "Mum"]));
  });

  it("moves focus to Move down when a Split Rule reaches the top", async () => {
    const saved: Record<"r-rent" | "r-mum", Record<string, unknown>> = { "r-rent": { ...RENT }, "r-mum": { ...MUM } };
    const patch = (id: keyof typeof saved) => (call: RecordedCall) => {
      saved[id] = { ...saved[id], ...(call.body as object) };
      return ok(saved[id]);
    };
    mockApi(routes({
      "GET /split-rules?page=1&limit=100": () => ok({ data: Object.values(saved) }),
      "PATCH /split-rules/r-mum": patch("r-mum"),
      "PATCH /split-rules/r-rent": patch("r-rent"),
    }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Move Mum up" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Move Mum down" })).toHaveFocus());
  });

  it("opens Create prefilled from ?destinationId", async () => {
    mockApi(routes());
    renderWithProviders(<SplitRulesPage destinationId="w-save" />);
    const dialog = await screen.findByRole("dialog", { name: "Create Split Rule" });
    expect(within(dialog).getByLabelText("Wallet")).toHaveValue("w-save");
    expect(routerMock.replace).toHaveBeenCalledWith("/split-rules", { scroll: false });
  });

  it("opens Edit when ?destinationId already has a Split Rule", async () => {
    mockApi(routes());
    renderWithProviders(<SplitRulesPage destinationId="b-mum" />);
    const dialog = await screen.findByRole("dialog", { name: "Edit Split Rule" });
    expect(within(dialog).getByLabelText("Split Rule name")).toHaveValue("Mum");
  });
});

describe("Run Split Run now", () => {
  it("shows Customer copy when there is nothing to split", async () => {
    mockApi(routes({ "POST /split-runs": { status: 422, body: { statusCode: 422, code: "NOTHING_TO_SPLIT", message: "raw" } } }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Run Split Run now" }));
    const dialog = await screen.findByRole("dialog", { name: "Run Split Run now?" });
    await user.click(within(dialog).getByRole("button", { name: "Run Split Run" }));
    expect(await within(dialog).findByText("There's nothing in your Salary Account to split right now.")).toBeInTheDocument();
  });

  it("links to the Salary Account when it isn't active", async () => {
    mockApi(routes({ "POST /split-runs": { status: 409, body: { statusCode: 409, code: "SALARY_ACCOUNT_NOT_ACTIVE", message: "raw" } } }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Run Split Run now" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Run Split Run" }));
    expect(await within(dialog).findByRole("link", { name: "Check your Salary Account" })).toHaveAttribute("href", "/dashboard");
  });

  it("lists allocated, processing and skipped results", async () => {
    const { calls } = mockApi(routes({
      "POST /split-runs": ok({
        splitRun: { id: "run-9", status: "partially_completed", trigger: "manual", totalAllocated: 30_000_000 },
        transactions: [
          { id: "t1", destinationName: "Rent", destinationType: "wallet", amount: 30_000_000, status: "success" },
          { id: "t2", destinationName: "Mum Obi", destinationType: "beneficiary", amount: 2_500_000, status: "processing" },
        ],
        skipped: [{ ruleId: "r-x", ruleName: "School", requiredAmount: 9_000_000, reason: "Insufficient balance" }],
      }),
    }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Run Split Run now" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Run Split Run" }));
    const dialog = await screen.findByRole("dialog", { name: "Split Run partially completed" });
    expect(within(dialog).getByRole("heading", { name: "Allocated (1)" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Still processing (1)" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Skipped (1)" })).toBeInTheDocument();
    expect(within(dialog).getByText(/There wasn't enough money left in your Salary Account/)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "View Split Run details" })).toHaveAttribute("href", "/split-rules/runs/run-9");
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1); // no automatic retry
  });
});

describe("Split Run detail", () => {
  it("shows a not-found state for SPLIT_RUN_NOT_FOUND", async () => {
    mockApi(routes({ "GET /split-runs/nope": { status: 404, body: { statusCode: 404, code: "SPLIT_RUN_NOT_FOUND", message: "Not found" } } }));
    renderWithProviders(<SplitRunDetailPage id="nope" />);
    expect(await screen.findByRole("heading", { name: "Split Run not found" })).toBeInTheDocument();
  });
});

describe("Split Rules: unclear answers and edge cases", () => {
  const confirmLabel = "I've checked my Split Run history and want to run again.";
  const runButton = (dialog: HTMLElement) => within(dialog).getByRole("button", { name: /^Run Split Run/ });

  it("a 504 is an unknown outcome, refetches history and needs an extra confirmation", async () => {
    const { calls } = mockApi(routes({ "POST /split-runs": { status: 504, body: { statusCode: 504, message: "Gateway timeout" } } }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Run Split Run now" }));
    const dialog = await screen.findByRole("dialog", { name: "Run Split Run now?" });
    await waitFor(() => expect(runButton(dialog)).toBeEnabled());
    const historyBefore = calls.filter((call) => call.path === "/split-runs?page=1&limit=10").length;
    await user.click(runButton(dialog));

    expect(await within(dialog).findByText("We couldn't confirm whether the Split Run started")).toBeInTheDocument();
    await waitFor(() => expect(calls.filter((call) => call.path === "/split-runs?page=1&limit=10").length).toBeGreaterThan(historyBefore));
    const confirm = await within(dialog).findByRole("checkbox", { name: confirmLabel });
    expect(runButton(dialog)).toBeDisabled();
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
    await user.click(confirm);
    await waitFor(() => expect(runButton(dialog)).toBeEnabled());
  });

  it("keeps Run disabled while the history check is in flight", async () => {
    const pending = deferred<MockResponse>();
    let historyCalls = 0;
    mockApi(routes({
      "GET /split-runs?page=1&limit=10": () => (++historyCalls === 1 ? ok({ data: [] }) : pending.promise),
    }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await screen.findByRole("heading", { name: "No Split Runs yet" });
    await user.click(screen.getByRole("button", { name: "Run Split Run now" }));
    const dialog = await screen.findByRole("dialog", { name: "Run Split Run now?" });
    await waitFor(() => expect(runButton(dialog)).toHaveAttribute("aria-busy", "true"));
    expect(runButton(dialog)).toBeDisabled();
    pending.resolve(ok({ data: [] }));
    await waitFor(() => expect(runButton(dialog)).toBeEnabled());
  });

  it("a Split Run in the last few minutes needs an explicit extra confirmation", async () => {
    const { calls } = mockApi(routes({
      "GET /split-runs?page=1&limit=10": () => ok({ data: [{ id: "run-7", status: "completed", trigger: "manual", createdAt: new Date().toISOString() }] }),
      "POST /split-runs": ok({ splitRun: { id: "run-8", status: "completed", trigger: "manual", totalAllocated: 0 }, transactions: [], skipped: [] }),
    }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Run Split Run now" }));
    const dialog = await screen.findByRole("dialog", { name: "Run Split Run now?" });
    expect(await within(dialog).findByRole("link", { name: "View that Split Run" })).toHaveAttribute("href", "/split-rules/runs/run-7");
    expect(runButton(dialog)).toBeDisabled();
    await user.click(within(dialog).getByRole("checkbox", { name: confirmLabel }));
    await user.click(runButton(dialog));
    await screen.findByRole("dialog", { name: "Split Run finished" });
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
    // Focus lands on the result.
    expect(screen.getByText("Here's what this Split Run did.")).toHaveFocus();
  });

  it("keeps the question in place, but locked, during the check on click (a double-click must not land outside)", async () => {
    const pending = deferred<MockResponse>();
    const history = { data: [{ id: "run-7", status: "completed", trigger: "manual", createdAt: new Date().toISOString() }] };
    let clicked = false;
    const { calls } = mockApi(routes({
      "GET /split-runs?page=1&limit=10": () => (clicked ? pending.promise : ok(history)),
      "POST /split-runs": ok({ splitRun: { id: "run-8", status: "completed", trigger: "manual", totalAllocated: 0 }, transactions: [], skipped: [] }),
    }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Run Split Run now" }));
    const dialog = await screen.findByRole("dialog", { name: "Run Split Run now?" });
    await user.click(await within(dialog).findByRole("checkbox", { name: confirmLabel }));
    clicked = true;
    await user.click(runButton(dialog));
    await waitFor(() => expect(runButton(dialog)).toHaveAttribute("aria-busy", "true"));
    const question = within(dialog).getByRole("checkbox", { name: confirmLabel });
    expect(question).toBeChecked();
    expect(question).toBeDisabled();
    expect(within(dialog).getByRole("link", { name: "View that Split Run" })).toBeInTheDocument();
    pending.resolve(ok(history));
    await screen.findByRole("dialog", { name: "Split Run finished" });
    expect(calls.filter((call) => call.method === "POST")).toHaveLength(1);
  });

  it("only success is Allocated; failed, reversed and missing statuses get their own groups", async () => {
    mockApi(routes({
      "POST /split-runs": ok({
        splitRun: { id: "run-9", status: "partially_completed", trigger: "manual", totalAllocated: 30_000_000 },
        transactions: [
          { id: "t1", destinationName: "Rent", amount: 30_000_000, status: "success" },
          { id: "t2", destinationName: "Mum Obi", amount: 2_500_000, status: "failed" },
          { id: "t3", destinationName: "School", amount: 1_000_000, status: "reversed" },
          { id: "t4", destinationName: "Gym", amount: 500_000 },
          { id: "t5", destinationName: "Car", amount: 500_000, status: "mystery" },
        ],
        skipped: [],
      }),
    }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Run Split Run now" }));
    const start = await screen.findByRole("dialog");
    await waitFor(() => expect(runButton(start)).toBeEnabled());
    await user.click(runButton(start));
    const dialog = await screen.findByRole("dialog", { name: "Split Run partially completed" });
    expect(within(dialog).getByRole("heading", { name: "Allocated (1)" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Didn't go through (2)" })).toBeInTheDocument();
    expect(within(dialog).getByRole("heading", { name: "Status unknown (2)" })).toBeInTheDocument();
  });

  it("one unreadable percentage marks only that Split Rule", async () => {
    mockApi(routes({}, [RENT, { ...MUM, value: 12.345 }]));
    renderWithProviders(<SplitRulesPage />);
    const list = await screen.findByRole("table", { name: "Split Rules in priority order" });
    const items = within(list).getAllByRole("row").slice(1);
    expect(items).toHaveLength(2);
    expect(within(within(items[1]).getAllByRole("cell")[1]).getByText("Not available")).toBeInTheDocument();
    expect(await screen.findByText("One Split Rule has an amount we can't read")).toBeInTheDocument();
  });

  it("the allocation card shows an error instead of loading forever when Split Rules fail", async () => {
    mockApi(routes({ "GET /split-rules?page=1&limit=100": { status: 200, body: { message: "ok" } } }));
    renderWithProviders(<SplitRulesPage />);
    expect((await screen.findAllByText("We couldn't load your allocation")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Loading your allocation…")).not.toBeInTheDocument();
  });

  it("an unknown currency code doesn't crash the page", async () => {
    mockApi(routes({ "GET /split-rules/summary": ok({ baselineSalary: 85_000_000, totalAllocated: 38_500_000, remainder: 46_500_000, currency: "NAIRA" }) }));
    renderWithProviders(<SplitRulesPage />);
    expect(await screen.findByRole("img", { name: /allocated across/ })).toBeInTheDocument();
  });

  it("while over the salary, a rename can still be saved", async () => {
    const BIG = { ...RENT, id: "r-big", name: "Big", walletId: "w-save", value: 90_000_000, priority: 3 };
    const { calls } = mockApi(routes({ "PATCH /split-rules/r-big": (call) => ok({ ...BIG, ...(call.body as object) }) }, [RENT, MUM, BIG]));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Edit Big" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Split Rule" });
    expect(within(dialog).getByText(/^Still over by/)).toBeInTheDocument();
    const name = within(dialog).getByLabelText("Split Rule name");
    await user.clear(name);
    await user.type(name, "Big car");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ name: "Big car" }));
  });

  it("while over the salary, raising an amount stays blocked", async () => {
    const BIG = { ...RENT, id: "r-big", name: "Big", walletId: "w-save", value: 90_000_000, priority: 3 };
    mockApi(routes({}, [RENT, MUM, BIG]));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Edit Big" }));
    const dialog = await screen.findByRole("dialog", { name: "Edit Split Rule" });
    const amount = within(dialog).getByLabelText(/Amount each Payday/);
    await user.clear(amount);
    await user.type(amount, "1000000");
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("opens the Split Rule form for the 101st Beneficiary, even with an older list in the cache", async () => {
    const person = (n: number) => ({ id: `b-${n}`, accountName: `Person ${n}`, bankName: "GTBank", accountNumber: "******6789", status: "active" });
    mockApi(routes({
      "GET /beneficiaries?status=all&page=1&limit=100": ok(Array.from({ length: 100 }, (_, i) => person(i + 1))),
      "GET /beneficiaries?status=all&page=2&limit=100": ok([person(101)]),
    }));
    const queryClient = createTestQueryClient();
    queryClient.setQueryData(["beneficiaries", "all"], []);
    renderWithProviders(<SplitRulesPage destinationId="b-101" />, { queryClient });
    const dialog = await screen.findByRole("dialog", { name: "Create Split Rule" });
    expect(within(dialog).getByLabelText("Beneficiary")).toHaveValue("b-101");
    expect(screen.queryByText(/That Destination wasn't found/)).not.toBeInTheDocument();
  });

  it("an unknown ?destinationId is ignored with a notice and never posted", async () => {
    const { calls } = mockApi(routes());
    renderWithProviders(<SplitRulesPage destinationId="nope" />);
    expect(await screen.findByText("That Destination wasn't found")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(calls.some((call) => call.method !== "GET")).toBe(false);
  });

  it("warns when the priority rollback also fails", async () => {
    let mumPatches = 0;
    mockApi(routes({
      "PATCH /split-rules/r-mum": () => (++mumPatches === 1 ? ok({ ...MUM, priority: 1 }) : { status: 500, body: { statusCode: 500, message: "boom" } }),
      "PATCH /split-rules/r-rent": { status: 500, body: { statusCode: 500, message: "boom" } },
    }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Move Mum up" }));
    const toasts = await screen.findByRole("list", { name: "Notifications" });
    expect(await within(toasts).findByText("We couldn't restore the old order. Check your Split Rules before the next Payday.")).toBeInTheDocument();
  });

  it("radio groups have names", async () => {
    mockApi(routes());
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Add Split Rule" }));
    const dialog = await screen.findByRole("dialog");
    for (const radio of within(dialog).getAllByRole("radio")) expect(radio).toHaveAttribute("name");
  });

  it("the Split Run detail error state still has an h1", async () => {
    mockApi(routes({ "GET /split-runs/run-1": { status: 500, body: { statusCode: 500, message: "boom" } } }));
    renderWithProviders(<SplitRunDetailPage id="run-1" />);
    expect(await screen.findByRole("heading", { level: 1, name: "Split Run details" })).toBeInTheDocument();
  });
});

describe("a Split Rule without a status", () => {
  const NO_STATUS = { ...MUM, method: "fixed", value: 20_000_000, status: undefined };

  async function open(overrides: Routes = {}, rules: unknown[] = [RENT, NO_STATUS]) {
    const api = mockApi(routes(overrides, rules));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    const list = await screen.findByRole("table", { name: "Split Rules in priority order" });
    return { ...api, user, list };
  }

  it("shows Status unknown and doesn't claim a total of its own", async () => {
    const { user, list } = await open();
    const row = within(list).getAllByRole("row")[2];
    expect(within(row).getByText("Status unknown")).toBeInTheDocument();
    expect(within(row).queryByText("Active")).not.toBeInTheDocument();
    expect(await screen.findByText("One Split Rule has a status we don't know")).toBeInTheDocument();
    // PaySplit's own figures, not ₦300,000 (left out) or ₦500,000 (counted as active).
    expect(screen.getByText("₦385,000.00")).toBeInTheDocument();
    expect(screen.getByText("₦465,000.00")).toBeInTheDocument();
    expect(screen.getByText("Allocation progress: Not available")).toBeInTheDocument();
    expect(screen.queryByText(/ unallocated$/)).not.toBeInTheDocument();
    expect(screen.queryByText("Unallocated, stays in your Salary Account")).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: /allocated across/ })).toHaveAccessibleName("At least ₦300,000.00 of ₦850,000.00 allocated across 1 Split Rule. The full total isn't available.");

    for (const filter of ["Active", "Paused"]) {
      await user.click(within(screen.getByRole("group", { name: "Split Rule status" })).getByRole("button", { name: filter }));
      expect(screen.queryByRole("heading", { name: "Mum" })).not.toBeInTheDocument();
    }
  });

  it.each([["Pause", "paused"], ["Resume", "active"]])("lets the Customer choose %s instead of guessing a toggle", async (action, status) => {
    const answer = deferred<MockResponse>();
    let saved: string | undefined = undefined;
    const { user, calls } = await open({
      "GET /split-rules?page=1&limit=100": () => ok({ data: [RENT, { ...NO_STATUS, status: saved }] }),
      "PATCH /split-rules/r-mum": () => answer.promise,
    });
    await user.click(screen.getByRole("button", { name: `${action} Mum` }));
    const other = action === "Pause" ? "Resume" : "Pause";
    expect(screen.getByRole("button", { name: `${other} Mum` })).toBeDisabled();
    expect(calls.filter((call) => call.method === "PATCH").map((call) => call.body)).toEqual([{ status }]);
    saved = status;
    answer.resolve(ok({ ...NO_STATUS, status }));
    expect((await screen.findAllByText(action === "Pause" ? "Mum paused." : "Mum resumed.")).length).toBeGreaterThan(0);
    // The status is known now: one button is left, and it has the focus.
    await waitFor(() => expect(screen.queryByRole("button", { name: `${action} Mum` })).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: `${other} Mum` })).toHaveFocus();
    expect(screen.queryByText("One Split Rule has a status we don't know")).not.toBeInTheDocument();
  });

  it("keeps the over-salary block, and never sends a status the Customer didn't choose", async () => {
    const { user, calls } = await open({ "PATCH /split-rules/r-mum": (call) => ok({ ...NO_STATUS, ...(call.body as object) }) });
    await user.click(screen.getByRole("button", { name: "Add Split Rule" }));
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("This preview may be incomplete")).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Amount each Payday/), "600000");
    expect(within(dialog).getByText("Over by at least ₦50,000.00. Reduce a Split Rule to continue.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: SAVE_NEW })).toBeDisabled();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Edit Mum" }));
    dialog = await screen.findByRole("dialog", { name: "Edit Split Rule" });
    await user.type(within(dialog).getByLabelText("Split Rule name"), " Obi");
    await user.click(within(dialog).getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ name: "Mum Obi" }));
  });
});

describe("Split Rules with the API's real answers", () => {
  it("links to KYC when the API asks for it first", async () => {
    mockApi(routes({ "GET /kyc/status": ok({ status: "not_started" }), "POST /split-rules": { status: 403, body: { statusCode: 403, error: "Forbidden", code: "KYC_REQUIRED", message: "raw backend text" } } }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    expect(await screen.findByText("Verify your identity to create a Split Rule")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Add Split Rule" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Split Rule name"), "Savings");
    await user.selectOptions(within(dialog).getByLabelText("Wallet"), "w-save");
    await user.type(within(dialog).getByLabelText(/^Amount/), "100");
    await user.click(within(dialog).getByRole("button", { name: SAVE_NEW }));
    expect(await within(dialog).findByRole("link", { name: "Verify your identity" })).toHaveAttribute("href", "/kyc");
    expect(within(dialog).queryByText(/raw backend text/)).not.toBeInTheDocument();
  });

  it("won't resume a Split Rule that takes the total over the salary", async () => {
    const { calls } = mockApi(routes({}, [RENT, { ...MUM, method: "fixed", value: 80_000_000, status: "paused" }]));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Resume Mum" }));
    const toasts = await screen.findByRole("list", { name: "Notifications" });
    expect(await within(toasts).findByText(/We can't resume Mum. Your active Split Rules would be ₦250,000.00 over your monthly salary/)).toBeInTheDocument();
    expect(calls.some((call) => call.method === "PATCH")).toBe(false);
  });

  it("counts an edited Split Rule with an unknown status as active", async () => {
    const { calls } = mockApi(routes({}, [{ ...RENT, status: undefined }]));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Edit Rent" }));
    const dialog = await screen.findByRole("dialog");
    const amount = within(dialog).getByLabelText(/^Amount/);
    await user.clear(amount);
    await user.type(amount, "2000000");
    expect(await within(dialog).findByText(/can't add up to more than your monthly salary/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Save changes" })).toBeDisabled();
    expect(calls.some((call) => call.method === "PATCH")).toBe(false);
  });

  it("moves focus to the list heading after a delete", async () => {
    let rules = [RENT, MUM];
    mockApi(routes({ "GET /split-rules?page=1&limit=100": () => ok({ data: rules }), "DELETE /split-rules/r-mum": () => { rules = [RENT]; return ok({}); } }));
    const user = userEvent.setup();
    renderWithProviders(<SplitRulesPage />);
    await user.click(await screen.findByRole("button", { name: "Delete Mum" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /^Delete/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete Mum" })).not.toBeInTheDocument());
    expect(document.activeElement).toHaveAttribute("id", "split-rule-list-title");
  });
});
