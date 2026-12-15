import { isApiError } from "./errors";

/** API error code -> Customer-facing copy. */
const ERROR_COPY: Record<string, string> = {
  KYC_REQUIRED: "Verify your identity first. You need that before you can add a Beneficiary or create a Split Rule.",
  ACCOUNT_SETUP_INCOMPLETE: "Finish setting up your account to log in.",
  WALLET_NOT_EMPTY: "This Wallet still holds money. Move it to your Salary Account first.",
  INSUFFICIENT_BALANCE: "That's more than this Wallet holds.",
  DESTINATION_HAS_RULE: "This Destination already has a Split Rule.",
  ALLOCATION_EXCEEDS_SALARY: "These Split Rules add up to more than your monthly salary.",
  SALARY_ACCOUNT_NOT_ACTIVE: "Your Salary Account isn't active yet.",
  NO_ACTIVE_RULES: "You have no active Split Rules to run.",
  NOTHING_TO_SPLIT: "There's nothing in your Salary Account to split right now.",
  INVALID_RULE_VALUE: "Check the amount or percentage. Percentages must be above 0 and up to 100, with at most 2 decimal places.",
  DESTINATION_NOT_FOUND: "That Wallet or Beneficiary no longer exists. Choose another Destination.",
  SPLIT_RULE_NOT_FOUND: "This Split Rule no longer exists. Refresh to see your current Split Rules.",
  SPLIT_RUN_NOT_FOUND: "We couldn't find this Split Run.",
  NAME_LOCKED: "Your name is locked after KYC approval.",
  // Wallets and Beneficiaries
  BENEFICIARY_EXISTS: "You've already added this account as a Beneficiary.",
  ACCOUNT_NOT_FOUND: "We couldn't find an account with that number at this bank. Check the 10 digits and the bank.",
  UNKNOWN_BANK: "We don't recognise that bank. Choose your bank from the list.",
  INVALID_CATEGORY: "Choose a category from the list.",
  BANK_LOOKUP_UNAVAILABLE: "The bank account lookup isn't working right now. Try again in a minute.",
  WALLET_NAME_TAKEN: "You already have a Wallet with this name. Choose another name.",
  // Settings
  INVALID_CURRENT_PASSWORD: "Your current password is wrong. Check it and try again.",
  PASSWORD_UNCHANGED: "Your new password must be different from your current one.",
  INVALID_PHONE: "Enter a valid mobile number for your country.",
  // KYC + Salary Account identity (POST /salary-account/identity, /kyc/identity/nigeria)
  SALARY_ACCOUNT_IDENTITY_NOT_NEEDED: "Your Salary Account doesn't need another ID right now. Refresh to see its latest status.",
  ID_ALREADY_USED: "This ID number is already linked to another PaySplit account. Check the number, or contact support if it's yours.",
  IDENTITY_NOT_FOUND: "We couldn't find a record for that number. Check the 11 digits and try again.",
  NAME_MISMATCH: "The name on this ID doesn't match the name on your PaySplit account. Use an ID in your own name.",
  DOB_MISMATCH: "The date of birth on this NIN doesn't match your verified details. Try your BVN instead.",
  ATTEMPTS_EXCEEDED: "You've reached today's attempt limit. Try again tomorrow, or contact support.",
  PROVIDER_UNAVAILABLE: "Our verification partner is unavailable right now. Please try again in a few minutes.",
};

/** Customer copy for a known API error code, if we have one. */
export function knownErrorCopy(code: string | undefined): string | undefined {
  return code ? ERROR_COPY[code] : undefined;
}

/** The API wants KYC approval first (403 KYC_REQUIRED): show the message with a link to /kyc. */
export const needsKyc = (error: unknown): boolean => isApiError(error) && error.code === "KYC_REQUIRED";

const NOT_ENOUGH_MONEY = "There wasn't enough money left in your Salary Account.";
/** Reason fields describe a Split Run or a transfer, not a Wallet move, so this code means something else there. */
const REASON_COPY: Record<string, string> = { INSUFFICIENT_BALANCE: NOT_ENOUGH_MONEY, INSUFFICIENT_FUNDS: NOT_ENOUGH_MONEY };

/**
 * Our sentence for a `reason` or `failureReason` field: a code ("NAME_MISMATCH") or its words ("Name mismatch").
 * Anything else is the backend's own text. It is never shown: the caller adds a general sentence.
 */
export function reasonCopy(reason: string | null | undefined): string | undefined {
  const code = reason?.trim().replace(/[^a-z0-9]+/gi, "_").replace(/_+$/, "").toUpperCase();
  return code ? (REASON_COPY[code] ?? ERROR_COPY[code]) : undefined;
}

export const NETWORK_ERROR_COPY = "We couldn't load this. Check your connection and try again.";
export const SERVER_ERROR_COPY = "PaySplit is having trouble right now. Try again in a few minutes.";
const FALLBACK_COPY = "Something went wrong. Please try again.";

/** App-owned copy for codes we don't map: the API's own message is never shown. */
const STATUS_COPY: Record<number, string> = {
  400: "Some details weren't accepted. Check them and try again.",
  401: "Your session has ended. Log in again.",
  403: "You can't do this with your account.",
  404: "We couldn't find this. It may have been removed.",
  409: "Something changed since this page loaded. Refresh and try again.",
  422: "Some details weren't accepted. Check them and try again.",
};

/**
 * Customer copy for any error. `byStatus` lets a call site name what a status
 * means on its route (e.g. 401 on login = wrong email or password).
 */
export function getErrorMessage(
  error: unknown,
  byStatus: Partial<Record<number, string>> = {},
  fallback = FALLBACK_COPY,
): string {
  if (!isApiError(error)) return fallback;
  if (ERROR_COPY[error.code]) return ERROR_COPY[error.code];
  if (byStatus[error.status]) return byStatus[error.status]!;
  if (error.code === "INVALID_RESPONSE") return "PaySplit sent an unexpected response. Please try again.";
  if (error.status === 0) return NETWORK_ERROR_COPY;
  if (error.status >= 500) return SERVER_ERROR_COPY;
  if (error.status === 429) return "Too many attempts. Wait a moment and try again.";
  return STATUS_COPY[error.status] ?? fallback;
}
