import { describe, expect, it } from "vitest";
import {
  DEFAULT_CURRENCY,
  MoneyError,
  formatMinorUnits,
  labelWithCurrency,
  minorUnitsToDecimalString,
  parseToMinorUnits,
  resolveDisplayCurrency,
  safeParseToMinorUnits,
} from "./index";

describe("parseToMinorUnits", () => {
  it.each([
    ["0", 0],
    ["0.00", 0],
    [".5", 50],
    ["5.", 500],
    ["1", 100],
    ["850000.5", 85000050],
    ["850000.55", 85000055],
    ["  1250.75  ", 125075],
    ["1,250,000.10", 125000010],
  ])("parses %j to %d Minor Units", (input, expected) => {
    expect(parseToMinorUnits(input)).toBe(expected);
  });

  it.each([
    ["19.99", 1999],
    ["4.35", 435],
    ["0.29", 29],
    ["1.15", 115],
    ["8.20", 820],
    ["0.07", 7],
  ])("is exact where float math drifts: %j -> %d", (input, expected) => {
    // Sanity: the banned approach really is wrong for these inputs.
    expect(parseFloat(input) * 100).not.toBe(expected);
    expect(parseToMinorUnits(input)).toBe(expected);
  });

  it.each([
    ["", "EMPTY"],
    ["   ", "EMPTY"],
    [".", "INVALID_FORMAT"],
    ["abc", "INVALID_FORMAT"],
    ["1.2.3", "INVALID_FORMAT"],
    ["1e5", "INVALID_FORMAT"],
    ["+5", "INVALID_FORMAT"],
    ["1,00", "INVALID_FORMAT"],
    ["1 000", "INVALID_FORMAT"],
    ["10.555", "TOO_MANY_DECIMALS"],
    ["-5", "NEGATIVE"],
    ["−5", "NEGATIVE"],
    ["90071992547409.92", "OVERFLOW"],
    ["99999999999999999999", "OVERFLOW"],
  ])("rejects %j with %s", (input, reason) => {
    expect(() => parseToMinorUnits(input)).toThrow(MoneyError);
    try {
      parseToMinorUnits(input);
    } catch (error) {
      expect((error as MoneyError).reason).toBe(reason);
    }
  });

  it("accepts the largest safe amount and nothing above it", () => {
    expect(parseToMinorUnits("90071992547409.91")).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("allows negatives only when asked", () => {
    expect(parseToMinorUnits("-12.5", { allowNegative: true })).toBe(-1250);
    expect(parseToMinorUnits("−0.01", { allowNegative: true })).toBe(-1);
    expect(Object.is(parseToMinorUnits("-0", { allowNegative: true }), 0)).toBe(true);
  });

  it("respects currencies with other fraction digits", () => {
    expect(parseToMinorUnits("1500", { fractionDigits: 0 })).toBe(1500);
    expect(() => parseToMinorUnits("1500.5", { fractionDigits: 0 })).toThrow(MoneyError);
  });
});

describe("safeParseToMinorUnits", () => {
  it("returns a result object instead of throwing", () => {
    expect(safeParseToMinorUnits("12.30")).toEqual({ ok: true, value: 1230 });
    expect(safeParseToMinorUnits("12.345")).toMatchObject({ ok: false, reason: "TOO_MANY_DECIMALS" });
  });
});

describe("minorUnitsToDecimalString", () => {
  it.each([
    [0, "0.00"],
    [5, "0.05"],
    [50, "0.50"],
    [85000055, "850000.55"],
    [-1250, "-12.50"],
    [Number.MAX_SAFE_INTEGER, "90071992547409.91"],
  ])("renders %d as %j", (minor, expected) => {
    expect(minorUnitsToDecimalString(minor)).toBe(expected);
  });

  it("round-trips with the parser", () => {
    for (const minor of [0, 1, 99, 100, 101, 123456789, 85000055]) {
      expect(parseToMinorUnits(minorUnitsToDecimalString(minor))).toBe(minor);
    }
  });

  it("refuses non-integer input", () => {
    expect(() => minorUnitsToDecimalString(12.5)).toThrow(MoneyError);
    expect(() => minorUnitsToDecimalString(Number.NaN)).toThrow(MoneyError);
    expect(() => minorUnitsToDecimalString(Number.MAX_SAFE_INTEGER + 1)).toThrow(MoneyError);
  });
});

describe("formatMinorUnits", () => {
  it("formats NGN by default with Intl.NumberFormat", () => {
    const expected = new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" }).format(
      850000.55,
    );
    expect(formatMinorUnits(85000055)).toBe(expected);
    expect(formatMinorUnits(85000055)).toContain("850,000.55");
  });

  it("formats other regional currencies", () => {
    expect(formatMinorUnits(199, "USD", { locale: "en-US" })).toBe("$1.99");
    expect(formatMinorUnits(100000, "GBP", { locale: "en-GB" })).toBe("£1,000.00");
  });

  it("stays exact beyond float precision", () => {
    expect(formatMinorUnits(Number.MAX_SAFE_INTEGER, "USD", { locale: "en-US" })).toBe(
      "$90,071,992,547,409.91",
    );
  });

  it("uses a true minus sign for negatives", () => {
    expect(formatMinorUnits(-1250, "USD", { locale: "en-US" })).toBe("−$12.50");
  });

  it("prints a plain number while the currency isn't known", () => {
    expect(formatMinorUnits(100050, "")).toBe("1,000.50");
    expect(labelWithCurrency("Amount", "")).toBe("Amount");
    expect(labelWithCurrency("Amount", "GHS")).toBe("Amount (GHS)");
  });

  it("refuses fractional Minor Units", () => {
    expect(() => formatMinorUnits(10.5)).toThrow(MoneyError);
  });
});

describe("resolveDisplayCurrency", () => {
  it("prefers the Salary Account, then the KYC country, then NGN", () => {
    expect(resolveDisplayCurrency({ salaryAccountCurrency: "GBP", kycCountryCurrency: "KES" })).toBe("GBP");
    expect(resolveDisplayCurrency({ salaryAccountCurrency: null, kycCountryCurrency: "KES" })).toBe("KES");
    expect(resolveDisplayCurrency({ salaryAccountCurrency: "", kycCountryCurrency: "zar" })).toBe("ZAR");
    expect(resolveDisplayCurrency({ salaryAccountCurrency: "invalid", kycCountryCurrency: "" })).toBe(DEFAULT_CURRENCY);
    expect(resolveDisplayCurrency({})).toBe(DEFAULT_CURRENCY);
    expect(DEFAULT_CURRENCY).toBe("NGN");
  });
});

describe("formatMinorUnits with an unknown currency", () => {
  it("falls back to the plain code instead of throwing", () => {
    expect(() => formatMinorUnits(123_456, "NAIRA")).not.toThrow();
    expect(formatMinorUnits(123_456, "NAIRA")).toMatch(/^NAIRA 1,?234\.56$/);
  });
});
