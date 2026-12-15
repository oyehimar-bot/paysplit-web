import { getErrorMessage, isApiError, knownErrorCopy } from "@/lib/api";

/**
 * Actionable copy for KYC steps: known codes first (error-copy.ts), then by HTTP status.
 * All copy is app-owned: the API's own `message` is never shown, because it may be a
 * developer string.
 */
export function kycErrorMessage(error: unknown, step: "profile" | "identity" | "liveness"): string {
  if (!isApiError(error)) return getErrorMessage(error);
  const mapped = knownErrorCopy(error.code);
  if (mapped) return mapped;

  switch (error.status) {
    case 400:
      return "Some details weren't accepted. Check them and try again.";
    case 409:
      return step === "liveness"
        ? "Finish the ID step before taking your selfie."
        : "Your verification progress changed. Refresh the page to continue from the right step.";
    case 422:
      return step === "liveness"
        ? "We couldn't match your selfie. Face the camera in good light, remove hats or glasses, and try again."
        : "Check that the details match your ID exactly, then try again.";
    case 429:
      return "You've reached today's attempt limit. Try again tomorrow, or contact support.";
    case 503:
      return "Our verification partner is unavailable right now. Please try again in a few minutes.";
    default:
      return getErrorMessage(error);
  }
}
