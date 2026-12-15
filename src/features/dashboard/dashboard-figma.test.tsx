// What the dashboard takes from the Figma design. Mocked fetch only.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveAccessToken } from "@/lib/auth/token-store";
import { mockApi, renderWithProviders } from "@/test/utils";
import { axisTop } from "./cash-flow-chart";
import { Dashboard } from "./dashboard";

const ok = (body: unknown) => ({ status: 200, body });
const FLOW = { currency: "NGN", buckets: [{ month: "2026-10", wallets: 10_000_000, beneficiaries: 5_000_000 }, { month: "2026-11", wallets: 30_000_000, beneficiaries: 10_000_000 }] };
const ITEMS = [{ id: "t1", description: "Rent Wallet", amount: 20_000_000, direction: "out", status: "completed", createdAt: "2026-11-25T09:05:00Z" }];

const routes = (overrides: Parameters<typeof mockApi>[0] = {}): Parameters<typeof mockApi>[0] => ({
  "GET /auth/me": ok({ user: { id: "u1", email: "ada@example.com", firstName: "Ada" } }),
  "GET /dashboard/summary": ok({
    currency: "NGN",
    salaryAccount: { balance: 25_000_000, accountNumber: "0123452345", status: "active" },
    salaryReceived: { amount: 85_000_000, period: "December" },
    allocated: { amount: 61_250_000, activeRules: 6 },
    wallets: { total: 40_000_050, count: 4 },
    partition: { remaining: 25_000_000, wallets: 50_000_000, beneficiaries: 25_000_000 },
  }),
  "GET /dashboard/cash-flow": ok(FLOW),
  "GET /setup/progress": ok({}),
  "GET /transactions?limit=5": ok({ items: ITEMS, total: 7 }),
  "GET /wallets": ok([
    { id: "w1", name: "Emergency", balance: 1_234_500, accentColor: "teal", category: { id: "c1", name: "Emergency Fund" } },
    { id: "w2", name: "Trip", accentColor: "purple" },
  ]),
  "GET /kyc/status": ok({ status: "approved" }),
  "GET /kyc/countries": ok([]),
  "GET /salary-account": ok({ status: "active", balance: 25_000_000, currency: "NGN", accountNumber: "0123452345", bankName: "Example MFB", accountName: "Ada Obi" }),
  "GET /notifications?limit=5": ok({ unreadCount: 0, items: [] }),
  ...overrides,
});

function open(overrides?: Parameters<typeof mockApi>[0]) {
  const api = mockApi(routes(overrides));
  renderWithProviders(<Dashboard />);
  return { ...api, user: userEvent.setup() };
}

beforeEach(() => saveAccessToken("tok", { rememberMe: false }));

describe("Hide amounts", () => {
  it("hides every amount on the page with one toggle button, and shows them again", async () => {
    const { user } = open();
    await screen.findByText("₦850,000.00");
    await screen.findByText("₦12,345.00");
    await screen.findAllByText(/₦200,000\.00/);
    const eye = screen.getByRole("button", { name: "Hide amounts" });
    expect(eye).toHaveAttribute("aria-pressed", "false");
    await user.click(eye);
    expect(eye).toHaveAttribute("aria-pressed", "true");
    expect(document.body.textContent).not.toMatch(/₦[\d,]/);
    expect(document.body.innerHTML).not.toMatch(/aria-label="[^"]*₦\d/);
    expect(screen.getAllByText("Amount hidden").length).toBeGreaterThan(5);
    await user.click(eye);
    expect(screen.getByText("₦850,000.00")).toBeInTheDocument();
  });
});

