// Run Split Run now follows ADR-0004. Mocked fetch only.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { onlineManager } from "@tanstack/react-query";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RunHistory, RunNowDialog, SplitRunDetailPage } from "@/features/split-rules/runs";
import { clearAccessToken, saveAccessToken } from "@/lib/auth/token-store";
import { makeQueryClient } from "@/lib/query/client";
import { deferred, mockApi, renderWithProviders, type MockResponse, type RecordedCall } from "@/test/utils";

type Route = MockResponse | ((call: RecordedCall) => MockResponse | Promise<MockResponse>);
const HISTORY = "GET /split-runs?page=1&limit=10";
const MINUTE = 60_000;
const ok = (body: unknown): MockResponse => ({ status: 200, body });
const list = (runs: unknown[] = []) => ok({ data: runs, meta: { total: runs.length } });
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();
const done = ok({ id: "run-2", status: "completed", transactions: [] });
const base = (overrides: Record<string, Route>): Record<string, Route> => ({
  [HISTORY]: list(),
  "GET /kyc/status": ok({ status: "approved" }),
  "GET /kyc/countries": ok([]),
  "GET /salary-account": ok({ status: "active", balance: 25_000_000, currency: "NGN" }),
  ...overrides,
});
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const posts = (calls: RecordedCall[]) => calls.filter((call) => call.method === "POST" && call.path === "/split-runs").length;
const runButton = () => screen.getByRole("button", { name: /Run Split Run|Checking|Running/ }) as HTMLButtonElement;
const enabled = () => !runButton().disabled && runButton().getAttribute("aria-disabled") !== "true";
const tick = () => screen.queryByRole("checkbox") as HTMLInputElement | null;
const attempts = () => Object.keys(localStorage).filter((key) => key.startsWith("paysplit.attempt."));

function Host() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button onClick={() => setOpen(true)}>Reopen</button>
      <RunNowDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
const mount = (queryClient = makeQueryClient()) => renderWithProviders(<Host />, { queryClient });
async function firstRun(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => expect(enabled()).toBe(true));
  await user.click(runButton());
}
async function expectQuestion() {
  await waitFor(() => expect(tick()).toBeInTheDocument());
  expect(tick()).not.toBeChecked();
  expect(enabled()).toBe(false);
}
/** Tries hard to send again without confirming. */
async function expectNoSecondPost(calls: RecordedCall[], expected = 1) {
  await expectQuestion();
  fireEvent.click(runButton());
  await wait(50);
  expect(posts(calls)).toBe(expected);
}
const unknownThenOk = () => {
  let count = 0;
  return () => (++count === 1 ? { status: 504, body: {} } : done);
};

afterEach(() => onlineManager.setOnline(true));

