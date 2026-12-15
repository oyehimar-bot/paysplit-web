import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { AuthFlowProvider, type PendingVerification } from "@/features/auth/flow-context";

export interface RecordedCall {
  method: string;
  path: string;
  headers: Record<string, string>;
  /** Parsed JSON, or the raw FormData for multipart uploads. */
  body: unknown;
}

export interface MockResponse {
  status: number;
  body?: unknown;
  /** A non-JSON body (CSV, HTML), sent as is with this content type. */
  text?: string;
  contentType?: string;
}

type Route = MockResponse | ((call: RecordedCall) => MockResponse | Promise<MockResponse>);

/**
 * Stubs global fetch with routes keyed by "METHOD /path" (relative to /api/v1).
 * Nothing in the test suite ever reaches the live sandbox.
 */
export function mockApi(routes: Record<string, Route>) {
  const calls: RecordedCall[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const call: RecordedCall = {
      method: init?.method ?? "GET",
      path: url.pathname.replace(/^\/api\/v1/, "") + url.search,
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body:
        typeof init?.body === "string" ? JSON.parse(init.body) : init?.body instanceof FormData ? init.body : undefined,
    };
    calls.push(call);
    const route = routes[`${call.method} ${call.path}`];
    const result: MockResponse = !route
      ? { status: 404, body: { message: `Unmocked ${call.method} ${call.path}`, statusCode: 404 } }
      : typeof route === "function"
        ? await route(call)
        : route;
    return new Response(result.text ?? (result.body === undefined ? null : JSON.stringify(result.body)), {
      status: result.status,
      headers: { "content-type": result.contentType ?? "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

/** A promise you resolve by hand, for asserting in-flight UI. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Like production (mutations are dropped once unobserved), minus retries. */
export function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false, gcTime: 0, networkMode: "always" } },
  });
}

export function renderWithProviders(
  ui: ReactElement,
  options: { pendingVerification?: PendingVerification | null; queryClient?: QueryClient } = {},
) {
  const queryClient = options.queryClient ?? createTestQueryClient();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthFlowProvider initialPendingVerification={options.pendingVerification ?? null}>
          {ui}
        </AuthFlowProvider>
      </ToastProvider>
    </QueryClientProvider>,
  );
  return { ...result, queryClient };
}

/** True if any Web Storage value contains the given secret. */
export function storageContains(secret: string): boolean {
  for (const store of [localStorage, sessionStorage]) {
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key && (key.includes(secret) || store.getItem(key)?.includes(secret))) return true;
    }
  }
  return false;
}
