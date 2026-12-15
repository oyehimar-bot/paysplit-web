import { apiRequest } from "./client";
import {
  adapter,
  get,
  isRecord,
  listFrom,
  readDate,
  readMinor,
  readNumber,
  readString,
  type Ctx,
} from "./normalize";

// ---- GET /dashboard/summary ---------------------------------------------------

export interface DashboardSummary {
  currency: string | null;
  salaryAccount: {
    balance: number | null;
    accountNumber: string | null;
    accountName: string | null;
    status: string | null;
  };
  salaryReceived: { amount: number | null; period: string | null };
  allocated: { amount: number | null; activeRules: number | null; percentOfSalary: number | null };
  wallets: { total: number | null; count: number | null; targetCount: number | null };
  nextSplitRun: { date: string | null; fundStatus: string | null };
  nextPayday: string | null;
  partition: { remaining: number | null; wallets: number | null; beneficiaries: number | null };
}

function normalizeSummary(raw: unknown, ctx: Ctx): DashboardSummary {
  const nextRun = get(raw, "nextSplitRun");
  return {
    currency: readString(raw, ["currency", "salaryAccount.currency", "balance.currency"]),
    salaryAccount: {
      balance: readMinor(
        raw,
        ["salaryAccount.balance", "salaryAccount.availableBalance", "salaryAccountBalance", "balance"],
        ctx,
        "salaryAccount.balance",
      ),
      accountNumber: readString(raw, [
        "salaryAccount.maskedAccountNumber",
        "salaryAccount.accountNumber",
        "accountNumber",
      ]),
      accountName: readString(raw, ["salaryAccount.accountName", "accountName"]),
      status: readString(raw, ["salaryAccount.status", "salaryAccountStatus"]),
    },
    salaryReceived: {
      amount: readMinor(
        raw,
        ["salaryReceived", "salary.received", "received", "salaryReceivedThisMonth"],
        ctx,
        "salaryReceived",
      ),
      period: readString(raw, ["salaryReceived.period", "salaryReceived.periodLabel", "period", "periodLabel"]),
    },
    allocated: {
      amount: readMinor(
        raw,
        ["splitAllocation", "allocated", "totalAllocated", "allocatedFunds", "allocation"],
        ctx,
        "splitAllocation",
      ),
      activeRules: readNumber(raw, [
        "splitAllocation.activeRules",
        "splitAllocation.activeRuleCount",
        "splitAllocation.rulesCount",
        "splitAllocation.count",
        "allocated.activeRules",
        "activeRules",
      ]),
      percentOfSalary: readNumber(raw, [
        "splitAllocation.percentOfSalary",
        "splitAllocation.percent",
        "splitAllocation.percentage",
        "allocated.percentOfSalary",
        "allocated.percent",
      ]),
    },
    wallets: {
      total: readMinor(
        raw,
        ["wallets.total", "wallets.totalBalance", "wallets.balance", "walletsTotal", "totalInWallets", "wallets"],
        ctx,
        "wallets.total",
      ),
      count: readNumber(raw, ["wallets.count", "wallets.activeCount", "wallets.active", "walletCount"]),
      targetCount: readNumber(raw, ["wallets.withTargetCount", "wallets.targetCount", "wallets.withTarget"]),
    },
    nextSplitRun: {
      date:
        typeof nextRun === "string"
          ? readDate(raw, ["nextSplitRun"])
          : readDate(raw, [
              "nextSplitRun.date",
              "nextSplitRun.expectedDate",
              "nextSplitRun.expectedAt",
              "nextSplitRun.scheduledFor",
              "nextSplitRunDate",
            ]),
      fundStatus: readString(raw, ["nextSplitRun.fundStatus", "nextSplitRun.status", "fundStatus"]),
    },
    nextPayday: readDate(raw, ["nextPayday", "nextPaydayDate", "payday.nextDate", "income.nextPayday", "nextExpectedSalaryDate"]),
    partition: {
      remaining: readMinor(
        raw,
        ["partition.remaining", "partition.salaryRemaining", "salaryRemaining", "remaining"],
        ctx,
        "partition.remaining",
      ),
      wallets: readMinor(raw, ["partition.wallets", "partition.toWallets"], ctx, "partition.wallets"),
      beneficiaries: readMinor(
        raw,
        ["partition.beneficiaries", "partition.toBeneficiaries"],
        ctx,
        "partition.beneficiaries",
      ),
    },
  };
}

export const dashboardSummarySchema = adapter(normalizeSummary);

// ---- GET /dashboard/cash-flow -------------------------------------------------

export interface CashFlowBucket {
  label: string;
  date: string | null;
  /** Null when the API left the amount out, which isn't the same as ₦0. */
  wallets: number | null;
  beneficiaries: number | null;
}
export interface CashFlow {
  currency: string | null;
  /** Change from last month in percent (18 = +18%). Null when the API sends none. */
  monthOverMonth: number | null;
  buckets: CashFlowBucket[];
}

/** "2026-12" → "Dec 2026" and "2026-12-01" → "1 Dec"; any other label is shown as sent. */
function bucketLabel(label: string | null): string | null {
  const [, month, day] = /^(\d{4}-\d{2})(-\d{2})?$/.exec(label ?? "") ?? [];
  const date = month ? new Date(`${month}${day ?? "-01"}T00:00:00Z`) : null;
  if (!date || Number.isNaN(date.getTime())) return label;
  return new Intl.DateTimeFormat(undefined, { timeZone: "UTC", month: "short", ...(day ? { day: "numeric" } : { year: "numeric" }) }).format(date);
}

