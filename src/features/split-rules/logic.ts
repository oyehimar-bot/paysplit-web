import type { SplitDestinationType, SplitMethod, SplitRule, SplitRuleStatus, UpdateSplitRuleDto } from "@/lib/api";
import { basisPointsToApiPercent, percentOfMinorUnits, shareInBasisPoints } from "@/lib/money";

/** Integer-only allocation math for the Split Rule bar. */

export interface AllocationRule {
  id: string;
  name: string;
  priority: number;
  destinationType: SplitDestinationType;
  accentColor: string | null;
  method: SplitMethod;
  value: number;
  status: SplitRuleStatus;
  /** False when the API value couldn't be read; the total is then unknown. */
  valueValid?: boolean;
}

export interface AllocationSegment {
  id: string;
  name: string;
  destinationType: SplitDestinationType;
  accentColor: string | null;
  amount: number;
  /** Width in basis points of the baseline (0–10000). */
  widthBasisPoints: number;
}

export interface Allocation {
  segments: AllocationSegment[];
  /** Σ allocations that are certainly active and priced: the least that is allocated. */
  known: number;
  /** Same as `known`, or null when an unknown status, an unreadable value or an unpriced percentage could add to it. */
  total: number | null;
  remainder: number | null;
  /** From `known`, so it is a minimum when `total` is null. */
  overBy: number;
  /** Share of the baseline that is allocated, in basis points (capped at 10000). */
  allocatedBasisPoints: number;
}

/** Monthly amount one Split Rule takes from the baseline, or null if it can't be priced. */
export function ruleAllocation(rule: Pick<AllocationRule, "method" | "value">, baseline: number | null): number | null {
  if (rule.method === "fixed") return rule.value;
  return baseline === null ? null : percentOfMinorUnits(baseline, rule.value);
}

export function computeAllocation(rules: readonly AllocationRule[], baseline: number | null): Allocation {
  const active = rules.filter((rule) => rule.status === "active").sort((a, b) => a.priority - b.priority);
  let known = 0;
  let complete = rules.every((rule) => rule.status !== "unknown");
  const segments: AllocationSegment[] = [];
  for (const rule of active) {
    const amount = rule.valueValid === false ? null : ruleAllocation(rule, baseline);
    if (amount === null) {
      complete = false;
      continue;
    }
    known += amount;
    segments.push({
      id: rule.id,
      name: rule.name,
      destinationType: rule.destinationType,
      accentColor: rule.accentColor,
      amount,
      widthBasisPoints: baseline ? shareInBasisPoints(amount, baseline) : 0,
    });
  }
  const total = complete ? known : null;
  const hasBaseline = baseline !== null && baseline > 0;
  return {
    segments,
    known,
    total,
    remainder: hasBaseline && total !== null ? Math.max(0, baseline - total) : null,
    overBy: hasBaseline ? Math.max(0, known - baseline) : 0,
    allocatedBasisPoints: hasBaseline && total !== null ? shareInBasisPoints(total, baseline) : 0,
  };
}

export interface PriorityChange {
  id: string;
  priority: number;
  previous: number;
}

/**
 * Moves the rule at `from` to `to` in a priority-sorted list and returns the
 * new order plus the minimal set of PATCHes. Existing priority values are
 * reused in the new order when they are distinct integers within 1–100 (a swap
 * = 2 PATCHes); otherwise everything is renumbered 1..n so the order is
 * unambiguous and every PATCH stays in the documented range.
 */
export function reorderPriorities<T extends Pick<SplitRule, "id" | "priority">>(rules: readonly T[], from: number, to: number) {
  const order = [...rules];
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved);
  const values = rules.map((rule) => rule.priority).sort((a, b) => a - b);
  const reusable = values.every((value, index) => Number.isInteger(value) && value >= 1 && value <= 100 && (index === 0 || value > values[index - 1]));
  const next = reusable ? values : rules.map((_, index) => index + 1);
  const changes: PriorityChange[] = [];
  order.forEach((rule, index) => {
    if (rule.priority !== next[index]) changes.push({ id: rule.id, priority: next[index], previous: rule.priority });
  });
  return { order: order.map((rule, index) => ({ ...rule, priority: next[index] })), changes };
}

export interface RuleFormPayload {
  name: string;
  priority: number;
  destinationType: SplitDestinationType;
  destinationId: string;
  method: SplitMethod;
  /** fixed: Minor Units. percentage: basis points. */
  value: number;
}

/** The API value for a rule: Minor Units for fixed, a percent number for percentage. */
export function apiValue(method: SplitMethod, value: number): number {
  return method === "percentage" ? basisPointsToApiPercent(value) : value;
}

/**
 * PATCH body for an edit: only changed fields, and `method` + `value` always
 * travel together when the allocation changes (OpenAPI UpdateSplitRuleDto).
 */
export function buildRuleUpdate(original: SplitRule, next: RuleFormPayload): UpdateSplitRuleDto {
  const dto: UpdateSplitRuleDto = {};
  if (next.name !== original.name) dto.name = next.name;
  if (next.priority !== original.priority) dto.priority = next.priority;
  const originalDestination = original.destinationType === "wallet" ? original.walletId : original.beneficiaryId;
  if (next.destinationType !== original.destinationType || next.destinationId !== originalDestination) {
    dto.destinationType = next.destinationType;
    if (next.destinationType === "wallet") dto.walletId = next.destinationId;
    else dto.beneficiaryId = next.destinationId;
  }
  if (next.method !== original.method || next.value !== original.value || original.valueValid === false) {
    dto.method = next.method;
    dto.value = apiValue(next.method, next.value);
  }
  return dto;
}

/** The first free priority after the current last one (1–100). */
export function nextPriority(rules: readonly Pick<SplitRule, "priority">[]): number {
  const inRange = rules.map((rule) => rule.priority).filter((value) => Number.isInteger(value) && value >= 1 && value <= 100);
  if (inRange.length === 0) return 1;
  const used = new Set(inRange);
  const max = Math.max(...inRange);
  if (max < 100) return max + 1;
  for (let value = 1; value <= 100; value += 1) if (!used.has(value)) return value;
  return 100;
}
