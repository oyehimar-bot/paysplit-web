"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { SpinnerIcon } from "@/components/ui/icons";
import { useAccessToken, useHydrated } from "./use-session";

/**
 * Client-side route guard (ADR-0001: server code cannot see the Bearer token).
 * Renders children only with an access token; otherwise redirects to /login.
 * Reacts live to logout, a 401 clearing the token, or a logout in another tab.
 */
export function AuthGuard({ children, redirectTo = "/login" }: { children: ReactNode; redirectTo?: string }) {
  const hydrated = useHydrated();
  const token = useAccessToken();
  const router = useRouter();
  const signedOut = hydrated && token === null;

  useEffect(() => {
    if (signedOut) router.replace(redirectTo);
  }, [signedOut, redirectTo, router]);

  if (!hydrated || token === null) {
    return (
      <div role="status" className="flex min-h-dvh items-center justify-center gap-2 text-fg-secondary">
        <SpinnerIcon width={20} height={20} />
        <span>{signedOut ? "Redirecting to log in…" : "Checking your session…"}</span>
      </div>
    );
  }

  return <>{children}</>;
}
