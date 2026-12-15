// Transactions, CSV statement and receipt. Mocked fetch only.
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiCsv } from "@/lib/api/client";
import { saveAccessToken } from "@/lib/auth/token-store";
import { deferred, mockApi, renderWithProviders, type MockResponse, type RecordedCall } from "@/test/utils";
import { dateRangeError, parseListState } from "./filters";
import { outcomeOf } from "./format";
import { TransactionDetailPage } from "./transaction-detail";
import { TransactionsPage } from "./transactions-page";

type Answer = (call: RecordedCall) => MockResponse | Promise<MockResponse>;
const row = (over: object = {}) => ({
  id: "t1", reference: "PS-REF-1", description: "Rent", type: "beneficiary_transfer", direction: "out", amount: 1_250_050,
  currency: "NGN", status: "success", createdAt: "2026-03-05T23:30:00Z", source: "Salary Account",
  destination: { name: "Musa Bello", bankName: "GTBank", accountNumber: "0123456789" }, ...over,
});
const page = (items: object[], total = items.length): MockResponse => ({ status: 200, body: { items, total } });

/** Any query string reaches the same mocked answer; the recorded path shows what was asked. */
function setup(answer: Answer, ui = <TransactionsPage />, url = "/transactions") {
  window.history.replaceState(null, "", url);
  saveAccessToken("tok", { rememberMe: false });
  const api = mockApi(new Proxy({}, {
    get: (_target, key: string) => (call: RecordedCall) =>
      key.startsWith("GET /transactions") ? answer(call) : { status: 404, body: { message: "not mocked" } },
  }));
  const { queryClient } = renderWithProviders(ui);
  const asked = () => api.calls.filter((call) => call.path.startsWith("/transactions?")).map((call) => call.path.slice("/transactions?page=1&limit=20".length));
  return { ...api, asked, queryClient, user: userEvent.setup() };
}
const table = () => within(screen.getByRole("table", { name: "Transactions, newest first" }));

