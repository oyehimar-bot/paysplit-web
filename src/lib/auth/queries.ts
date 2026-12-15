"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { getMe, logout, type Session } from "@/lib/api";
import { clearSetupDismissals } from "@/lib/setup-dismissal";
import { clearAccessToken, getAccessToken, saveAccessToken } from "./token-store";
import { useAccessToken } from "./use-session";

export const meQueryKey = ["auth", "me"] as const;

export function useMe() {
  const token = useAccessToken();
  return useQuery({
    queryKey: meQueryKey,
    queryFn: ({ signal }) => getMe(signal),
    enabled: token !== null,
  });
}

/** Store the token per the rememberMe rule and seed the /auth/me cache. */
export function useStartSession() {
  const queryClient = useQueryClient();
  return (session: Session, { rememberMe }: { rememberMe: boolean }) => {
    // A new session never inherits the previous Customer's cache.
    queryClient.clear();
    saveAccessToken(session.accessToken, { rememberMe });
    if (session.user) queryClient.setQueryData(meQueryKey, { user: session.user });
  };
}

/** How long the revoke call may take; the Customer is already signed out locally. */
const LOGOUT_TIMEOUT_MS = 8_000;

/**
 * Sign out locally first (token, cache, redirect), then ask the API to revoke
 * the token. A slow or failing network never leaves the token on disk.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: async () => {
      const token = getAccessToken();
      clearAccessToken();
      clearSetupDismissals();
      queryClient.clear();
      router.replace("/login");
      if (token) await logout(token, LOGOUT_TIMEOUT_MS).catch(() => undefined);
    },
  });
}
