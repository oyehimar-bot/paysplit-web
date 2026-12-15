"use client";

import { useSyncExternalStore } from "react";
import { getAccessToken, subscribeToAccessToken } from "./token-store";

/** Current access token; `null` on the server and when signed out. */
export function useAccessToken(): string | null {
  return useSyncExternalStore(subscribeToAccessToken, getAccessToken, () => null);
}

const noopSubscribe = () => () => {};

/** False during SSR/hydration, true once running in the browser. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}