describe("Transactions list", () => {
  it("shows every row as a table row and as a card, with masked account numbers and Lagos time", async () => {
    setup(() => page([row(), row({ id: "t2", description: "March salary", type: "salary_credit", direction: "in", amount: 45_000_000 })]));
    expect(await screen.findByText("2 transactions")).toBeInTheDocument();
    expect(table().getAllByRole("row")).toHaveLength(3);
    const cards = screen.getAllByRole("list").find((list) => list.className.includes("lg:hidden"))!;
    for (const view of [table(), within(cards)]) {
      expect(view.getByRole("link", { name: "Rent" })).toHaveAttribute("href", "/transactions/t1");
      expect(view.getAllByText(/Musa Bello, GTBank, .*6789/)).toHaveLength(2);
      expect(view.getByText(/[-−]₦12,500\.50/)).toBeInTheDocument();
      expect(view.getByText(/\+₦450,000\.00/)).toBeInTheDocument();
      expect(view.getAllByText(/6 Mar 2026|Mar 6, 2026/)).toHaveLength(2); // 23:30 UTC is the next day in Lagos
    }
    expect(document.body.textContent).not.toContain("0123456789");
  });

  it("sends each filter to the API and keeps it in the address bar", async () => {
    const { user, asked } = setup(() => page([row()]));
    await screen.findByText("1 transaction");
    expect(asked()).toEqual([""]);
    await user.click(screen.getByRole("radio", { name: "Beneficiaries" }));
    await user.selectOptions(screen.getByLabelText("Direction"), "out");
    await user.selectOptions(screen.getByLabelText("Status"), "failed");
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-03-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-03-31" } });
    await user.type(screen.getByLabelText("Search"), " rent & food {Enter}");
    await waitFor(() => expect(asked().at(-1)).toBe("&type=beneficiary&direction=out&status=failed&search=rent+%26+food&from=2026-03-01&to=2026-03-31"));
    expect(window.location.search).toBe("?type=beneficiary&direction=out&status=failed&from=2026-03-01&to=2026-03-31");
    await user.click(await screen.findByRole("button", { name: "Clear filters" }));
    expect(window.location.search).toBe("");
    expect(screen.getByLabelText("Search")).toHaveValue("");
    expect(screen.getByRole("heading", { name: "All transactions" })).toHaveFocus();
  });

  it("waits for a pause in typing instead of asking per letter", async () => {
    const { user, asked } = setup(() => page([row()]));
    await screen.findByText("1 transaction");
    await user.type(screen.getByLabelText("Search"), "rent");
    await waitFor(() => expect(asked()).toEqual(["", "&search=rent"]));
  });

  it("keeps the search text out of the address bar, but through a reload and Back", async () => {
    const { user, asked } = setup(() => page([row()]), undefined, "/transactions?type=wallet");
    await screen.findByText("1 transaction");
    await user.type(screen.getByLabelText("Search"), "0123456789{Enter}");
    await waitFor(() => expect(asked().at(-1)).toBe("&type=wallet&search=0123456789"));
    expect(window.location.href).not.toContain("0123456789");
    cleanup(); // the page goes away; the history entry stays
    renderWithProviders(<TransactionsPage />);
    expect(screen.getByLabelText("Search")).toHaveValue("0123456789");
    await user.click(await screen.findByRole("button", { name: "Clear filters" }));
    expect(JSON.stringify(window.history.state)).not.toContain("0123456789");
  });

  it("ignores search text from an old link, takes it out of the address bar, and never mixes it with other filters", async () => {
    const { asked } = setup(() => page([row()]), undefined, "/transactions?search=Musa+Bello&type=wallet");
    await screen.findByText("1 transaction");
    expect(asked()).toEqual(["&type=wallet"]);
    expect(screen.getByLabelText("Search")).toHaveValue("");
    expect(window.location.search).toBe("?type=wallet");
    cleanup();
    window.history.replaceState({ paysplitSearch: { query: "type=salary", text: "Musa" } }, "", "/transactions?type=wallet");
    renderWithProviders(<TransactionsPage />);
    expect(screen.getByLabelText("Search")).toHaveValue("");
  });

  it.each([100.5, "12500.50", 1e20])("an unusable amount (%s) costs only its own row", async (amount) => {
    setup(() => page([row(), row({ id: "t2", description: "Broken", amount }), row({ id: "t3", description: "Other" })]));
    expect(await screen.findByText("3 transactions")).toBeInTheDocument();
    const broken = within(table().getByRole("row", { name: /Broken/ }));
    expect(broken.getByText("Not available yet")).toBeInTheDocument();
    expect(table().getAllByText(/12,500\.50/)).toHaveLength(2);
  });

  it("doesn't choose between amounts that contradict each other", async () => {
    setup(() => page([row({ signedAmount: 1_250_050 }), row({ id: "t2", description: "Two sizes", signedAmount: -100 })]));
    await screen.findByText("2 transactions");
    expect(table().getByText("₦12,500.50")).toBeInTheDocument(); // out, but signed as in: no sign
    expect(within(table().getByRole("row", { name: /Two sizes/ })).getByText("Not available yet")).toBeInTheDocument();
  });

  it("says every outcome in one live region and why the download is off", async () => {
    let answer = page([row()]);
    const { user } = setup(() => answer);
    await screen.findByText("1 transaction");
    const live = within(screen.getByRole("region", { name: "All transactions" })).getByRole("status");
    const download = screen.getByRole("button", { name: /Download CSV/ });
    expect(live).toHaveTextContent("1 transaction");
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-04-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-03-01" } });
    await waitFor(() => expect(live).toHaveTextContent("The start date must be on or before the end date."));
    expect(download).toBeDisabled();
    expect(download).toHaveAccessibleDescription("Correct the dates to download a statement.");
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "" } });
    answer = page([]);
    await user.selectOptions(screen.getByLabelText("Status"), "failed");
    await waitFor(() => expect(live).toHaveTextContent("No matches"));
    expect(download).toHaveAccessibleDescription("Nothing matches, so there is nothing to download.");
    answer = { status: 200, body: { success: true } };
    await user.selectOptions(screen.getByLabelText("Status"), "pending");
    await waitFor(() => expect(live).toHaveTextContent("We couldn't load your transactions."));
    expect(live).toBeInTheDocument(); // the same element all along
    expect(download).toHaveAccessibleDescription("You can download a statement once your transactions load.");
  });

  it("keeps the list when a refresh in the background fails", async () => {
    let answer = page([row()]);
    const { queryClient } = setup(() => answer);
    await screen.findByText("1 transaction");
    answer = { status: 500, body: {} };
    await act(() => queryClient.invalidateQueries());
    expect(await screen.findByText("We couldn't refresh your transactions")).toBeInTheDocument();
    expect(table().getByRole("link", { name: "Rent" })).toBeInTheDocument();
  });

  it("explains a reversed date range and doesn't send it", async () => {
    const { asked } = setup(() => page([row()]));
    await screen.findByText("1 transaction");
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-04-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-03-01" } });
    expect(await screen.findByText("The start date must be on or before the end date.")).toBeInTheDocument();
    expect(screen.getByLabelText("From")).toBeInvalid();
    expect(screen.getByLabelText("To")).toBeInvalid();
    expect(asked()).toEqual([""]);
  });

  it("opens with the filters from the address bar and ignores values it doesn't know", async () => {
    const { asked } = setup(() => page([row()]), undefined, "/transactions?type=wallet&status=hacked&direction=<b>&from=2026-02-31&page=-4");
    await screen.findByText("1 transaction");
    expect(asked()).toEqual(["&type=wallet"]);
    expect(screen.getByRole("radio", { name: "Wallets" })).toBeChecked();
  });

  it("pages through the list and goes back to page 1 when a filter changes", async () => {
    const { user, calls } = setup((call) => page([row({ description: call.path.includes("page=2") ? "Older one" : "Newer one" })], 41));
    const pager = within(await screen.findByRole("navigation", { name: "Transaction pages" }));
    expect(pager.getByText("Page 1 of 3")).toBeInTheDocument();
    expect(pager.getByRole("button", { name: "Newer" })).toBeDisabled();
    await user.click(pager.getByRole("button", { name: "Older" }));
    expect((await screen.findAllByText("Older one")).length).toBe(2);
    expect(window.location.search).toBe("?page=2");
    expect(screen.getByRole("heading", { name: "All transactions" })).toHaveFocus();
    await user.selectOptions(screen.getByLabelText("Direction"), "in");
    await waitFor(() => expect(calls.at(-1)!.path).toBe("/transactions?page=1&limit=20&direction=in"));
  });

  it("says whether there is nothing yet, nothing that matches, or a problem", async () => {
    let answer = page([]);
    const { user } = setup(() => answer);
    expect(await screen.findByRole("heading", { name: "No transactions yet" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Download CSV/ })).toBeDisabled();
    await user.selectOptions(screen.getByLabelText("Status"), "failed");
    expect(await screen.findByRole("heading", { name: "No matches" })).toBeInTheDocument();
    answer = { status: 200, body: { success: true } };
    await user.selectOptions(screen.getByLabelText("Status"), "pending");
    expect(await screen.findByText("We couldn't load your transactions")).toBeInTheDocument();
    expect(screen.queryByText("No matches")).not.toBeInTheDocument();
    answer = page([row()]);
    await user.click(screen.getByRole("button", { name: /Try again|Retry/ }));
    expect(await screen.findByText("1 transaction")).toBeInTheDocument();
  });

  it("never guesses a direction, and links only rows the API can open", async () => {
    setup(() => page([row({ id: undefined, direction: undefined })]));
    await screen.findByText("1 transaction");
    expect(table().getByText("₦12,500.50")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Rent" })).not.toBeInTheDocument();
  });
});