function normalizeCashFlow(raw: unknown, ctx: Ctx): CashFlow {
  const items = listFrom(raw, ["buckets", "series", "months", "points"]);
  const buckets = items.filter(isRecord).map((item, index) => ({
    label: bucketLabel(readString(item, ["label", "month", "period", "bucket", "date"])) ?? `Period ${index + 1}`,
    date: readDate(item, ["date", "start", "from", "period", "month"]),
    wallets:
      readMinor(item, ["wallets", "toWallets", "walletAllocations", "wallet"], ctx, "cashFlow.wallets"),
    beneficiaries:
      readMinor(
        item,
        ["beneficiaries", "toBeneficiaries", "beneficiaryTransfers", "beneficiary"],
        ctx,
        "cashFlow.beneficiaries",
      ),
  }));
  return {
    currency: readString(raw, ["currency"]),
    monthOverMonth: readNumber(raw, ["monthOverMonth.changePercent", "monthOverMonth.percent", "monthOverMonth.percentage", "monthOverMonth"]),
    buckets,
  };
}

export const cashFlowSchema = adapter(normalizeCashFlow);

// ---- GET /setup/progress ------------------------------------------------------

export type SetupStepKey = "income" | "wallet" | "beneficiary" | "splitRule";
export interface SetupStep {
  key: SetupStepKey;
  label: string;
  done: boolean;
}
export interface SetupProgress {
  percent: number;
  complete: boolean;
  /** Empty when the API sent no checklist. */
  steps: SetupStep[];
}

const SETUP_STEPS: readonly { key: SetupStepKey; field: string; label: string }[] = [
  { key: "income", field: "salaryDateSet", label: "Add your salary and Payday" },
  { key: "wallet", field: "hasWallet", label: "Create a Wallet" },
  { key: "beneficiary", field: "hasBeneficiary", label: "Add a Beneficiary" },
  { key: "splitRule", field: "hasSplitRule", label: "Create a Split Rule" },
];

/**
 * `{ onboarding: { setupChecklist, progress, nextStep } }`. Two fields are left alone on purpose:
 * `setupChecklist.completed` is about the whole list, not a fifth step, and `progress.percent` also
 * counts sign-up and KYC, so the percentage on a card that says "Four steps" comes from the four steps.
 */
function normalizeSetupProgress(raw: unknown): SetupProgress {
  const checklist = get(raw, "onboarding.setupChecklist") ?? get(raw, "setupChecklist");
  const known = isRecord(checklist) && SETUP_STEPS.some(({ field }) => typeof checklist[field] === "boolean");
  const steps = known ? SETUP_STEPS.map(({ key, field, label }) => ({ key, label, done: checklist[field] === true })) : [];
  const done = steps.filter((step) => step.done).length;
  return { percent: steps.length ? Math.round((done / steps.length) * 100) : 0, complete: steps.length > 0 && done === steps.length, steps };
}

export const setupProgressSchema = adapter((raw) => normalizeSetupProgress(raw));

// ---- Endpoints -----------------------------------------------------------------

export const getDashboardSummary = (signal?: AbortSignal) =>
  apiRequest("/dashboard/summary", { schema: dashboardSummarySchema, signal });

/** YYYY-MM-DD, inclusive, Lagos days. Empty = the API's own default (the last 9 months). */
export interface CashFlowRange {
  from: string;
  to: string;
}

export const getCashFlow = (range: CashFlowRange, signal?: AbortSignal) => {
  const query = new URLSearchParams(Object.entries(range).filter(([, day]) => day)).toString();
  return apiRequest(`/dashboard/cash-flow${query ? `?${query}` : ""}`, { schema: cashFlowSchema, signal });
};

export const getSetupProgress = (signal?: AbortSignal) =>
  apiRequest("/setup/progress", { schema: setupProgressSchema, signal });

// ---- Income (PUT /setup/income) ----------------------------------------------------

export interface UpsertIncomeDto {
  employerName: string;
  /** Integer Minor Units (kobo). */
  monthlyAmount: number;
  paydayDay: number;
}

export interface Income {
  employerName: string | null;
  monthlyAmount: number | null;
  paydayDay: number | null;
  currency: string | null;
}

function normalizeIncome(raw: unknown, ctx: Ctx): Income | null {
  const source = isRecord(raw) && isRecord(raw.income) ? raw.income : raw;
  if (!isRecord(source)) return null;
  // An acknowledgement body with no income fields is "no income data", not a blank income.
  const known = ["employerName", "employer", "monthlyAmount", "amount", "paydayDay", "payday"];
  if (!known.some((key) => key in source)) return null;
  return {
    employerName: readString(source, ["employerName", "employer"]),
    monthlyAmount: readMinor(source, ["monthlyAmount", "amount"], ctx, "income.monthlyAmount"),
    paydayDay: readNumber(source, ["paydayDay", "payday"]),
    currency: readString(source, ["currency"]),
  };
}

export const incomeSchema = adapter(normalizeIncome);

/** Documented as "null if not set yet", so an empty or `null` body is a valid answer here. */
export const getIncome = (signal?: AbortSignal) => apiRequest("/setup/income", { schema: incomeSchema, signal, allowEmpty: true });

export const putIncome = (dto: UpsertIncomeDto) =>
  apiRequest("/setup/income", { method: "PUT", body: dto, schema: incomeSchema });
