import { QueryClient } from "@tanstack/react-query";
import { isApiError } from "@/lib/api";

export function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Client errors (4xx) and unreadable bodies are final; retry network/5xx twice.
        retry: (failureCount, error) =>
          !(isApiError(error) && ((error.status >= 400 && error.status < 500) || error.code === "INVALID_RESPONSE")) && failureCount < 2,
      },
      // Mutation variables can hold passwords and codes: drop each finished
      // mutation as soon as its form unmounts.
      // Offline, a write must fail now with a message. The default would keep it, and any
      // password in it, and send it by itself when the connection returns.
      mutations: { gcTime: 0, networkMode: "always" },
    },
  });
}
