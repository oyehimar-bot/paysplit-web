import { basisPointsFromApiValue } from "@/lib/money";
import { apiRequest } from "./client";
import { ackSchema } from "./schemas";
import { adapter, get, isRecord, listFrom, pick, readDate, readMinor, readNumber, readString, readText, type Ctx } from "./normalize";

/**
 * Split Rules and Split Runs. Every success body here is untyped in
 * /docs-json, so each adapter reads a short list of likely keys (ADR-0002) and
 * the assumptions are listed in README.md.
 */

export type SplitDestinationType = "wallet" | "beneficiary";
export type SplitMethod = "fixed" | "percentage";
/** "unknown": the API sent no status, or one it doesn't document. It is never read as active. */
export type SplitRuleStatus = "active" | "paused" | "unknown";

export interface SplitRule {
  id: string;
  name: string;
  priority: number;
  destinationType: SplitDestinationType;
  walletId: string | null;
  beneficiaryId: string | null;
  destinationName: string | null;
  accentColor: string | null;
  method: SplitMethod;
  /** fixed: Minor Units. percentage: basis points (12.5% = 1250). 0 when `valueValid` is false. */
  value: number;
  /** False when the API value can't be read safely; only this Split Rule is marked, the list still loads. */
  valueValid: boolean;
  /** False when the API priority is missing or outside 1–100; `priority` is then only a sort position. */
  priorityKnown: boolean;
  status: SplitRuleStatus;
  allocatedThisMonth: number | null;
  createdAt: string | null;
}

export interface SplitRuleSummary {
  monthlySalary: number | null;
  totalAllocated: number | null;
  remainder: number | null;
  currency: string | null;
}

export interface SplitRunItem {
  id: string;
  ruleId: string | null;
  name: string;
  destinationType: SplitDestinationType | null;
  amount: number | null;
  status: string;
  reference: string | null;
  reason: string | null;
}

export type SplitRunTrigger = "automatic" | "manual" | "unknown";

export interface SplitRun {
  id: string;
  status: string;
  trigger: SplitRunTrigger;
  createdAt: string | null;
  startingBalance: number | null;
  totalAllocated: number | null;
  items: SplitRunItem[];
  skipped: SplitRunItem[];
  counts: { allocated: number | null; processing: number | null; skipped: number | null };
}

export interface SplitRunPage {
  runs: SplitRun[];
  total: number | null;
}

export interface CreateSplitRuleDto {
  name: string;
  priority: number;
  destinationType: SplitDestinationType;
  walletId?: string;
  beneficiaryId?: string;
  method: SplitMethod;
  /** fixed: Minor Units (kobo). percentage: percent number, up to 2 decimals. */
  value: number;
  status?: "active" | "paused";
}

export type UpdateSplitRuleDto = Partial<CreateSplitRuleDto>;

function issue(ctx: Ctx, message: string) {
  ctx.addIssue({ code: "custom", message });
}

function readMethod(raw: unknown): SplitMethod | null {
  const value = (readString(raw, ["method", "allocationMethod", "type"]) ?? "").toLowerCase();
  if (["fixed", "fixed_amount", "amount", "flat"].includes(value)) return "fixed";
  if (["percentage", "percent", "pct"].includes(value)) return "percentage";
  return null;
}

function readDestinationType(raw: unknown): SplitDestinationType | null {
  const value = (readString(raw, ["destinationType", "destination.type", "targetType"]) ?? "").toLowerCase();
  if (value === "wallet") return "wallet";
  if (value === "beneficiary") return "beneficiary";
  if (readString(raw, ["walletId", "wallet.id"])) return "wallet";
  if (readString(raw, ["beneficiaryId", "beneficiary.id"])) return "beneficiary";
  return null;
}

function readRuleStatus(raw: unknown): SplitRuleStatus {
  const value = (readString(raw, ["status", "state"]) ?? "").toLowerCase();
  return value === "active" || value === "paused" ? value : "unknown";
}

/** Collects value problems for one Split Rule instead of failing the whole response. */
function localCtx(): { ctx: Ctx; failed: () => boolean } {
  let failed = false;
  return { ctx: { addIssue: () => { failed = true; } } as unknown as Ctx, failed: () => failed };
}