describe("Cash flow", () => {
  it.each([[18, "+18%"], [-4.5, "−4.5%"]])("shows the API's change from last month (%s)", async (changePercent, text) => {
    open({ "GET /dashboard/cash-flow": ok({ ...FLOW, monthOverMonth: { current: 1, previous: 1, changePercent } }) });
    expect((await screen.findByText(text)).parentElement).toHaveTextContent(`${text} from last month`);
  });

  it.each([["nothing", undefined], ["a null percent", { current: 0, previous: 0, changePercent: null }]])("says nothing about last month when the API sends %s", async (_name, monthOverMonth) => {
    open({ "GET /dashboard/cash-flow": ok({ ...FLOW, monthOverMonth }) });
    expect(await screen.findByText("Total moved")).toBeInTheDocument();
    expect(screen.queryByText(/from last month/)).not.toBeInTheDocument();
  });

  it("asks the API for the chosen dates and blocks a range that runs backwards", async () => {
    const { user, calls } = open({ "GET /dashboard/cash-flow?from=2026-11-01&to=2026-11-30": ok({ currency: "NGN", buckets: [{ date: "2026-11-25", wallets: 7_000_000, beneficiaries: 0 }] }) });
    await screen.findByText("Total moved");
    const trigger = screen.getByRole("button", { name: "Date range: Last 9 months" });
    await user.click(trigger);
    const form = screen.getByRole("form", { name: "Cash flow dates" });
    const [from, to] = [within(form).getByLabelText("From"), within(form).getByLabelText("To")];
    fireEvent.change(from, { target: { value: "2026-11-30" } });
    fireEvent.change(to, { target: { value: "2026-11-01" } });
    await user.click(within(form).getByRole("button", { name: "Show these dates" }));
    expect(from).toHaveAttribute("aria-invalid", "true");
    expect(calls.filter((call) => call.path.startsWith("/dashboard/cash-flow"))).toHaveLength(1);

    fireEvent.change(from, { target: { value: "2026-11-01" } });
    fireEvent.change(to, { target: { value: "2026-11-30" } });
    await user.click(within(form).getByRole("button", { name: "Show these dates" }));
    expect(await screen.findByText("Nov 25", { selector: "th" })).toBeInTheDocument();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAccessibleName("Date range: Nov 1, 2026 to Nov 30, 2026");
  });

  it("gives the details of each period by keyboard, with one Tab stop", async () => {
    const { user } = open();
    const plot = await screen.findByRole("group", { name: /^Cash flow by period/ });
    const bars = within(plot).getAllByRole("button");
    expect(bars.map((bar) => bar.tabIndex)).toEqual([-1, 0]);
    expect(bars[1]).toHaveAccessibleName("Nov 2026: ₦300,000.00 to Wallets, ₦100,000.00 to Beneficiaries");
    expect(screen.queryByTestId("cash-flow-tooltip")).not.toBeInTheDocument();
    fireEvent.focus(bars[1]);
    bars[1].focus();
    await user.keyboard("{ArrowLeft}");
    expect(bars[0]).toHaveFocus();
    expect(screen.getByTestId("cash-flow-tooltip")).toHaveTextContent("Oct 2026₦100,000.00₦50,000.00");
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("cash-flow-tooltip")).not.toBeInTheDocument();
  });

  it("rounds the axis up to a readable top", () => {
    expect([0, 1, 30_000_000, 21_000_000, 99].map(axisTop)).toEqual([0, 1, 30_000_000, 25_000_000, 100]);
  });
});

describe("Salary partition", () => {
  it("writes what is left in the middle of the ring", async () => {
    open();
    expect(await screen.findByText("25% left")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See Split Rules" })).toHaveAttribute("href", "/split-rules");
  });
});

describe("Recent activity", () => {
  it("filters by tab and by search through the API", async () => {
    const { user, calls } = open({
      "GET /transactions?limit=5&type=wallet": ok({ items: ITEMS, total: 1 }),
      "GET /transactions?limit=5&type=wallet&search=school": ok({ items: [], total: 0 }),
    });
    expect(await screen.findByText("Showing 1 of 7 transactions")).toBeInTheDocument();
    const tabs = screen.getByRole("radiogroup", { name: "Show activity for" });
    await user.click(within(tabs).getByRole("radio", { name: "Wallets" }));
    expect(await screen.findByRole("link", { name: "View all transactions" })).toHaveAttribute("href", "/transactions?type=wallet");
    await user.type(screen.getByRole("searchbox", { name: "Search recent activity" }), "school");
    expect(await screen.findByRole("heading", { name: "No matches" })).toBeInTheDocument();
    // One request for the finished word, not one per letter.
    expect(calls.filter((call) => call.path.includes("search="))).toHaveLength(1);
  });

  it("exports through the CSV download and says so", async () => {
    const save = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:csv");
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    const { user } = open({ "GET /transactions/export": { status: 200, text: "Date,Amount\r\n2026-11-25,1\r\n", contentType: "text/csv" } });
    await user.click(await screen.findByRole("button", { name: "Export transactions as CSV" }));
    await waitFor(() => expect(screen.getAllByText("Statement downloaded.").length).toBeGreaterThan(0));
    expect(save).toHaveBeenCalledOnce();
  });

  it("says why when the export fails", async () => {
    const { user } = open({ "GET /transactions/export": { status: 503, body: { statusCode: 503, message: "down" } } });
    await user.click(await screen.findByRole("button", { name: "Export transactions as CSV" }));
    await waitFor(() => expect(screen.getAllByText(/We couldn't download your statement\./).length).toBeGreaterThan(0));
  });
});

describe("Wallets panel", () => {
  it("lists the Wallets with a link each, and never invents a balance", async () => {
    open();
    const panel = await screen.findByRole("region", { name: "Wallets" });
    expect(await within(panel).findByRole("link", { name: /Emergency.*₦12,345\.00/ })).toHaveAttribute("href", "/wallets/w1");
    expect(within(panel).getByRole("link", { name: /Trip.*Not available/ })).toHaveAttribute("href", "/wallets/w2");
    expect(within(panel).getByRole("link", { name: "View Wallets" })).toHaveAttribute("href", "/destination");
  });
});
