// Move to Salary Account follows ADR-0004 too. Mocked fetch only.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { onlineManager } from "@tanstack/react-query";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWallets } from "@/features/destinations/queries";
import { WalletMoveDialog } from "@/features/destinations/wallet-move-dialog";
import { useSalaryAccount } from "@/features/kyc/queries";
import { makeQueryClient } from "@/lib/query/client";
import { mockApi, renderWithProviders, type MockResponse, type RecordedCall } from "@/test/utils";

type Route = MockResponse | ((call: RecordedCall) => MockResponse | Promise<MockResponse>);
const MOVE = "POST /wallets/w1/move";
const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const posts = (calls: RecordedCall[]) => calls.filter((call) => call.method === "POST").length;
const reads = (calls: RecordedCall[], path: string) => calls.filter((call) => call.path === path).length;
const moveButton = () => screen.getByRole("button", { name: /^Move money/ });
const attempts = () => Object.keys(localStorage).filter((key) => key.startsWith("paysplit.attempt."));

let balance = 100_000;
const api = (move: Route) => {
  balance = 100_000;
  return mockApi({
    "GET /wallets": () => ({ status: 200, body: ["w1", "w2"].map((id) => ({ id, name: id === "w1" ? "Rent" : "School", balance })) }),
    "GET /salary-account": { status: 200, body: { status: "active", balance: 5_000, currency: "NGN" } },
    "GET /kyc/status": { status: 200, body: { status: "approved" } },
    "GET /kyc/countries": { status: 200, body: [] },
    [MOVE]: move,
    "POST /wallets/w2/move": { status: 200, body: { success: true } },
  });
};

function Host({ id = "w1" }: { id?: string }) {
  const [open, setOpen] = useState(true);
  const wallets = useWallets();
  useSalaryAccount();
  return (
    <>
      <button onClick={() => setOpen(true)}>Reopen</button>
      <WalletMoveDialog open={open} wallet={wallets.data?.find((wallet) => wallet.id === id) ?? null} onOpenChange={setOpen} />
    </>
  );
}
const mount = (id?: string) => renderWithProviders(<Host id={id} />, { queryClient: makeQueryClient() });
async function firstMove(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText(/Amount/), "10");
  await user.click(moveButton());
}
const question = () => screen.findByText("We couldn't confirm whether this money moved");
async function expectNoSecondPost(calls: RecordedCall[]) {
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  expect(moveButton()).toBeDisabled();
  fireEvent.click(moveButton());
  fireEvent.submit(document.querySelector("form")!);
  await wait(50);
  expect(posts(calls)).toBe(1);
}

afterEach(() => onlineManager.setOnline(true));