describe("H1: every unknown outcome asks before a second POST", () => {
  const unknown: [string, Route][] = [
    ...[500, 502, 503, 504].map((status): [string, Route] => [String(status), { status, body: { statusCode: status, message: "x" } }]),
    ["408", { status: 408, body: {} }],
    ["undocumented 403 page", { status: 403, text: "<html>", contentType: "text/html" }],
    ["network error", () => { throw new TypeError("Failed to fetch"); }],
    ["empty 201", { status: 201 }],
    ["HTML 200", { status: 200, text: "<html>", contentType: "text/html" }],
    ["cut-off JSON 201", { status: 201, text: '{"id":"run-1","sta' }],
    ["201 without a run id", { status: 201, body: { success: true } }],
  ];
  it.each(unknown)("%s", async (_name, response) => {
    const { calls } = mockApi(base({ "POST /split-runs": response }));
    const user = userEvent.setup();
    mount();
    await firstRun(user);
    expect(await screen.findByText(/couldn't confirm whether/)).toBeInTheDocument();
    expect(screen.queryByText("This Split Run didn't start")).not.toBeInTheDocument();
    await expectNoSecondPost(calls);
    expect(tick()).toHaveFocus();
    // The history is read again after the attempt as well as before it.
    const reads = calls.map((call) => call.method);
    expect(reads.slice(reads.indexOf("POST"))).toContain("GET");
    await user.click(tick()!);
    expect(enabled()).toBe(true);
  });

  it("the 20 s client timeout", async () => {
    const api = mockApi(base({}));
    const inner = api.fetchMock.getMockImplementation()!;
    vi.stubGlobal("fetch", (input: string, init?: RequestInit) => {
      if (init?.method !== "POST") return inner(input, init);
      api.calls.push({ method: "POST", path: "/split-runs", headers: {}, body: undefined });
      return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
    });
    const user = userEvent.setup();
    mount();
    await firstRun(user);
    await screen.findByText(/couldn't confirm whether/, undefined, { timeout: 23_000 });
    await expectNoSecondPost(api.calls);
  }, 30_000);

  it("keeps Run disabled while the history refetch after the attempt is in flight", async () => {
    const pending = deferred<MockResponse>();
    let posted = false;
    const { calls } = mockApi(base({
      [HISTORY]: () => (posted ? pending.promise : list()),
      "POST /split-runs": () => { posted = true; return { status: 504, body: {} }; },
    }));
    const user = userEvent.setup();
    mount();
    await firstRun(user);
    await screen.findByText(/couldn't confirm whether/);
    expect(enabled()).toBe(false);
    fireEvent.click(runButton());
    await wait(30);
    expect(posts(calls)).toBe(1);
    await act(async () => pending.resolve(list()));
    await expectQuestion();
  });

  it.each([
    [409, "SALARY_ACCOUNT_NOT_ACTIVE"],
    [422, "NOTHING_TO_SPLIT"],
  ])("a documented %s refusal is not an unknown outcome", async (status, code) => {
    mockApi(base({ "POST /split-runs": { status, body: { statusCode: status, code, message: "raw" } } }));
    const user = userEvent.setup();
    mount();
    await firstRun(user);
    expect(await screen.findByText("This Split Run didn't start")).toBeInTheDocument();
    expect(attempts()).toEqual([]);
    await waitFor(() => expect(enabled()).toBe(true));
    expect(tick()).not.toBeInTheDocument();
  });
});

describe("H1: the unknown outcome survives leaving the dialog", () => {
  it("B1: Cancel, then open again", async () => {
    const { calls } = mockApi(base({ "POST /split-runs": unknownThenOk() }));
    const user = userEvent.setup();
    mount();
    await firstRun(user);
    await expectQuestion();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Reopen" }));
    await expectNoSecondPost(calls);
    expect(screen.getByText(/couldn't confirm whether/)).toBeInTheDocument();
  });

  it("B2: reload, or a second tab opened later", async () => {
    const { calls } = mockApi(base({ "POST /split-runs": unknownThenOk() }));
    const user = userEvent.setup();
    const view = mount();
    await firstRun(user);
    await screen.findByText(/couldn't confirm whether/);
    view.unmount();
    mount();
    await expectNoSecondPost(calls);
  });

  it("B2b: navigate away and back", async () => {
    const { calls } = mockApi(base({ "POST /split-runs": unknownThenOk() }));
    const user = userEvent.setup();
    const client = makeQueryClient();
    const view = mount(client);
    await firstRun(user);
    await screen.findByText(/couldn't confirm whether/);
    view.unmount();
    mount(client);
    await expectNoSecondPost(calls);
  });

  it("B2c: reload while the first POST is still in flight", async () => {
    const { calls } = mockApi(base({ "POST /split-runs": () => new Promise(() => undefined) }));
    const user = userEvent.setup();
    const view = mount();
    await firstRun(user);
    await waitFor(() => expect(posts(calls)).toBe(1));
    view.unmount();
    mount();
    await expectNoSecondPost(calls);
  });

  it("a tab that was already open hears about it and unticks", async () => {
    const { calls } = mockApi(base({ "POST /split-runs": done, [HISTORY]: list([{ id: "r", status: "completed", createdAt: ago(1) }]) }));
    const user = userEvent.setup();
    mount();
    await expectQuestion();
    await user.click(tick()!);
    expect(enabled()).toBe(true);
    const key = "paysplit.attempt.unknown:split-run";
    act(() => {
      localStorage.setItem(key, JSON.stringify({ at: Date.now(), runId: null }));
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
    expect(screen.getByText(/couldn't confirm whether/)).toBeInTheDocument();
    await expectNoSecondPost(calls, 0);
  });

  it("a new run in the history doesn't clear it", async () => {
    const runs: unknown[] = [];
    const { calls } = mockApi(base({
      [HISTORY]: () => list(runs),
      "POST /split-runs": () => { runs.push({ id: "run-1", status: "processing", createdAt: ago(0) }); return { status: 504, body: {} }; },
    }));
    const user = userEvent.setup();
    const view = mount();
    await firstRun(user);
    await screen.findByText(/couldn't confirm whether/);
    view.unmount();
    mount();
    expect(await screen.findByText(/^A Split Run started/)).toBeInTheDocument();
    expect(screen.getByText(/couldn't confirm whether/)).toBeInTheDocument();
    await expectNoSecondPost(calls);
  });

  it("only an explicit confirmation sends again, and a readable success clears it", async () => {
    const { calls } = mockApi(base({ "POST /split-runs": unknownThenOk() }));
    const user = userEvent.setup();
    mount();
    await firstRun(user);
    await expectQuestion();
    expect(attempts()).toHaveLength(1);
    await user.click(tick()!);
    await user.click(runButton());
    expect(await screen.findByRole("dialog", { name: "Split Run finished" })).toBeInTheDocument();
    expect(posts(calls)).toBe(2);
    expect(attempts()).toEqual([]);
  });
});

describe("H1: what is stored", () => {
  const me = (id: string) => ok({ user: { id, email: `${id}@example.com`, firstName: "Ada" } });

  it("is saved before the POST, holds only a time and a run id, and survives logout per Customer", async () => {
    let customer = "c-1";
    let atPost: string[] = [];
    const { calls } = mockApi(base({
      "GET /auth/me": () => me(customer),
      "POST /split-runs": () => { atPost = attempts(); return { status: 504, body: {} }; },
    }));
    const user = userEvent.setup();
    act(() => saveAccessToken("token-one", { rememberMe: true }));
    const first = mount();
    await firstRun(user);
    await expectQuestion();
    expect(atPost).toEqual(["paysplit.attempt.c-1:split-run"]);
    expect(JSON.parse(localStorage.getItem(atPost[0])!)).toEqual({ at: expect.any(Number), runId: null });

    first.unmount();
    act(() => clearAccessToken());
    expect(attempts()).toEqual(atPost);

    // Someone else on this browser isn't asked about it.
    customer = "c-2";
    act(() => saveAccessToken("token-two", { rememberMe: true }));
    const second = mount();
    await waitFor(() => expect(enabled()).toBe(true));
    second.unmount();

    // The same Customer is.
    act(() => clearAccessToken());
    customer = "c-1";
    act(() => saveAccessToken("token-three", { rememberMe: true }));
    mount();
    await expectNoSecondPost(calls);
  });

  it("asks when we can't tell which Customer is signed in", async () => {
    localStorage.setItem("paysplit.attempt.c-1:split-run", JSON.stringify({ at: 1, runId: null }));
    const { calls } = mockApi(base({ "GET /auth/me": { status: 403, body: {} }, "POST /split-runs": done }));
    act(() => saveAccessToken("token-one", { rememberMe: true }));
    mount();
    await expectNoSecondPost(calls, 0);
  });

  it("a refusal of the second try keeps the first one remembered (06 R-L4)", async () => {
    let count = 0;
    const { calls } = mockApi(base({
      "POST /split-runs": () => (++count === 1 ? { status: 504, body: {} } : { status: 409, body: { statusCode: 409, code: "SALARY_ACCOUNT_NOT_ACTIVE", message: "raw" } }),
    }));
    const user = userEvent.setup();
    const view = mount();
    await firstRun(user);
    await expectQuestion();
    const first = localStorage.getItem(attempts()[0]);
    await user.click(tick()!);
    await user.click(runButton());
    expect(await screen.findByText("This Split Run didn't start")).toBeInTheDocument();
    await expectNoSecondPost(calls, 2);
    expect(screen.getByText(/couldn't confirm whether/)).toBeInTheDocument();
    expect(localStorage.getItem(attempts()[0])).toBe(first);
    view.unmount();
    mount();
    await expectNoSecondPost(calls, 2);
  });

  it("still asks when storage is blocked, until the page reloads", async () => {
    const blocked = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    try {
      const { calls } = mockApi(base({ "POST /split-runs": unknownThenOk() }));
      const user = userEvent.setup();
      mount();
      await firstRun(user);
      // It says so before anything is sent (05 M-L2).
      expect(await screen.findByText("This browser can't remember this request")).toBeInTheDocument();
      await expectNoSecondPost(calls, 0);
      await user.click(tick()!);
      await user.click(runButton());
      await screen.findByText(/couldn't confirm whether/);
      await expectQuestion();
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      await user.click(screen.getByRole("button", { name: "Reopen" }));
      await expectNoSecondPost(calls);
      // Leave nothing in memory for the next test.
      await user.click(tick()!);
      await user.click(runButton());
      await screen.findByRole("dialog", { name: "Split Run finished" });
    } finally {
      blocked.mockRestore();
    }
  });
});

describe("H1: history decides before the first POST", () => {
  it.each([
    ["C0: recent run", { status: "completed", createdAt: ago(0) }],
    ["C1: latest run has no date", { status: "completed" }],
    ["C2: still processing after 11 minutes", { status: "processing", createdAt: ago(11) }],
    ["C2b: transfers still processing after a day", { status: "partially_completed", createdAt: ago(1440), processingCount: 1 }],
    ["C2c: status missing", { createdAt: ago(1440) }],
    ["C3: device clock 11 minutes fast", { status: "completed", createdAt: ago(11) }],
    ["C3b: device clock two days fast", { status: "completed", createdAt: ago(2 * 1440) }],
    ["C3c: device clock slow", { status: "completed", createdAt: ago(-30) }],
  ])("%s", async (_name, run) => {
    const { calls } = mockApi(base({ [HISTORY]: list([{ id: "r", ...run }]), "POST /split-runs": done }));
    mount();
    await expectNoSecondPost(calls, 0);
    expect(screen.getByRole("link", { name: "View that Split Run" })).toHaveAttribute("href", "/split-rules/runs/r");
  });

  it("doesn't ask again about a settled run this browser saw succeed a while ago", async () => {
    localStorage.setItem("paysplit.lastConfirmed.unknown:split-run", JSON.stringify({ at: Date.now() - 11 * MINUTE, runId: "r" }));
    const { calls } = mockApi(base({ [HISTORY]: list([{ id: "r", status: "completed", createdAt: ago(11) }]), "POST /split-runs": done }));
    const user = userEvent.setup();
    mount();
    await firstRun(user);
    await screen.findByRole("dialog", { name: "Split Run finished" });
    expect(posts(calls)).toBe(1);
  });

  it("asks when our own last run isn't in the history yet", async () => {
    const { calls } = mockApi(base({ "POST /split-runs": done }));
    const user = userEvent.setup();
    mount();
    await firstRun(user);
    await screen.findByRole("dialog", { name: "Split Run finished" });
    await user.click(screen.getByRole("button", { name: "Done" }));
    await user.click(screen.getByRole("button", { name: "Reopen" }));
    await expectNoSecondPost(calls);
    expect(screen.getByText("Your last Split Run isn't in your history yet")).toBeInTheDocument();
  });

  it("a failed history check needs confirmation", async () => {
    const { calls } = mockApi(base({ [HISTORY]: { status: 500, body: {} }, "POST /split-runs": done }));
    mount();
    await screen.findByText(/couldn't check your Split Run history/, undefined, { timeout: 8000 });
    await expectNoSecondPost(calls, 0);
  });

  it("C5: a run from another tab while the dialog is open is found on click", async () => {
    const runs: unknown[] = [];
    const { calls } = mockApi(base({ [HISTORY]: () => list(runs), "POST /split-runs": done }));
    const user = userEvent.setup();
    mount();
    await waitFor(() => expect(enabled()).toBe(true));
    runs.push({ id: "r", status: "completed", createdAt: ago(0) });
    await user.click(runButton());
    expect(await screen.findByText(/^A Split Run started/)).toBeInTheDocument();
    expect(tick()).toHaveFocus();
    await expectNoSecondPost(calls, 0);
  });

  it("a confirmation given for an older run doesn't cover a newer one found on click", async () => {
    const runs: unknown[] = [{ id: "r1", status: "completed", createdAt: ago(5) }];
    const { calls } = mockApi(base({ [HISTORY]: () => list(runs), "POST /split-runs": done }));
    const user = userEvent.setup();
    mount();
    await expectQuestion();
    await user.click(tick()!);
    runs.unshift({ id: "r2", status: "completed", createdAt: ago(0) });
    await user.click(runButton());
    await waitFor(() => expect(screen.getByRole("link", { name: "View that Split Run" })).toHaveAttribute("href", "/split-rules/runs/r2"));
    await expectNoSecondPost(calls, 0);
  });

  it("C7: the tick clears when Check again reveals a run", async () => {
    let fail = true;
    const { calls } = mockApi(base({
      [HISTORY]: () => (fail ? { status: 403, body: {} } : list([{ id: "r", status: "processing", createdAt: ago(0) }])),
      "POST /split-runs": done,
    }));
    const user = userEvent.setup();
    mount();
    await screen.findByText(/couldn't check your Split Run history/);
    await user.click(tick()!);
    fail = false;
    await user.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText(/^A Split Run started/);
    await expectNoSecondPost(calls, 0);
  });

  it.each(["Cancel", "unmount"])("%s during the check on click sends nothing afterwards", async (how) => {
    const pending = deferred<MockResponse>();
    let hold = false;
    const { calls } = mockApi(base({ [HISTORY]: () => (hold ? pending.promise : list()), "POST /split-runs": done }));
    const user = userEvent.setup();
    const view = mount();
    await waitFor(() => expect(enabled()).toBe(true));
    hold = true;
    await user.click(runButton());
    if (how === "Cancel") await user.click(screen.getByRole("button", { name: "Cancel" }));
    else view.unmount();
    await act(async () => pending.resolve(list()));
    await wait(50);
    expect(posts(calls)).toBe(0);
  });

  it("several clicks at once send one POST", async () => {
    const { calls } = mockApi(base({ "POST /split-runs": done }));
    mount();
    await waitFor(() => expect(enabled()).toBe(true));
    fireEvent.click(runButton());
    fireEvent.click(runButton());
    await screen.findByRole("dialog", { name: "Split Run finished" });
    expect(posts(calls)).toBe(1);
  });
});

describe("H1: offline", () => {
  it("B8: nothing is queued, and reconnecting sends nothing", async () => {
    const { calls } = mockApi(base({ "POST /split-runs": unknownThenOk() }));
    const user = userEvent.setup();
    mount();
    await waitFor(() => expect(enabled()).toBe(true));
    act(() => onlineManager.setOnline(false));
    await user.click(runButton());
    await expectQuestion();
    const sent = posts(calls);
    expect(sent).toBe(1); // tried right away, not paused
    act(() => onlineManager.setOnline(true));
    await wait(200);
    expect(posts(calls)).toBe(sent);
  });

  it("a real lost connection asks instead of sending", async () => {
    let offline = false;
    const { calls } = mockApi(base({
      [HISTORY]: () => { if (offline) throw new TypeError("Failed to fetch"); return list(); },
      "POST /split-runs": done,
    }));
    const user = userEvent.setup();
    mount();
    await waitFor(() => expect(enabled()).toBe(true));
    offline = true;
    act(() => onlineManager.setOnline(false));
    await user.click(runButton());
    expect(await screen.findByText(/couldn't check your Split Run history/)).toBeInTheDocument();
    await expectNoSecondPost(calls, 0);
    act(() => onlineManager.setOnline(true));
    await wait(100);
    expect(posts(calls)).toBe(0);
  });

  it("C6: reopening offline doesn't trust the old history", async () => {
    const runs: unknown[] = [];
    const { calls } = mockApi(base({ [HISTORY]: () => list(runs), "POST /split-runs": done }));
    const user = userEvent.setup();
    mount();
    await waitFor(() => expect(enabled()).toBe(true));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    runs.push({ id: "r", status: "processing", createdAt: ago(0) });
    act(() => onlineManager.setOnline(false));
    await user.click(screen.getByRole("button", { name: "Reopen" }));
    await expectNoSecondPost(calls, 0);
    act(() => onlineManager.setOnline(true));
    await wait(100);
    expect(posts(calls)).toBe(0);
  });
});

describe("H2: the result title and toast follow the real status", () => {
  const line = (status?: string) => ({ id: `t-${status}`, destinationName: "Rent", amount: 100, status });
  it.each([
    ["completed", [line("success")], "Split Run finished", "success"],
    ["processing", [], "Split Run started", "info"],
    ["completed", [line("processing")], "Split Run started", "info"],
    ["partially_completed", [line("success"), line("failed")], "Split Run partially completed", "info"],
    ["completed", [line("success"), line("failed")], "Split Run partially completed", "info"],
    ["completed", [line()], "Split Run partially completed", "info"],
    ["failed", [], "Split Run didn't go through", "danger"],
    ["weird", [], "We couldn't confirm this Split Run", "info"],
    [undefined, [], "We couldn't confirm this Split Run", "info"],
  ])("status %s with %j", async (status, transactions, title, tone) => {
    mockApi(base({ "POST /split-runs": { status: 201, body: { id: "r", status, transactions } } }));
    const user = userEvent.setup();
    mount();
    await firstRun(user);
    expect(await screen.findByRole("dialog", { name: title })).toBeInTheDocument();
    const toasts = document.querySelectorAll('ol[aria-label="Notifications"] > li');
    expect(toasts).toHaveLength(1);
    expect(toasts[0]).toHaveTextContent(title);
    expect(toasts[0]).toHaveAttribute("data-tone", tone);
    if (tone !== "success") expect(screen.queryByText(/Split Run finished/)).not.toBeInTheDocument();
  });
});

describe("L6: processing Split Runs refresh until they settle", () => {
  const poll = async (path: string, ui: React.ReactElement, body: (status: string) => unknown) => {
    // TanStack Query polls with setInterval; everything else keeps real time.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let status = "processing";
    const { calls } = mockApi(base({ [`GET ${path}`]: () => ok(body(status)) }));
    const reads = () => calls.filter((call) => call.path === path).length;
    renderWithProviders(ui, { queryClient: makeQueryClient() });
    expect((await screen.findAllByText("Processing")).length).toBeGreaterThan(0);
    expect(reads()).toBe(1);
    status = "success";
    await act(() => vi.advanceTimersByTimeAsync(15_100));
    await waitFor(() => expect(screen.queryByText("Processing")).not.toBeInTheDocument());
    expect(reads()).toBe(2);
    await act(() => vi.advanceTimersByTimeAsync(120_000));
    expect(reads()).toBe(2);
  };
  it("in the history", () =>
    poll("/split-runs?page=1&limit=10", <RunHistory poll />, (status) => ({ data: [{ id: "r", status, createdAt: ago(1) }] })));
  it("in the detail, also when only one transfer is processing", () =>
    poll("/split-runs/r", <SplitRunDetailPage id="r" />, (status) => ({ id: "r", status: "partially_completed", createdAt: ago(1), transactions: [{ id: "t", destinationName: "Mum", amount: 100, status }] })));

  it("a failed refresh keeps the list and says it may be out of date", async () => {
    let fail = false;
    mockApi(base({ [HISTORY]: () => (fail ? { status: 403, body: {} } : list([{ id: "r", status: "completed", createdAt: ago(1) }])) }));
    const { queryClient } = renderWithProviders(<RunHistory />, { queryClient: makeQueryClient() });
    await screen.findByText("Successful");
    fail = true;
    await act(() => queryClient.invalidateQueries({ queryKey: ["split-runs"] }));
    expect(await screen.findByText("We couldn't refresh your Split Runs")).toBeInTheDocument();
    expect(screen.getByText("Successful")).toBeInTheDocument();
  });
});
