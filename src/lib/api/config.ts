/** Public hosted API (no secret). Override with NEXT_PUBLIC_API_BASE_URL. */
export const DEFAULT_API_BASE_URL =
  "https://paysplit-be-dev-14573850302.europe-west1.run.app/api/v1";

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || DEFAULT_API_BASE_URL).replace(
  /\/+$/,
  "",
);
