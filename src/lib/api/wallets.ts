import { apiRequest } from "./client";
import { ackSchema } from "./schemas";
import {
  adapter,
  get,
  isRecord,
  listFrom,
  maskAccountNumber,
  readDate,
  readMinor,
  readNumber,
  readString,
  readText,
  requireList,
  type Ctx,
} from "./normalize";

export const WALLET_ACCENT_COLORS = ["green", "orange", "purple", "blue", "red", "yellow", "teal", "pink"] as const;
export type WalletAccentColor = (typeof WALLET_ACCENT_COLORS)[number];

export interface Wallet {
  id: string;
  name: string;
  balance: number | null;
  targetAmount: number | null;
  progressPercent: number | null;
  accentColor: WalletAccentColor;
  categoryId: string | null;
  categoryName: string | null;
  createdAt: string | null;
}

export interface WalletActivity {
  id: string;
  reference: string | null;
  destination: string | null;
  categoryName: string | null;
  date: string | null;
  direction: "in" | "out" | "unknown";
  status: string | null;
  amount: number | null;
}

export interface Bank {
  code: string;
  name: string;
}

export interface Beneficiary {
  id: string;
  accountName: string;
  bankCode: string | null;
  bankName: string | null;
  maskedAccountNumber: string;
  categoryId: string | null;
  categoryName: string | null;
  narration: string | null;
  /** "unknown": the API sent no status, or one it doesn't document. It is never read as active. */
  status: "active" | "paused" | "unknown";
  createdAt: string | null;
}

export interface ResolvedAccount {
  bankCode: string;
  bankName: string | null;
  maskedAccountNumber: string;
  accountName: string;
}

export interface CreateWalletDto {
  name: string;
  categoryId: string;
  accentColor: WalletAccentColor;
  targetAmount: number | null;
}

export type UpdateWalletDto = Partial<CreateWalletDto>;

export interface CreateBeneficiaryDto {
  bankCode: string;
  accountNumber: string;
  categoryId: string;
  narration?: string;
}

export interface UpdateBeneficiaryDto {
  categoryId?: string;
  narration?: string | null;
  status?: "active" | "paused";
}

export interface WalletActivityFilters {
  page?: number;
  limit?: number;
  direction?: "all" | "in" | "out";
  search?: string;
}

export interface BeneficiaryFilters {
  page?: number;
  limit?: number;
  status?: "all" | "active" | "paused";
  search?: string;
}

function issue(ctx: Ctx, message: string) {
  ctx.addIssue({ code: "custom", message });
}

function walletFrom(raw: unknown, ctx: Ctx): Wallet | null {
  raw = get(raw, "wallet") ?? get(raw, "data.wallet") ?? raw;
  if (!isRecord(raw)) return null;
  const id = readString(raw, ["id", "walletId"]);
  if (!id) issue(ctx, "Wallet is missing its id");
  const balance = readMinor(raw, ["balance", "availableBalance", "currentBalance"], ctx, "wallet.balance");
  const targetAmount = readMinor(raw, ["targetAmount", "goalAmount", "target.amount", "goal.amount"], ctx, "wallet.targetAmount");
  // OpenAPI has no progress field; we assume whole percents (0–100), so 1 means 1%, never 100%.
  const reportedProgress = readNumber(raw, ["progressPercent", "goalProgressPercent", "progress.percent", "goal.progressPercent"]);
  const progressPercent = reportedProgress !== null
    ? Math.max(0, Math.min(100, Math.round(reportedProgress)))
    : balance !== null && targetAmount !== null && targetAmount > 0
      ? Math.max(0, Math.min(100, Math.round((balance / targetAmount) * 100)))
      : null;
  const color = readString(raw, ["accentColor", "color", "accent"]);
  const categoryId = readString(raw, ["categoryId", "category.id"]);
  return {
    id: id ?? "",
    name: readText(raw, ["name", "walletName"]) ?? "Wallet",
    balance,
    targetAmount,
    progressPercent,
    accentColor: WALLET_ACCENT_COLORS.includes(color as WalletAccentColor) ? color as WalletAccentColor : "blue",
    categoryId,
    categoryName: readString(raw, ["categoryName", "category.name"]),
    createdAt: readDate(raw, ["createdAt", "createdOn"]),
  };
}

export const walletsSchema = adapter((raw, ctx) =>
  requireList(raw, ctx, "wallets", ["wallets"]).map((item) => walletFrom(item, ctx)).filter((item): item is Wallet => item !== null),
);

export const walletSchema = adapter((raw, ctx) => walletFrom(raw, ctx) ?? (issue(ctx, "Wallet must be an object"), {
  id: "", name: "Wallet", balance: null, targetAmount: null, progressPercent: null, accentColor: "blue" as const, categoryId: null, categoryName: null, createdAt: null,
}));