function ruleFrom(raw: unknown, ctx: Ctx): SplitRule | null {
  raw = get(raw, "rule") ?? get(raw, "splitRule") ?? raw;
  if (!isRecord(raw)) return null;
  const id = readString(raw, ["id", "ruleId"]);
  if (!id) issue(ctx, "Split Rule is missing its id");
  const method = readMethod(raw);
  if (!method) issue(ctx, "Split Rule has an unknown method");
  const destinationType = readDestinationType(raw);
  if (!destinationType) issue(ctx, "Split Rule has an unknown destination type");

  let value: number | null = null;
  if (method === "fixed") {
    const local = localCtx();
    value = readMinor(raw, ["value", "amount", "fixedAmount"], local.ctx, "splitRule.value");
    if (local.failed()) value = null;
  } else if (method === "percentage") {
    value = basisPointsFromApiValue(pick(raw, ["value", "percentage", "percent"]));
  }

  const walletId = readString(raw, ["walletId", "wallet.id"]) ?? (destinationType === "wallet" ? readString(raw, ["destinationId", "destination.id"]) : null);
  const beneficiaryId = readString(raw, ["beneficiaryId", "beneficiary.id"]) ?? (destinationType === "beneficiary" ? readString(raw, ["destinationId", "destination.id"]) : null);
  const priority = readNumber(raw, ["priority", "order", "position"]);
  const priorityKnown = priority !== null && Number.isInteger(priority) && priority >= 1 && priority <= 100;

  return {
    id: id ?? "",
    name: readText(raw, ["name", "ruleName", "title"]) ?? "Split Rule",
    // Out-of-range integers keep their order; a missing priority sorts last.
    priority: priority !== null && Number.isInteger(priority) ? priority : 1000,
    priorityKnown,
    destinationType: destinationType ?? "wallet",
    walletId,
    beneficiaryId,
    destinationName: readText(raw, [
      "destinationName",
      "destination.name",
      "destination.accountName",
      "wallet.name",
      "beneficiary.accountName",
      "beneficiary.name",
    ]),
    accentColor: readString(raw, ["accentColor", "wallet.accentColor", "destination.accentColor"]),
    method: method ?? "fixed",
    value: value ?? 0,
    valueValid: value !== null,
    status: readRuleStatus(raw),
    allocatedThisMonth: readMinor(raw, ["allocatedThisMonth", "allocatedAmount", "monthlyAllocated", "allocated.thisMonth"], ctx, "splitRule.allocatedThisMonth"),
    createdAt: readDate(raw, ["createdAt", "dateCreated", "createdOn"]),
  };
}

function asList(raw: unknown, ctx: Ctx, label: string, keys: readonly string[]): unknown[] {
  const hasList = Array.isArray(raw) || (isRecord(raw) && [...keys, "items", "data", "results", "rows", "records"].some((key) => Array.isArray(get(raw, key))));
  if (!hasList) issue(ctx, `${label} must be a list`);
  return listFrom(raw, keys);
}

const byPriority = (a: SplitRule, b: SplitRule) => a.priority - b.priority || a.name.localeCompare(b.name);

export const splitRulesSchema = adapter((raw, ctx) =>
  asList(raw, ctx, "Split Rules", ["rules", "splitRules"]).map((item) => ruleFrom(item, ctx)).filter((rule): rule is SplitRule => rule !== null).sort(byPriority),
);

export const splitRuleSchema = adapter((raw, ctx): SplitRule => {
  const rule = ruleFrom(raw, ctx);
  if (!rule) issue(ctx, "Split Rule must be an object");
  return rule ?? { id: "", name: "Split Rule", priority: 1000, priorityKnown: false, destinationType: "wallet", walletId: null, beneficiaryId: null, destinationName: null, accentColor: null, method: "fixed", value: 0, valueValid: false, status: "unknown", allocatedThisMonth: null, createdAt: null };
});

export const splitRuleSummarySchema = adapter((raw, ctx): SplitRuleSummary => {
  if (!isRecord(raw)) issue(ctx, "Split Rule summary must be an object");
  const source = get(raw, "summary") ?? raw;
  return {
    monthlySalary: readMinor(source, ["baselineSalary", "monthlySalaryBaseline", "monthlyAmount", "monthlySalary", "baseline", "salaryBaseline", "income.monthlyAmount"], ctx, "summary.monthlySalary"),
    totalAllocated: readMinor(source, ["totalAllocated", "allocated", "allocatedAmount", "allocatedTotal"], ctx, "summary.totalAllocated"),
    remainder: readMinor(source, ["remainder", "remaining", "unallocated", "spendAccountRemainder", "salaryAccountRemainder"], ctx, "summary.remainder"),
    currency: readString(source, ["currency"]),
  };
});

const MANUAL_TRIGGERS = ["manual", "run_now", "runnow", "on_demand", "user"];
const AUTOMATIC_TRIGGERS = ["automatic", "auto", "scheduled", "payday", "salary_credit", "salary", "system"];

function triggerFrom(raw: unknown): SplitRunTrigger {
  const value = (readString(raw, ["trigger", "triggerType", "source", "triggeredBy", "type"]) ?? "").toLowerCase();
  if (MANUAL_TRIGGERS.includes(value)) return "manual";
  if (AUTOMATIC_TRIGGERS.includes(value)) return "automatic";
  return "unknown";
}

