import { describe, expect, it } from "vitest";
import { splitRuleSchema, splitRulesSchema, splitRuleSummarySchema, splitRunPageSchema, splitRunSchema } from "./split-rules";

describe("Split Rule adapters", () => {
  it("reads fixed Minor Units and percentage basis points, sorted by priority", () => {
    const rules = splitRulesSchema.parse({
      data: [
        { id: "b", name: "Mum", priority: 2, destinationType: "beneficiary", beneficiaryId: "ben1", method: "percentage", value: "12.5", status: "PAUSED" },
        { id: "a", name: "Rent", priority: 1, destinationType: "wallet", walletId: "w1", method: "fixed", value: 30_000_000, status: "active", wallet: { name: "Rent", accentColor: "teal" } },
      ],
    });
    expect(rules.map((rule) => rule.id)).toEqual(["a", "b"]);
    expect(rules[0]).toMatchObject({ method: "fixed", value: 30_000_000, destinationName: "Rent", accentColor: "teal", status: "active" });
    expect(rules[1]).toMatchObject({ method: "percentage", value: 1250, beneficiaryId: "ben1", status: "paused" });
  });

  it("never reads a missing or unrecognised status as active", () => {
    const base = { id: "r1", walletId: "w1", method: "fixed", value: 500 };
    expect(splitRuleSchema.parse(base).status).toBe("unknown");
    expect(splitRuleSchema.parse({ ...base, status: null }).status).toBe("unknown");
    expect(splitRuleSchema.parse({ ...base, status: "archived" }).status).toBe("unknown");
    expect(splitRuleSchema.parse({ ...base, status: "Active" }).status).toBe("active");
    expect(splitRulesSchema.parse([base, { ...base, id: "r2", status: "paused" }]).map((rule) => rule.status)).toEqual(["unknown", "paused"]);
  });

  it("unwraps the create response { rule, onboarding }", () => {
    const rule = splitRuleSchema.parse({ rule: { id: "r1", name: "Rent", priority: 3, walletId: "w1", method: "fixed", value: 500 }, onboarding: {} });
    expect(rule).toMatchObject({ id: "r1", destinationType: "wallet", walletId: "w1", value: 500 });
  });

  it("marks only the bad Split Rule invalid for non-integer Minor Units and bad percentages", () => {
    expect(splitRuleSchema.parse({ id: "r1", walletId: "w1", method: "fixed", value: 10.5 })).toMatchObject({ value: 0, valueValid: false });
    expect(splitRuleSchema.parse({ id: "r1", walletId: "w1", method: "percentage", value: 150 })).toMatchObject({ value: 0, valueValid: false });
    expect(splitRuleSchema.parse({ id: "r1", walletId: "w1", method: "percentage", value: 12.345 })).toMatchObject({ value: 0, valueValid: false });
    expect(splitRuleSchema.parse({ id: "r1", walletId: "w1", method: "percentage", value: 30.000000000000004 })).toMatchObject({ value: 3000, valueValid: true });
    const list = splitRulesSchema.parse([
      { id: "r1", walletId: "w1", method: "percentage", value: 12.345, priority: 1 },
      { id: "r2", walletId: "w2", method: "fixed", value: 500, priority: 2 },
    ]);
    expect(list).toHaveLength(2);
    expect(list[1]).toMatchObject({ value: 500, valueValid: true });
    expect(() => splitRuleSchema.parse({ id: "r1", walletId: "w1", method: "mystery", value: 1 })).toThrow();
    expect(() => splitRulesSchema.parse({ message: "ok" })).toThrow();
  });

  it("reads the summary", () => {
    expect(splitRuleSummarySchema.parse({ monthlySalaryBaseline: 85_000_000, totalAllocated: 61_250_000, remainder: 23_750_000, currency: "NGN" })).toEqual({
      monthlySalary: 85_000_000,
      totalAllocated: 61_250_000,
      remainder: 23_750_000,
      currency: "NGN",
    });
  });
});

describe("Split Run adapters", () => {
  it("reads Run now results from the run and the root", () => {
    const run = splitRunSchema.parse({
      splitRun: { id: "run1", status: "partially_completed", trigger: "manual", createdAt: "2026-12-01T09:00:00Z", totalAllocated: 3000 },
      transactions: [
        { id: "t1", ruleId: "a", destinationName: "Rent", destinationType: "wallet", amount: 2000, status: "success" },
        { id: "t2", ruleId: "b", destinationName: "Mum", destinationType: "beneficiary", amount: 1000, status: "processing" },
      ],
      skipped: [{ ruleId: "c", ruleName: "School", requiredAmount: 9000, reason: "Insufficient balance" }],
    });
    expect(run).toMatchObject({ id: "run1", status: "partially_completed", trigger: "manual", totalAllocated: 3000 });
    expect(run.items).toHaveLength(2);
    expect(run.skipped[0]).toMatchObject({ ruleId: "c", name: "School", amount: 9000, status: "skipped", reason: "Insufficient balance" });
  });

  it("reads a page of Split Runs", () => {
    const page = splitRunPageSchema.parse({ items: [{ id: "r1", status: "success", trigger: "payday" }], meta: { total: 11 } });
    expect(page.total).toBe(11);
    expect(page.runs[0].trigger).toBe("automatic");
  });
});