function activityFrom(raw: unknown, ctx: Ctx, index: number): WalletActivity | null {
  if (!isRecord(raw)) return null;
  const amount = readMinor(raw, ["amount", "amountMinor", "value"], ctx, "walletActivity.amount");
  const directionValue = (readString(raw, ["direction", "type", "flow"]) ?? "").toLowerCase();
  const id = readString(raw, ["id", "transactionId", "reference", "referenceId"]) ?? `activity-${index}`;
  return {
    id,
    reference: readString(raw, ["reference", "referenceId", "transactionReference"]),
    destination: readText(raw, ["walletName", "destination", "destinationName", "description", "narration"]),
    categoryName: readString(raw, ["categoryName", "category.name"]),
    date: readDate(raw, ["createdAt", "date", "occurredAt", "processedAt"]),
    direction: ["in", "credit", "allocated", "money_in"].includes(directionValue) ? "in" : ["out", "debit", "moved", "money_out"].includes(directionValue) ? "out" : "unknown",
    status: readString(raw, ["status", "state"]),
    amount,
  };
}

export const walletActivitySchema = adapter((raw, ctx) =>
  requireList(raw, ctx, "wallet activity", ["activity", "transactions"]).map((item, index) => activityFrom(item, ctx, index)).filter((item): item is WalletActivity => item !== null),
);

function beneficiaryStatus(raw: unknown): Beneficiary["status"] {
  const value = readString(raw, ["status", "state"])?.toLowerCase();
  return value === "active" || value === "paused" ? value : "unknown";
}

function beneficiaryFrom(raw: unknown, ctx: Ctx): Beneficiary | null {
  raw = get(raw, "beneficiary") ?? get(raw, "data.beneficiary") ?? raw;
  if (!isRecord(raw)) return null;
  const id = readString(raw, ["id", "beneficiaryId"]);
  if (!id) issue(ctx, "Beneficiary is missing its id");
  const accountNumber = readString(raw, ["accountNumber", "account.accountNumber", "accountNumberMasked", "maskedAccountNumber"]);
  const accountName = readText(raw, ["accountName", "name", "beneficiaryName"]);
  if (!accountName) issue(ctx, "Beneficiary is missing its resolved account name");
  return {
    id: id ?? "",
    accountName: accountName ?? "Beneficiary",
    bankCode: readString(raw, ["bankCode", "bank.code"]),
    bankName: readString(raw, ["bankName", "bank.name"]),
    maskedAccountNumber: maskAccountNumber(accountNumber),
    categoryId: readString(raw, ["categoryId", "category.id"]),
    categoryName: readString(raw, ["categoryName", "category.name"]),
    narration: readText(raw, ["narration", "reference"]),
    status: beneficiaryStatus(raw),
    createdAt: readDate(raw, ["createdAt", "createdOn"]),
  };
}

export const beneficiariesSchema = adapter((raw, ctx) =>
  requireList(raw, ctx, "beneficiaries", ["beneficiaries"]).map((item) => beneficiaryFrom(item, ctx)).filter((item): item is Beneficiary => item !== null),
);

export const beneficiarySchema = adapter((raw, ctx) => beneficiaryFrom(raw, ctx) ?? (issue(ctx, "Beneficiary must be an object"), {
  id: "", accountName: "Beneficiary", bankCode: null, bankName: null, maskedAccountNumber: "••••", categoryId: null, categoryName: null, narration: null, status: "unknown" as const, createdAt: null,
}));

export const banksSchema = adapter((raw, ctx) => {
  const banks = requireList(raw, ctx, "banks", ["banks"]).filter(isRecord).map((item) => ({
    code: readString(item, ["code", "bankCode"]) ?? "",
    name: readString(item, ["name", "bankName"]) ?? "",
  }));
  if (banks.some((bank) => !bank.code || !bank.name)) issue(ctx, "Bank is missing its code or name");
  return banks;
});

export const resolvedAccountSchema = adapter((raw, ctx): ResolvedAccount => {
  const bankCode = readString(raw, ["bankCode", "bank.code"]);
  const accountName = readText(raw, ["accountName", "name"]);
  if (!bankCode) issue(ctx, "Resolved account is missing its bank code");
  if (!accountName) issue(ctx, "Resolved account is missing its account name");
  return {
    bankCode: bankCode ?? "",
    bankName: readString(raw, ["bankName", "bank.name"]),
    maskedAccountNumber: maskAccountNumber(readString(raw, ["accountNumber", "maskedAccountNumber"])),
    accountName: accountName ?? "",
  };
});

export const walletAccentColorsSchema = adapter((raw) => {
  const values = listFrom(raw, ["colors", "accentColors", "items"])
    .map((value) => typeof value === "string" ? value : readString(value, ["name", "value", "key", "color"]))
    .filter((value): value is string => Boolean(value));
  return values.filter((value): value is WalletAccentColor => WALLET_ACCENT_COLORS.includes(value as WalletAccentColor));
});

function queryString(params: object) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if ((typeof value === "string" || typeof value === "number") && value !== "") search.set(key, String(value));
  }
  const value = search.toString();
  return value ? `?${value}` : "";
}

