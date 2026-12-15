import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { createElement, type AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, vi } from "vitest";
import { clearAccessToken } from "@/lib/auth/token-store";

vi.mock("next/navigation", async () => {
  const { routerMock } = await import("./router-mock");
  return {
    useRouter: () => routerMock,
    usePathname: () => "/",
    // The real hook follows history.replaceState; tests read the URL on each render.
    useSearchParams: () => new URLSearchParams(window.location.search),
  };
});

vi.mock("next/link", () => ({
  default: ({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) =>
    createElement("a", { href, ...props }),
}));

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  localStorage.clear();
  sessionStorage.clear();
  clearAccessToken();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// jsdom lacks ResizeObserver; Radix primitives (e.g. Checkbox) measure with it.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

// jsdom gaps used by Radix menus/dialogs.
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => undefined;
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => undefined;

// jsdom has no object URLs; image previews only need a string.
if (!URL.createObjectURL) {
  URL.createObjectURL = () => "blob:preview";
  URL.revokeObjectURL = () => undefined;
}

// The full suite runs files in parallel; give async queries headroom on slow machines.
configure({ asyncUtilTimeout: 6000 });