describe("CSV statement", () => {
  const CSV = "reference,amount\r\nPS-REF-1,-12500.50\r\n";
  const saved: { name: string; blob: Blob }[] = [];
  beforeEach(() => {
    saved.length = 0;
    let blob = new Blob();
    vi.spyOn(URL, "createObjectURL").mockImplementation((value) => { blob = value as Blob; return "blob:csv"; });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, blob }); });
  });
  const exportOr = (csv: MockResponse | (() => Promise<MockResponse>), total = 1): Answer => (call) =>
    call.path.startsWith("/transactions/export") ? (typeof csv === "function" ? csv() : csv) : page([row()], total);

  it("downloads what is filtered, as Excel-safe UTF-8, exactly as the API sent it", async () => {
    const { user, calls } = setup(exportOr({ status: 200, text: CSV, contentType: "text/csv" }), undefined, "/transactions?type=wallet&from=2026-03-01&to=2026-03-31&page=2");
    await user.click(await screen.findByRole("button", { name: /Download CSV/ }));
    expect(await screen.findAllByText("Statement downloaded.")).not.toHaveLength(0);
    expect(calls.at(-1)!.path).toBe("/transactions/export?type=wallet&from=2026-03-01&to=2026-03-31");
    expect(saved[0].name).toBe("paysplit-statement-2026-03-01-to-2026-03-31.csv");
    const bytes = await new Promise<Uint8Array>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
      reader.readAsArrayBuffer(saved[0].blob);
    });
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes.slice(3))).toBe(CSV);
  });

  it("asks once while the file is being prepared", async () => {
    const answer = deferred<MockResponse>();
    const { user, calls } = setup(exportOr(() => answer.promise));
    const button = await screen.findByRole("button", { name: /Download CSV/ });
    await waitFor(() => expect(button).toBeEnabled());
    await user.dblClick(button);
    expect(calls.filter((call) => call.path.startsWith("/transactions/export"))).toHaveLength(1);
    await act(async () => answer.resolve({ status: 200, text: CSV, contentType: "text/csv" }));
    await waitFor(() => expect(saved).toHaveLength(1));
  });

  it.each([
    ["a login page", { status: 200, text: "<!doctype html><p>Log in</p>", contentType: "text/html" }],
    ["JSON", { status: 200, body: { success: false } }],
    ["a plain-text error", { status: 200, text: "Sorry, something went wrong, try later", contentType: "text/plain" }],
    ["nothing", { status: 200, text: "", contentType: "text/csv" }],
    ["an error", { status: 500, body: {} }],
  ] as [string, MockResponse][])("never saves %s as a statement", async (_name, response) => {
    const { user } = setup(exportOr(response));
    const button = await screen.findByRole("button", { name: /Download CSV/ });
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(await screen.findByText("We couldn't download your statement")).toBeInTheDocument();
    expect(saved).toHaveLength(0);
  });

  it("says so when there are more rows than one file holds", async () => {
    setup(exportOr({ status: 200 }, 5_001));
    expect(await screen.findByText("A statement holds up to 5,000 rows")).toBeInTheDocument();
  });

  it("apiCsv sends the token and asks for CSV", async () => {
    saveAccessToken("tok", { rememberMe: false });
    const { calls } = mockApi({ "GET /x": { status: 200, text: "a,b", contentType: "text/csv" } });
    await expect(apiCsv("/x")).resolves.toBe("a,b");
    expect(calls[0].headers).toMatchObject({ authorization: "Bearer tok", accept: "text/csv" });
  });
});

