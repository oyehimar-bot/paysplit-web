import { vi } from "vitest";

/** Shared `next/navigation` router double (wired up in setup.ts). */
export const routerMock = {
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
};
