"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { getAccessToken } from "@/lib/auth/token-store";

/**
 * A Customer who is already signed in skips /login and /signup, so they can't
 * stack a second Customer's login on top of a live session.
 * Checked on arrival only: signup itself signs the Customer in before its
 * welcome step.
 */
export function RedirectIfSignedIn({ to = "/dashboard" }: { to?: string }) {
  const router = useRouter();
  useEffect(() => {
    if (getAccessToken() !== null) router.replace(to);
  }, [router, to]); // the router is stable, so this runs on arrival only
  return null;
}
