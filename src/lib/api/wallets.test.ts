import { describe, expect, it } from "vitest";
import { mockApi } from "@/test/utils";
import { createBeneficiary, getAllBeneficiaries, getBeneficiaries, getWallets, resolveBeneficiaryAccount } from "./wallets";

describe("wallet and beneficiary API adapters", () => {
  it("normalizes wallet balances and derives goal progress without floating money math", async () => {
    mockApi({
      "GET /wallets": {
        status: 200,
        body: { data: [{ id: "w1", name: "Holiday", balance: 32500, targetAmount: 100000, accentColor: "teal", category: { id: "c1", name: "Travel" } }] },
      },
    });
    await expect(getWallets()).resolves.toEqual([
      { id: "w1", name: "Holiday", balance: 32500, targetAmount: 100000, progressPercent: 33, accentColor: "teal", categoryId: "c1", categoryName: "Travel", createdAt: null },
    ]);
  });

  it("rejects decimal money instead of rounding it into Minor Units", async () => {
    mockApi({ "GET /wallets": { status: 200, body: [{ id: "w1", name: "Holiday", balance: "3.25" }] } });
    await expect(getWallets()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });

  it("masks account numbers before returning beneficiary data", async () => {
    mockApi({
      "GET /beneficiaries": {
        status: 200,
        body: [{ id: "b1", accountName: "Ada Dabbs", accountNumber: "0123456789", bankName: "Example Bank", status: "active" }],
      },
    });
    const result = await getBeneficiaries();
    expect(result[0]).toMatchObject({ id: "b1", accountName: "Ada Dabbs", maskedAccountNumber: "•••• 6789", status: "active" });
    expect(JSON.stringify(result)).not.toContain("0123456789");
  });

  it("loads every page of Beneficiaries, and stops if the API ignores the page number", async () => {
    const page = (from: number, count: number) => ({ status: 200, body: Array.from({ length: count }, (_, i) => ({ id: `b${from + i}`, accountName: "Ada Dabbs", accountNumber: "0123456789", status: "active" })) });
    mockApi({
      "GET /beneficiaries?status=all&page=1&limit=100": page(1, 100),
      "GET /beneficiaries?status=all&page=2&limit=100": page(101, 100),
      "GET /beneficiaries?status=all&page=3&limit=100": page(201, 1),
    });
    await expect(getAllBeneficiaries()).resolves.toHaveLength(201);

    const { calls } = mockApi({
      "GET /beneficiaries?status=all&page=1&limit=100": page(1, 100),
      "GET /beneficiaries?status=all&page=2&limit=100": page(1, 100),
    });
    await expect(getAllBeneficiaries()).resolves.toHaveLength(100);
    expect(calls).toHaveLength(2);
  });

  it("keeps the resolved name and masks the resolved account number", async () => {
    mockApi({
      "POST /beneficiaries/resolve": {
        status: 200,
        body: { bankCode: "058", bankName: "Example Bank", accountNumber: "0123456789", accountName: "Ada Dabbs" },
      },
    });
    const result = await resolveBeneficiaryAccount({ bankCode: "058", accountNumber: "0123456789" });
    expect(result).toEqual({ bankCode: "058", bankName: "Example Bank", maskedAccountNumber: "•••• 6789", accountName: "Ada Dabbs" });
    expect(JSON.stringify(result)).not.toContain("0123456789");
  });

  it("never sends a resolved account name when creating a beneficiary", async () => {
    const { calls } = mockApi({
      "POST /beneficiaries": { status: 201, body: { id: "b1", accountName: "Ada Dabbs", accountNumber: "0123456789", status: "active" } },
    });
    await createBeneficiary({ bankCode: "058", accountNumber: "0123456789", categoryId: "c1", narration: "Monthly savings" });
    expect(calls[0].body).toEqual({ bankCode: "058", accountNumber: "0123456789", categoryId: "c1", narration: "Monthly savings" });
    expect(calls[0].body).not.toHaveProperty("accountName");
  });
});
