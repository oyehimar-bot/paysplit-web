import { apiCsv, apiRequest } from "./client";
import {
  adapter,
  get,
  isRecord,
  maskAccountNumber,
  maskAccountNumbersIn,
  readDate,
  readMinor,
  readNumber,
  readString,
  readText,
  requireList,
  type Ctx,
} from "./normalize";

// ---- GET /transactions ----------------------------------------------------------

export interface TransactionItem {
  /** React key; falls back to the reference or the row number. */
  id: string;
  /** The API's own id for GET /transactions/{id}; null when it sent none (no detail link then). */
  serverId: string | null;
  reference: string | null;
  description: string;
  category: string | null;
  type: string | null;
  source: string | null;
  destination: string | null;
  date: string | null;
  status: string;
  /** Negative when money leaves the Salary Account. */
  signedAmount: number | null;
  /** Unsigned amount, shown without a sign when the direction is unknown. */
  amount: number | null;
  currency: string | null;
}
export interface TransactionPage {
  items: TransactionItem[];
  total: number | null;
}

/** A name, or a `{ name, accountNumber }` object. Account numbers are masked here, before the cache. */
function readParty(source: unknown, key: "source" | "destination"): string | null {
  const name = readText(source, [
    `${key}.name`,
    `${key}.accountName`,
    `${key}.label`,
    `${key}Name`,
    key,
    ...(key === "destination" ? ["wallet.name", "walletName", "beneficiary.accountName", "beneficiary.name", "beneficiaryName"] : []),
  ]);
  const account = readString(source, [`${key}.maskedAccountNumber`, `${key}.accountNumber`, `${key}AccountNumber`]);
  const bank = readString(source, [`${key}.bankName`, `${key}BankName`]);
  const parts = [name, bank && maskAccountNumbersIn(bank), account ? maskAccountNumber(account) : null].filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : null;
}

/**
 * One money field on its own: `unusable` when the API sent something that isn't an
 * integer number of Minor Units. It is never rounded, and it doesn't take the rest
 * of the list or the receipt down with it.
 */
function readMinorAlone(source: unknown, paths: string[], ctx: Ctx) {
  let unusable = false;
  const value = readMinor(source, paths, { ...ctx, addIssue: () => void (unusable = true) }, "");
  return { value, unusable };
}

/** Signed and unsigned amount, or null for each part the API left out or contradicts itself about. */
function readAmounts(item: unknown, ctx: Ctx): Pick<TransactionItem, "amount" | "signedAmount"> {
  const unsigned = readMinorAlone(item, ["amount"], ctx);
  const signed = readMinorAlone(item, ["signedAmount"], ctx);
  if (unsigned.unusable || signed.unusable) return { amount: null, signedAmount: null };
  const size = unsigned.value ?? signed.value;
  if (size === null) return { amount: null, signedAmount: null };
  // Two different sizes: neither can be trusted.
  if (signed.value !== null && Math.abs(signed.value) !== Math.abs(size)) return { amount: null, signedAmount: null };
  const amount = Math.abs(size);
  const direction = readString(item, ["direction"])?.toLowerCase();
  const sign = direction === "out" || direction === "debit" ? -1 : direction === "in" || direction === "credit" ? 1 : null;
  if (signed.value === null) return { amount, signedAmount: sign === null ? null : sign * amount };
  // The sign and the direction disagree: show the amount without a sign.
  return { amount, signedAmount: sign !== null && signed.value * sign < 0 ? null : signed.value };
}

function transactionFrom(item: unknown, ctx: Ctx, fallbackId: string): TransactionItem {
  const serverId = readString(item, ["id", "_id"]);
  return {
    id: serverId ?? readString(item, ["reference"]) ?? fallbackId,
    serverId,
    reference: readString(item, ["reference", "ref"]),
    description:
      readText(item, ["description", "destinationName", "destination.name", "title", "narration", "ruleName"]) ??
      "Ledger Transaction",
    category: readString(item, ["category.name", "category", "categoryName"]),
    type: readString(item, ["type", "kind"]),
    source: readParty(item, "source"),
    destination: readParty(item, "destination"),
    date: readDate(item, ["createdAt", "date", "occurredAt", "completedAt"]),
    status: readString(item, ["status"])?.toLowerCase() ?? "unknown",
    ...readAmounts(item, ctx),
    currency: readString(item, ["currency"]),
  };
}