describe("Transaction details and receipt", () => {
  const detail = (over: object = {}) => setup(() => ({ status: 200, body: row(over) }), <main><TransactionDetailPage id="t1" /></main>);

  it("prints a receipt that is a direct child of main, with its buttons hidden", async () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => undefined);
    const { user } = detail({ fee: 5_000, splitRuleName: "Monthly", splitRunId: "r1", providerReference: "PRV-9" });
    const receipt = await screen.findByRole("article", { name: "Receipt" });
    expect(receipt.matches("main > [data-receipt]")).toBe(true);
    for (const text of [/12,500\.50/, "PS-REF-1", /Musa Bello, GTBank/, "₦50.00", "Monthly", "PRV-9", "Successful"]) expect(within(receipt).getByText(text)).toBeInTheDocument();
    expect(receipt.textContent).not.toContain("0123456789");
    const button = screen.getByRole("button", { name: "Print or save as PDF" });
    expect(button.closest('[data-print="hide"]')).not.toBeNull();
    expect(receipt.querySelector("button")).toBeNull();
    await user.click(button);
    expect(print).toHaveBeenCalledTimes(1);
  });

  it("the print styles hide the navigation, the header and everything outside the receipt", () => {
    const css = readFileSync("src/styles/tokens.css", "utf8");
    const printCss = css.slice(css.indexOf("@media print"));
    for (const selector of ["nav", "header[data-app-header]", '[data-print="hide"]', "[data-receipt]"]) expect(printCss).toContain(selector);
  });

  it.each([
    ["pending", "This transaction isn't final yet"],
    ["failed", "This transaction didn't go through"],
    ["reversed", "This transaction was reversed"],
    ["on_hold", "We can't confirm this transaction yet"],
  ])("%s is never shown as a receipt", async (status, title) => {
    detail({ status });
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Print/ })).not.toBeInTheDocument();
  });

  it("a missing fee isn't shown as zero", async () => {
    detail();
    await screen.findByRole("article");
    expect(screen.queryByText("Fee")).not.toBeInTheDocument();
  });

  it("a fee it can't read is only missing from its own line", async () => {
    detail({ fee: 10.5 });
    const receipt = within(await screen.findByRole("article"));
    expect(receipt.getByText("Not available yet")).toBeInTheDocument();
    expect(receipt.getByText(/12,500\.50/)).toBeInTheDocument();
  });

  it.each([100.5, "12500.50"])("an unusable main amount (%s) still fails the receipt", async (amount) => {
    detail({ amount });
    expect(await screen.findByText("We couldn't load this transaction")).toBeInTheDocument();
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
  });

  it("masks account numbers in the description, narration and names on the receipt; references stay", async () => {
    detail({
      description: "Transfer to 0123456789", narration: "For 0123 456 789, May rent", reference: "20261215000012345", providerReference: "PRV-0123456789",
      destination: { name: "Musa 0123-456-789", accountNumber: "012****789" },
    });
    const receipt = await screen.findByRole("article");
    expect(receipt).toHaveTextContent("Transfer to •••• 6789");
    expect(receipt).toHaveTextContent("For •••• 6789, May rent");
    expect(receipt).toHaveTextContent("Musa •••• 6789, ••••");
    expect(receipt).toHaveTextContent("20261215000012345");
    expect(receipt).toHaveTextContent("PRV-0123456789");
    expect(receipt.textContent!.replace("PRV-0123456789", "")).not.toMatch(/0123[ -]?456|2789/);
  });

  it("handles a transaction that isn't there and an answer without an amount", async () => {
    setup(() => ({ status: 404, body: { code: "NOT_FOUND" } }), <TransactionDetailPage id="nope" />);
    expect(await screen.findByText("Transaction not found")).toBeInTheDocument();
  });
  it("shows a problem, not an empty receipt, when the amount is missing", async () => {
    detail({ amount: undefined });
    expect(await screen.findByText("We couldn't load this transaction")).toBeInTheDocument();
  });
});

describe("Filter and status helpers", () => {
  it("checks dates", () => {
    expect(dateRangeError({ from: "", to: "" })).toBeNull();
    expect(dateRangeError({ from: "2026-03-01", to: "2026-03-01" })).toBeNull();
    expect(dateRangeError({ from: "2026-02-31", to: "" })).toMatch(/full date/);
    expect(dateRangeError({ from: "0202-01-01", to: "" })).toMatch(/full date/);
  });
  it("takes no search text and no absurd page number from the address bar", () => {
    const state = parseListState(new URLSearchParams({ search: "Musa Bello", page: "999999" }));
    expect(state.filters.search).toBe("");
    expect(state.page).toBe(1);
  });
  it("only calls known final statuses final", () => {
    expect(["completed", "retrying", "declined", "reversed", "weird"].map(outcomeOf)).toEqual(["success", "in-progress", "failed", "reversed", "unknown"]);
  });
});