function itemFrom(raw: unknown, ctx: Ctx, index: number, fallbackStatus: string): SplitRunItem | null {
  if (!isRecord(raw)) return null;
  const type = readDestinationType(raw);
  return {
    id: readString(raw, ["id", "transactionId", "reference", "ruleId", "splitRuleId"]) ?? `item-${index}`,
    ruleId: readString(raw, ["ruleId", "splitRuleId", "rule.id"]),
    name: readText(raw, ["destinationName", "destination.name", "ruleName", "rule.name", "name", "description", "narration"]) ?? "Split Rule",
    destinationType: type,
    amount: readMinor(raw, ["amount", "allocatedAmount", "requiredAmount", "value"], ctx, "splitRun.item.amount"),
    // A missing status is never read as success.
    status: (readString(raw, ["status", "state"]) ?? fallbackStatus).toLowerCase(),
    reference: readString(raw, ["reference", "transactionReference"]),
    reason: readText(raw, ["reason", "skipReason", "message"]),
  };
}

function runFrom(raw: unknown, ctx: Ctx): SplitRun | null {
  const root = raw;
  raw = get(raw, "splitRun") ?? get(raw, "run") ?? raw;
  if (!isRecord(raw)) return null;
  const id = readString(raw, ["id", "splitRunId", "runId"]);
  if (!id) issue(ctx, "Split Run is missing its id");
  // Run Now may return `{ splitRun, transactions, skipped }`: look on the run first, then the root.
  const list = (keys: string[]) => {
    for (const source of [raw, root]) {
      const value = pick(source, keys);
      if (Array.isArray(value)) return value;
    }
    return [];
  };
  const items = list(["transactions", "allocations", "allocated", "items", "results"]).map((item, index) => itemFrom(item, ctx, index, "unknown")).filter((item): item is SplitRunItem => item !== null);
  const skipped = list(["skipped", "skippedRules"]).map((item, index) => itemFrom(item, ctx, index, "skipped")).filter((item): item is SplitRunItem => item !== null);
  const count = (keys: string[]) => {
    const value = readNumber(raw, keys);
    return value !== null && Number.isInteger(value) && value >= 0 ? value : null;
  };
  return {
    id: id ?? "",
    status: (readString(raw, ["status", "state"]) ?? "unknown").toLowerCase(),
    trigger: triggerFrom(raw),
    createdAt: readDate(raw, ["createdAt", "startedAt", "runAt", "date"]),
    startingBalance: readMinor(raw, ["startingBalance", "balanceBefore", "openingBalance", "sourceBalance", "salaryBalance"], ctx, "splitRun.startingBalance"),
    totalAllocated: readMinor(raw, ["totalAllocated", "allocatedAmount", "amountAllocated", "totalAmount", "amount"], ctx, "splitRun.totalAllocated"),
    items,
    skipped,
    counts: {
      allocated: count(["allocatedCount", "counts.allocated", "successCount"]),
      processing: count(["processingCount", "counts.processing"]),
      skipped: count(["skippedCount", "counts.skipped"]),
    },
  };
}

export const splitRunSchema = adapter((raw, ctx): SplitRun => {
  const run = runFrom(raw, ctx);
  if (!run) issue(ctx, "Split Run must be an object");
  return run ?? { id: "", status: "unknown", trigger: "unknown", createdAt: null, startingBalance: null, totalAllocated: null, items: [], skipped: [], counts: { allocated: null, processing: null, skipped: null } };
});

export const splitRunPageSchema = adapter((raw, ctx): SplitRunPage => ({
  runs: asList(raw, ctx, "Split Runs", ["runs", "splitRuns"]).map((item) => runFrom(item, ctx)).filter((run): run is SplitRun => run !== null),
  total: readNumber(raw, ["total", "meta.total", "pagination.total", "totalItems", "count"]),
}));

export const getSplitRuleSummary = (signal?: AbortSignal) => apiRequest("/split-rules/summary", { schema: splitRuleSummarySchema, signal });
/** Priorities are 1–100, so one page of 100 holds every Split Rule. */
export const getSplitRules = (signal?: AbortSignal) => apiRequest("/split-rules?page=1&limit=100", { schema: splitRulesSchema, signal });
export const getSplitRule = (id: string, signal?: AbortSignal) => apiRequest(`/split-rules/${encodeURIComponent(id)}`, { schema: splitRuleSchema, signal });
export const createSplitRule = (dto: CreateSplitRuleDto) => apiRequest("/split-rules", { method: "POST", body: dto, schema: splitRuleSchema });
export const updateSplitRule = (id: string, dto: UpdateSplitRuleDto) =>
  apiRequest(`/split-rules/${encodeURIComponent(id)}`, { method: "PATCH", body: dto, schema: splitRuleSchema });
export const deleteSplitRule = (id: string) => apiRequest(`/split-rules/${encodeURIComponent(id)}`, { method: "DELETE", schema: ackSchema });

export const runSplitNow = () => apiRequest("/split-runs", { method: "POST", schema: splitRunSchema });
export const getSplitRuns = (page = 1, limit = 10, signal?: AbortSignal) =>
  apiRequest(`/split-runs?page=${page}&limit=${limit}`, { schema: splitRunPageSchema, signal });
export const getSplitRun = (id: string, signal?: AbortSignal) => apiRequest(`/split-runs/${encodeURIComponent(id)}`, { schema: splitRunSchema, signal });
