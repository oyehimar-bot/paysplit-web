"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { getAccessToken, subscribeToAccessToken } from "@/lib/auth/token-store";
import { makeQueryClient } from "@/lib/query/client";

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(makeQueryClient);

  // Any change of identity (logout, 401, re-login, another tab): drop every
  // cached Customer query so one Customer never sees another's data.
  // A rotated token (password change) is the same Customer, so the cache stays.
  useEffect(() => {
    let previous = getAccessToken();
    return subscribeToAccessToken((change) => {
      const next = getAccessToken();
      if (next !== previous && change !== "rotated") queryClient.clear();
      previous = next;
    });
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}
