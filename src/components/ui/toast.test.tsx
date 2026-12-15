import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider, useToast } from "./toast";

function Page() {
  const toast = useToast();
  return (
    <>
      <button type="button" onClick={() => toast.show("Split Rule paused.")}>Pause</button>
      <button type="button">Top</button>
    </>
  );
}

const rect = (top: number, bottom: number) => ({ top, bottom, left: 0, right: 300 }) as DOMRect;

/** jsdom has no layout: give the list a bottom or top slot and "Pause" the bottom of the screen. */
function stubLayout() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    if (this.tagName === "OL") return (this as HTMLElement).dataset.place === "top" ? rect(80, 140) : rect(600, 660);
    if (this.textContent === "Pause") return rect(610, 650);
    if (this.textContent === "Top") return rect(90, 130);
    return rect(0, 0);
  });
}

afterEach(() => vi.restoreAllMocks());

describe("Toasts", () => {
  it("moves off the focused control, and back when focus moves under it (WCAG 2.4.11)", async () => {
    stubLayout();
    const user = userEvent.setup();
    render(<ToastProvider><Page /></ToastProvider>);
    await user.click(screen.getByRole("button", { name: "Pause" }));
    const list = screen.getByRole("list", { name: "Notifications" });
    expect(list).toHaveAttribute("data-place", "top");
    act(() => screen.getByRole("button", { name: "Top" }).focus());
    expect(list).toHaveAttribute("data-place", "bottom");
  });

  it("announces the same message again", async () => {
    const user = userEvent.setup();
    render(<ToastProvider><Page /></ToastProvider>);
    const live = () => document.querySelector("[data-toast-live=polite]")?.textContent;
    await user.click(screen.getByRole("button", { name: "Pause" }));
    const first = live();
    await user.click(screen.getByRole("button", { name: "Pause" }));
    expect(live()?.trim()).toBe(first);
    expect(live()).not.toBe(first);
  });

  it("gives focus back when a toast is dismissed by keyboard", async () => {
    const user = userEvent.setup();
    render(<ToastProvider><Page /></ToastProvider>);
    await user.click(screen.getByRole("button", { name: "Pause" }));
    act(() => screen.getByRole("button", { name: "Dismiss notification" }).focus());
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Pause" })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Dismiss notification" })).not.toBeInTheDocument();
  });
});