describe("N1: Move asks after an unknown outcome", () => {
  const unknown: [string, Route][] = [
    ["504", { status: 504, body: {} }],
    ["408", { status: 408, body: {} }],
    ["network error", () => { throw new TypeError("Failed to fetch"); }],
    ["empty 201", { status: 201 }],
    ["204", { status: 204 }],
    ["HTML 200", { status: 200, text: "<html>", contentType: "text/html" }],
    ["cut-off JSON 201", { status: 201, text: '{"succ' }],
    ["success: false", { status: 200, body: { success: false } }],
    ["status failed in a 200", { status: 200, body: { status: "failed" } }],
    ["nested status failed in a 200", { status: 200, body: { success: true, data: { status: "FAILED" } } }],
    ["nested state declined in a 200", { status: 200, body: { transfer: { state: "declined" } } }],
    ["unknown status in a 200", { status: 200, body: { status: "processing" } }],
    ["an error body in a 200", { status: 200, body: { statusCode: 422, code: "INSUFFICIENT_BALANCE", message: "raw" } }],
    ["{} in a 200", { status: 200, body: {} }],
  ];
  it.each(unknown)("%s", async (_name, response) => {
    const { calls } = api(response);
    const user = userEvent.setup();
    mount();
    await firstMove(user);
    await question();
    expect(screen.queryByText("We couldn't move this money")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox")).toHaveFocus();
    await waitFor(() => expect(reads(calls, "/wallets")).toBe(2));
    await waitFor(() => expect(reads(calls, "/salary-account")).toBe(2));
    await expectNoSecondPost(calls);
  });

  it("Cancel and reopen, then reload, still ask; a confirmation sends once and clears it", async () => {
    let count = 0;
    const { calls } = api(() => (++count === 1 ? { status: 504, body: {} } : { status: 200, body: { success: true } }));
    const user = userEvent.setup();
    const view = mount();
    await firstMove(user);
    await question();
    expect(attempts()).toEqual(["paysplit.attempt.unknown:wallet-move:w1"]);
    expect(JSON.parse(localStorage.getItem(attempts()[0])!)).toEqual({ at: expect.any(Number), runId: null });
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("button", { name: "Reopen" }));
    await question();
    await expectNoSecondPost(calls);
    view.unmount();
    mount();
    await question();
    await user.type(screen.getByLabelText(/Amount/), "10");
    await expectNoSecondPost(calls);

    await user.click(screen.getByRole("checkbox"));
    await user.click(moveButton());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(posts(calls)).toBe(2);
    expect(attempts()).toEqual([]);
  });

  it("another Wallet isn't blocked by it", async () => {
    const { calls } = api({ status: 504, body: {} });
    const user = userEvent.setup();
    const view = mount();
    await firstMove(user);
    await question();
    view.unmount();
    mount("w2");
    await firstMove(user);
    await waitFor(() => expect(reads(calls, "/wallets/w2/move")).toBe(1));
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("a changed balance unticks the confirmation", async () => {
    const { calls } = api({ status: 504, body: {} });
    const user = userEvent.setup();
    const { queryClient } = mount();
    await firstMove(user);
    await question();
    await waitFor(() => expect(reads(calls, "/wallets")).toBe(2));
    await user.click(screen.getByRole("checkbox"));
    expect(moveButton()).toBeEnabled();
    balance = 99_000;
    await act(() => queryClient.invalidateQueries({ queryKey: ["wallets"] }));
    await screen.findByText(/990\.00/);
    await expectNoSecondPost(calls);
  });

  it("a documented 422 is a refusal: no marker, no question", async () => {
    api({ status: 422, body: { statusCode: 422, code: "INSUFFICIENT_BALANCE", message: "raw" } });
    const user = userEvent.setup();
    mount();
    await firstMove(user);
    expect(await screen.findByText("We couldn't move this money")).toBeInTheDocument();
    expect(attempts()).toEqual([]);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(moveButton()).toBeEnabled();
  });

  it.each([{ success: true }, { status: "completed" }, { data: { status: "SUCCESS" } }, { id: "w1", balance: 99_000 }])("a readable success closes the dialog: %j", async (body) => {
    api({ status: 200, body });
    const user = userEvent.setup();
    mount();
    await firstMove(user);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(attempts()).toEqual([]);
  });

  it("a refusal of the second try keeps the first one remembered, also after a reload (06 R-L4)", async () => {
    let count = 0;
    const { calls } = api(() => (++count === 1 ? { status: 504, body: {} } : { status: 422, body: { statusCode: 422, code: "INSUFFICIENT_BALANCE", message: "raw" } }));
    const user = userEvent.setup();
    const view = mount();
    await firstMove(user);
    await question();
    const first = localStorage.getItem(attempts()[0]);
    await user.click(screen.getByRole("checkbox"));
    await user.click(moveButton());
    // Both facts are shown: this one was refused, and the earlier one is still open.
    expect(await screen.findByText("We couldn't move this money")).toBeInTheDocument();
    expect(await question()).toBeInTheDocument();
    expect(posts(calls)).toBe(2);
    expect(localStorage.getItem(attempts()[0])).toBe(first);
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(moveButton()).toBeDisabled();
    view.unmount();
    mount();
    await question();
    expect(moveButton()).toBeDisabled();
  });

  it("says so before sending when this browser can't save the marker (05 M-L2)", async () => {
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    try {
      let count = 0;
      const { calls } = api(() => (++count === 1 ? { status: 504, body: {} } : { status: 200, body: { success: true } }));
      const user = userEvent.setup();
      mount();
      await firstMove(user);
      expect(await screen.findByText("This browser can't remember this request")).toBeInTheDocument();
      expect(posts(calls)).toBe(0);
      expect(screen.getByRole("checkbox")).toHaveFocus();
      expect(moveButton()).toBeDisabled();
      await user.click(screen.getByRole("checkbox"));
      await user.click(moveButton());
      await question();
      await expectNoSecondPost(calls);
      // Leave nothing in memory for the next test.
      await user.click(screen.getByRole("checkbox"));
      await user.click(moveButton());
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    } finally {
      full.mockRestore();
    }
  });

  it("offline, nothing is queued for the reconnect", async () => {
    const { calls } = api({ status: 504, body: {} });
    const user = userEvent.setup();
    mount();
    await user.type(await screen.findByLabelText(/Amount/), "10");
    act(() => onlineManager.setOnline(false));
    await user.click(moveButton());
    await question();
    expect(posts(calls)).toBe(1);
    act(() => onlineManager.setOnline(true));
    await wait(150);
    expect(posts(calls)).toBe(1);
  });
});

describe("N2: one Move at a time", () => {
  it.each([-1, 0, 5, 20, 50])("two clicks %i ms apart send one POST", async (gap) => {
    const { calls } = api(() => new Promise((resolve) => setTimeout(() => resolve({ status: 201, body: { success: true } }), 200)));
    const user = userEvent.setup();
    mount();
    await user.type(await screen.findByLabelText(/Amount/), "10");
    const button = moveButton();
    fireEvent.click(button);
    if (gap >= 0) await wait(gap);
    fireEvent.click(button);
    await wait(350);
    expect(posts(calls)).toBe(1);
  });

  it("a double-click sends one POST", async () => {
    const { calls } = api(() => new Promise((resolve) => setTimeout(() => resolve({ status: 201, body: { success: true } }), 200)));
    const user = userEvent.setup();
    mount();
    await user.type(await screen.findByLabelText(/Amount/), "10");
    await user.dblClick(moveButton());
    await wait(350);
    expect(posts(calls)).toBe(1);
  });
});
