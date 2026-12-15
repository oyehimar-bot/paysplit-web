import { describe, expect, it } from "vitest";
import {
  cashFlowSchema,
  dashboardSummarySchema,
  incomeSchema,
  setupProgressSchema,
} from "./dashboard";
import { kycStatusSchema, salaryAccountSchema } from "./kyc";
import { notificationFeedSchema } from "./notifications";
import { transactionPageSchema } from "./transactions";

describe("dashboard summary adapter", () => {
  it("reads nested figures as separate integer Minor Unit amounts", () => {
    const summary = dashboardSummarySchema.parse({
      data: {
        salaryAccount: { balance: 23750000, currency: "NGN", maskedAccountNumber: "*****2345", accountName: "Ada Obi" },
        salaryReceived: { amount: 85000000, period: "December 2026" },
        splitAllocation: { amount: 61250000, activeRules: 6, percentOfSalary: 72 },
        wallets: { total: 161000000, count: 5, targetCount: 4 },
        nextSplitRun: { date: "2026-12-25", fundStatus: "unavailable" },
        partition: { remaining: 23750000, wallets: 47750000, beneficiaries: 13500000 },
      },
    });
    expect(summary.salaryAccount.balance).toBe(23750000);
    expect(summary.salaryReceived).toEqual({ amount: 85000000, period: "December 2026" });
    expect(summary.allocated).toEqual({ amount: 61250000, activeRules: 6, percentOfSalary: 72 });
    expect(summary.wallets.total).toBe(161000000);
    expect(summary.nextSplitRun).toEqual({ date: "2026-12-25", fundStatus: "unavailable" });
    expect(summary.currency).toBe("NGN");
  });

  it("returns null for figures the API leaves out", () => {
    const summary = dashboardSummarySchema.parse({});
    expect(summary.salaryAccount.balance).toBeNull();
    expect(summary.wallets.total).toBeNull();
    expect(summary.nextSplitRun.date).toBeNull();
  });

  it("rejects a float balance instead of rounding it", () => {
    expect(dashboardSummarySchema.safeParse({ salaryAccount: { balance: 8500.5 } }).success).toBe(false);
    expect(dashboardSummarySchema.safeParse({ salaryAccount: { balance: "8500.50" } }).success).toBe(false);
  });

  it("ignores a wallets array rather than treating it as money", () => {
    expect(dashboardSummarySchema.parse({ wallets: [{ id: "w1" }] }).wallets.total).toBeNull();
  });
});

describe("cash-flow adapter", () => {
  it("reads buckets from a wrapped list", () => {
    const flow = cashFlowSchema.parse({ buckets: [{ month: "2026-11", wallets: 100, beneficiaries: 50 }, { label: "Dec" }] });
    expect(flow.buckets).toEqual([
      { label: "Nov 2026", date: "2026-11", wallets: 100, beneficiaries: 50 },
      { label: "Dec", date: null, wallets: null, beneficiaries: null },
    ]);
  });
});

describe("setup progress adapter", () => {
  const onboarding = (setupChecklist: object) => ({ onboarding: { setupChecklist, progress: { signupCompleted: true, kycCompleted: false, setupCompleted: false, percent: 33 }, nextStep: "kyc" } });

  it("reads the four steps the API sends", () => {
    const progress = setupProgressSchema.parse(onboarding({ salaryDateSet: true, hasWallet: true, hasBeneficiary: false, hasSplitRule: false, completed: false }));
    expect(progress).toMatchObject({ percent: 50, complete: false });
    expect(progress.steps.map((s) => [s.key, s.done])).toEqual([["income", true], ["wallet", true], ["beneficiary", false], ["splitRule", false]]);
  });

  it("never counts a missing step as done", () => {
    expect(setupProgressSchema.parse(onboarding({ salaryDateSet: true })).steps.map((s) => s.done)).toEqual([true, false, false, false]);
    expect(setupProgressSchema.parse({}).steps).toEqual([]);
  });
});

describe("transactions adapter", () => {
  it("reads a paginated envelope and keeps the sign", () => {
    const page = transactionPageSchema.parse({
      data: [
        { id: "t1", reference: "PSX-1", description: "Dec Trip Fund", category: { name: "Savings" }, createdAt: "2026-11-21T09:00:00Z", status: "success", signedAmount: -85000000 },
        { id: "t2", amount: 5000, direction: "out", status: "pending" },
        { id: "t3", amount: 700, status: "success" },
      ],
      meta: { total: 7 },
    });
    expect(page.total).toBe(7);
    expect(page.items[0]).toMatchObject({ description: "Dec Trip Fund", category: "Savings", signedAmount: -85000000 });
    expect(page.items[1].signedAmount).toBe(-5000);
    // No direction means no sign, never a guessed credit.
    expect(page.items[2]).toMatchObject({ signedAmount: null, amount: 700 });
  });
});

describe("notifications adapter", () => {
  it("prefers the server unreadCount", () => {
    const feed = notificationFeedSchema.parse({ items: [{ id: "n1", title: "Hi", read: false }], unreadCount: 3 });
    expect(feed.unreadCount).toBe(3);
  });
});

describe("income adapter", () => {
  it("accepts null (not set yet) and the PUT { income } wrapper", () => {
    expect(incomeSchema.parse(null)).toBeNull();
    expect(incomeSchema.parse({ income: { employerName: "Example Employer", monthlyAmount: 85000000, paydayDay: 28 } })).toEqual({
      employerName: "Example Employer",
      monthlyAmount: 85000000,
      paydayDay: 28,
      currency: null,
    });
  });
});

describe("KYC status adapter", () => {
  it.each([
    [{ status: "in_progress", currentStep: 2 }, "identity"],
    [{ status: "in_progress", currentStep: "liveness" }, "liveness"],
    [{ status: "not_started" }, "profile"],
    [{ status: "in_progress", steps: { profile: { status: "completed" }, identity: "pending" } }, "identity"],
    [{ status: "approved", currentStep: 3 }, null],
  ])("resumes %j at %s", (body, step) => {
    expect(kycStatusSchema.parse(body).currentStep).toBe(step);
  });

  it("reads the saved country", () => {
    expect(kycStatusSchema.parse({ status: "in_progress", profile: { countryCode: "GH" } }).countryCode).toBe("GH");
  });
});

describe("Salary Account adapter", () => {
  it("reads the first funding account", () => {
    const account = salaryAccountSchema.parse({
      status: "active",
      balance: 0,
      currency: "NGN",
      accounts: [{ accountNumber: "0123456789", bankName: "Wema Bank", accountName: "PaySplit / Ada" }],
    });
    expect(account).toMatchObject({ status: "active", accountNumber: "0123456789", bankName: "Wema Bank" });
  });

  it("keeps actionRequired", () => {
    expect(salaryAccountSchema.parse({ status: "failed", actionRequired: "add_bvn_or_nin" }).actionRequired).toBe("add_bvn_or_nin");
  });
});

describe("income adapter", () => {
  it("reads an acknowledgement body with no income fields as no income, not a blank one", () => {
    expect(incomeSchema.parse({ success: true })).toBeNull();
    expect(incomeSchema.parse({ income: { employerName: "Acme", monthlyAmount: 50000000, paydayDay: 25 } })).toMatchObject({ employerName: "Acme", monthlyAmount: 50000000 });
  });
});