export const transactionPageSchema = adapter((raw, ctx): TransactionPage => ({
  items: requireList(raw, ctx, "transactions", ["transactions"])
    .filter(isRecord)
    .map((item, index) => transactionFrom(item, ctx, `row-${index}`)),
  total: readNumber(raw, ["total", "meta.total", "pagination.total", "totalItems"]),
}));

// ---- GET /transactions/{id} -------------------------------------------------------

export interface TransactionDetail extends TransactionItem {
  narration: string | null;
  /** Integer Minor Units; null when the API sent no fee (not the same as a zero fee). */
  fee: number | null;
  /** The API sent a fee we can't read as Minor Units. */
  feeUnusable: boolean;
  providerReference: string | null;
  failureReason: string | null;
  splitRuleName: string | null;
  splitRunId: string | null;
}

function normalizeTransactionDetail(raw: unknown, ctx: Ctx): TransactionDetail {
  const wrapped = get(raw, "transaction");
  const item = isRecord(wrapped) ? { ...(isRecord(raw) ? raw : {}), ...wrapped } : raw;
  const base = transactionFrom(item, ctx, "");
  // A receipt is a financial record: without an identity, an amount or a status there is nothing to show.
  if (base.id === "") ctx.addIssue({ code: "custom", message: "transaction is missing its id and reference" });
  if (base.amount === null) ctx.addIssue({ code: "custom", message: "transaction.amount is missing, unusable or contradictory" });
  const fee = readMinorAlone(item, ["fee", "fees", "feeAmount"], ctx);
  return {
    ...base,
    narration: readText(item, ["narration", "note"]),
    fee: fee.value,
    feeUnusable: fee.unusable,
    providerReference: readString(item, ["providerReference", "provider.reference", "providerRef", "sessionId"]),
    failureReason: readText(item, ["failureReason", "reason", "statusReason"]),
    splitRuleName: readText(item, ["splitRule.name", "splitRuleName", "rule.name", "ruleName"]),
    splitRunId: readString(item, ["splitRunId", "splitRun.id", "runId", "run.id"]),
  };
}

export const transactionDetailSchema = adapter(normalizeTransactionDetail);

// ---- Filters (shared by the list and the CSV export) ----------------------------------

export const TRANSACTION_TYPES = ["all", "wallet", "beneficiary", "salary"] as const;
export const TRANSACTION_DIRECTIONS = ["all", "in", "out"] as const;
export const TRANSACTION_STATUSES = ["pending", "success", "failed", "reversed"] as const;

export interface TransactionFilters {
  type: (typeof TRANSACTION_TYPES)[number];
  direction: (typeof TRANSACTION_DIRECTIONS)[number];
  status: (typeof TRANSACTION_STATUSES)[number] | "all";
  search: string;
  /** YYYY-MM-DD, inclusive, Lagos time. Empty = no limit. */
  from: string;
  to: string;
}

/** Query string without defaults, so the same filters always give the same URL. */
export function transactionQuery(filters: TransactionFilters, paging?: { page: number; limit: number }): string {
  const params = new URLSearchParams();
  if (paging) {
    params.set("page", String(paging.page));
    params.set("limit", String(paging.limit));
  }
  for (const key of ["type", "direction", "status"] as const) if (filters[key] !== "all") params.set(key, filters[key]);
  for (const key of ["search", "from", "to"] as const) if (filters[key]) params.set(key, filters[key]);
  const query = params.toString();
  return query ? `?${query}` : "";
}

// ---- Endpoints ---------------------------------------------------------------------

export const getRecentTransactions = ({ type, search }: Pick<TransactionFilters, "type" | "search">, signal?: AbortSignal) => {
  const filters = transactionQuery({ type, search, direction: "all", status: "all", from: "", to: "" });
  return apiRequest(`/transactions?limit=5${filters.replace("?", "&")}`, { schema: transactionPageSchema, signal });
};

export const getTransactions = (filters: TransactionFilters, paging: { page: number; limit: number }, signal?: AbortSignal) =>
  apiRequest(`/transactions${transactionQuery(filters, paging)}`, { schema: transactionPageSchema, signal });

export const getTransaction = (id: string, signal?: AbortSignal) =>
  apiRequest(`/transactions/${encodeURIComponent(id)}`, { schema: transactionDetailSchema, signal });

/** The API caps the file at this many rows. */
export const EXPORT_ROW_LIMIT = 5_000;

export const exportTransactions = (filters: TransactionFilters) => apiCsv(`/transactions/export${transactionQuery(filters)}`);
