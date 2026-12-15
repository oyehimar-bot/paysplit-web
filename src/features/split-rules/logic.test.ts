import { describe, expect, it } from "vitest";
import type { SplitRule } from "@/lib/api";
import { buildRuleUpdate, computeAllocation, nextPriority, reorderPriorities, ruleAllocation } from "./logic";

function rule(overrides: Partial<SplitRule> = {}): SplitRule {
  return {
    id: "r1",
    name: "Rent",
    priority: 1,
    destinationType: "wallet",
    walletId: "w1",
    beneficiaryId: null,
    destinationName: "Rent",
    accentColor: "teal",
    method: "fixed",
    value: 30_000_000,
    valueValid: true,
    priorityKnown: true,
    status: "active",
    allocatedThisMonth: null,
    createdAt: null,
    ...overrides,
  };
}

describe("allocation math", () => {
  it("prices fixed and percentage Split Rules in integer Minor Units", () => {
    expect(ruleAllocation({ method: "fixed", value: 1234 }, null)).toBe(1234);
    expect(ruleAllocation({ method: "percentage", value: 1250 }, 85_000_000)).toBe(10_625_000);
    expect(ruleAllocation({ method: "percentage", value: 1250 }, null)).toBeNull();
  });

  it("sums active Split Rules only, in priority order, with remainder", () => {
    const result = computeAllocation(
      [
        rule({ id: "b", priority: 2, method: "percentage", value: 1000 }),
        rule({ id: "a", priority: 1, value: 30_000_000 }),
        rule({ id: "p", priority: 3, value: 99_000_000, status: "paused" }),
      ],
      85_000_000,
    );
    expect(result.segments.map((segment) => segment.id)).toEqual(["a", "b"]);
    expect(result.total).toBe(38_500_000);
    expect(result.remainder).toBe(46_500_000);
    expect(result.overBy).toBe(0);
    expect(result.segments[0].widthBasisPoints).toBe(3529);
    expect(result.allocatedBasisPoints).toBe(4529);
  });

  it("reports how far over the baseline the Split Rules go", () => {
    const result = computeAllocation([rule({ value: 90_000_000 })], 85_000_000);
    expect(result.overBy).toBe(5_000_000);
    expect(result.remainder).toBe(0);
    expect(result.allocatedBasisPoints).toBe(10000);
  });

  it("leaves totals unknown when a percentage can't be priced", () => {
    const result = computeAllocation([rule({ method: "percentage", value: 1000 })], null);
    expect(result.total).toBeNull();
    expect(result.remainder).toBeNull();
    expect(result.overBy).toBe(0);
  });

  it("never counts an unknown status, and calls the total unknown instead of complete", () => {
    const result = computeAllocation([rule({ value: 30_000_000 }), rule({ id: "u", priority: 2, value: 20_000_000, status: "unknown" })], 85_000_000);
    expect(result.segments.map((segment) => segment.id)).toEqual(["r1"]);
    expect(result).toMatchObject({ known: 30_000_000, total: null, remainder: null, overBy: 0 });
  });

  it("still reports an overrun that the known active Split Rules already prove", () => {
    const result = computeAllocation([rule({ value: 90_000_000 }), rule({ id: "u", priority: 2, status: "unknown" })], 85_000_000);
    expect(result).toMatchObject({ known: 90_000_000, total: null, overBy: 5_000_000 });
  });
});

describe("reorderPriorities", () => {
  it("swaps two distinct priorities with two changes", () => {
    const rules = [rule({ id: "a", priority: 1 }), rule({ id: "b", priority: 5 }), rule({ id: "c", priority: 9 })];
    const { order, changes } = reorderPriorities(rules, 2, 1);
    expect(order.map((item) => [item.id, item.priority])).toEqual([["a", 1], ["c", 5], ["b", 9]]);
    expect(changes).toEqual([
      { id: "c", priority: 5, previous: 9 },
      { id: "b", priority: 9, previous: 5 },
    ]);
  });

  it("renumbers 1..n when priorities collide", () => {
    const rules = [rule({ id: "a", priority: 3 }), rule({ id: "b", priority: 3 }), rule({ id: "c", priority: 4 })];
    const { order, changes } = reorderPriorities(rules, 0, 1);
    expect(order.map((item) => [item.id, item.priority])).toEqual([["b", 1], ["a", 2], ["c", 3]]);
    expect(changes).toHaveLength(3);
  });
});

describe("buildRuleUpdate", () => {
  const original = rule({ method: "percentage", value: 1000 });
  const base = { name: "Rent", priority: 1, destinationType: "wallet" as const, destinationId: "w1", method: "percentage" as const, value: 1000 };

  it("sends nothing when nothing changed", () => {
    expect(buildRuleUpdate(original, base)).toEqual({});
  });

  it("always sends method and value together", () => {
    expect(buildRuleUpdate(original, { ...base, value: 1250 })).toEqual({ method: "percentage", value: 12.5 });
    expect(buildRuleUpdate(original, { ...base, method: "fixed", value: 1000 })).toEqual({ method: "fixed", value: 1000 });
  });

  it("sends a new Destination with its type", () => {
    expect(buildRuleUpdate(original, { ...base, destinationType: "beneficiary", destinationId: "b9", name: "Mum" })).toEqual({
      name: "Mum",
      destinationType: "beneficiary",
      beneficiaryId: "b9",
    });
  });
});

describe("nextPriority", () => {
  it("picks one after the last, or the first free slot at the cap", () => {
    expect(nextPriority([])).toBe(1);
    expect(nextPriority([{ priority: 4 }, { priority: 2 }])).toBe(5);
    expect(nextPriority([{ priority: 1 }, { priority: 100 }])).toBe(2);
  });
});

describe("priorities outside 1..100", () => {
  it("renumbers 1..n instead of reusing out-of-range priorities", () => {
    const high = reorderPriorities([rule({ id: "a", priority: 1 }), rule({ id: "b", priority: 150 })], 1, 0);
    expect(high.order.map((item) => [item.id, item.priority])).toEqual([["b", 1], ["a", 2]]);
    const low = reorderPriorities([rule({ id: "a", priority: 0 }), rule({ id: "b", priority: 5 })], 1, 0);
    expect(low.order.map((item) => [item.id, item.priority])).toEqual([["b", 1], ["a", 2]]);
  });

  it("ignores out-of-range priorities when suggesting the next one", () => {
    expect(nextPriority([{ priority: 2 }, { priority: 1000 }])).toBe(3);
  });
});