export const getWallets = (signal?: AbortSignal) => apiRequest("/wallets", { schema: walletsSchema, signal });
export const getWalletAccentColors = (signal?: AbortSignal) => apiRequest("/wallets/accent-colors", { schema: walletAccentColorsSchema, signal });
export const getWallet = (id: string, signal?: AbortSignal) => apiRequest(`/wallets/${encodeURIComponent(id)}`, { schema: walletSchema, signal });
export const getWalletActivity = (filters: WalletActivityFilters = {}, signal?: AbortSignal) =>
  apiRequest(`/wallets/activity${queryString(filters)}`, { schema: walletActivitySchema, signal });
export const getWalletTransactions = (id: string, filters: Omit<WalletActivityFilters, "direction"> = {}, signal?: AbortSignal) =>
  apiRequest(`/wallets/${encodeURIComponent(id)}/transactions${queryString(filters)}`, { schema: walletActivitySchema, signal });
export const createWallet = (dto: CreateWalletDto) => apiRequest("/wallets", { method: "POST", body: dto, schema: walletSchema });
export const updateWallet = (id: string, dto: UpdateWalletDto) => apiRequest(`/wallets/${encodeURIComponent(id)}`, { method: "PATCH", body: dto, schema: walletSchema });
export const deleteWallet = (id: string) => apiRequest(`/wallets/${encodeURIComponent(id)}`, { method: "DELETE", schema: ackSchema });
const MOVED = new Set(["success", "successful", "succeeded", "completed", "moved"]);
/** The body is undocumented. No status at all is fine; one that isn't a known success isn't. */
const saysMoved = (body: Record<string, unknown>): boolean =>
  body.success !== false &&
  !body.error &&
  (typeof body.statusCode !== "number" || body.statusCode < 400) &&
  [body.status, body.state].every((word) => word == null || (typeof word === "string" && MOVED.has(word.toLowerCase())));
/** Money moved only if the API says so: an empty, HTML, cut-off or "failed" 2xx is unconfirmed (ADR-0004), unlike ackSchema. */
const moveResultSchema = adapter((raw, ctx): true => {
  const moved = isRecord(raw) && Object.keys(raw).length > 0 && saysMoved(raw) && Object.values(raw).every((value) => !isRecord(value) || saysMoved(value));
  if (!moved) ctx.addIssue({ code: "custom", message: "Move didn't answer a readable success" });
  return true;
});
export const moveWalletFunds = (id: string, amount: number) => apiRequest(`/wallets/${encodeURIComponent(id)}/move`, { method: "POST", body: { amount }, schema: moveResultSchema });

export const getBanks = (signal?: AbortSignal) => apiRequest("/banks", { schema: banksSchema, signal });
export const getBeneficiaries = (filters: BeneficiaryFilters = {}, signal?: AbortSignal) =>
  apiRequest(`/beneficiaries${queryString(filters)}`, { schema: beneficiariesSchema, signal });
/** The API returns at most 100 per page. Split Rules, search and deep links need them all. */
const BENEFICIARY_PAGE = 100;
export async function getAllBeneficiaries(status: BeneficiaryFilters["status"] = "all", signal?: AbortSignal): Promise<Beneficiary[]> {
  const all = new Map<string, Beneficiary>();
  for (let page = 1; ; page++) {
    const items = await getBeneficiaries({ status, page, limit: BENEFICIARY_PAGE }, signal);
    const before = all.size;
    for (const item of items) all.set(item.id, item);
    // A short page is the last one. No new ids means the server ignores `page`: stop instead of looping.
    if (items.length < BENEFICIARY_PAGE || all.size === before) return [...all.values()];
  }
}
export const getBeneficiary = (id: string, signal?: AbortSignal) => apiRequest(`/beneficiaries/${encodeURIComponent(id)}`, { schema: beneficiarySchema, signal });
export const getBeneficiaryTransactions = (id: string, filters: Pick<BeneficiaryFilters, "page" | "limit" | "search"> = {}, signal?: AbortSignal) =>
  apiRequest(`/beneficiaries/${encodeURIComponent(id)}/transactions${queryString(filters)}`, { schema: walletActivitySchema, signal });
export const resolveBeneficiaryAccount = (dto: Pick<CreateBeneficiaryDto, "bankCode" | "accountNumber">) =>
  apiRequest("/beneficiaries/resolve", { method: "POST", body: dto, schema: resolvedAccountSchema });
export const createBeneficiary = (dto: CreateBeneficiaryDto) => apiRequest("/beneficiaries", { method: "POST", body: dto, schema: beneficiarySchema });
export const updateBeneficiary = (id: string, dto: UpdateBeneficiaryDto) => apiRequest(`/beneficiaries/${encodeURIComponent(id)}`, { method: "PATCH", body: dto, schema: beneficiarySchema });
export const deleteBeneficiary = (id: string) => apiRequest(`/beneficiaries/${encodeURIComponent(id)}`, { method: "DELETE", schema: ackSchema });

