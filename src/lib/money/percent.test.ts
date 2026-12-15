import { describe, expect, it } from "vitest";
import {
  basisPointsFromApiValue,
  basisPointsToApiPercent,
  basisPointsToPercentString,
  formatBasisPoints,
  percentOfMinorUnits,
  safeParsePercentToBasisPoints,
  shareInBasisPoints,
} from "./percent";

describe("percent as integer basis points", () => {
  it.each([
    ["10", 1000],
    ["12.5", 1250],
    ["12.50%", 1250],
    [" 0.01 ", 1],
    [".5", 50],
    ["100", 10000],
    ["007", 700],
  ])("parses %j to %i bp", (input, expected) => {
    expect(safeParsePercentToBasisPoints(input)).toEqual({ ok: true, value: expected });
  });

  it.each([
    ["", "EMPTY"],
    ["abc", "INVALID_FORMAT"],
    ["1e2", "INVALID_FORMAT"],
    ["-5", "INVALID_FORMAT"],
    [".", "INVALID_FORMAT"],
    ["12.345", "TOO_MANY_DECIMALS"],
    ["0", "OUT_OF_RANGE"],
    ["0.00", "OUT_OF_RANGE"],
    ["100.01", "OUT_OF_RANGE"],
    ["5000", "OUT_OF_RANGE"],
  ])("rejects %j as %s", (input, reason) => {
    const result = safeParsePercentToBasisPoints(input);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe(reason);
  });

  it("formats basis points without float drift", () => {
    expect(basisPointsToPercentString(1250)).toBe("12.5");
    expect(basisPointsToPercentString(1000)).toBe("10");
    expect(basisPointsToPercentString(5)).toBe("0.05");
    expect(formatBasisPoints(3333)).toBe("33.33%");
    expect(basisPointsToApiPercent(1250)).toBe(12.5);
    expect(basisPointsToApiPercent(29)).toBe(0.29);
  });

  it("reads API percentages strictly", () => {
    expect(basisPointsFromApiValue(12.5)).toBe(1250);
    expect(basisPointsFromApiValue("12.50")).toBe(1250);
    expect(basisPointsFromApiValue(0.29)).toBe(29);
    expect(basisPointsFromApiValue(100)).toBe(10000);
    expect(basisPointsFromApiValue(100.5)).toBeNull();
    expect(basisPointsFromApiValue(12.345)).toBeNull();
    expect(basisPointsFromApiValue("abc")).toBeNull();
    expect(basisPointsFromApiValue(-1)).toBeNull();
    expect(basisPointsFromApiValue(null)).toBeNull();
  });

  it("floors percentage amounts in integer Minor Units", () => {
    expect(percentOfMinorUnits(85_000_000, 1000)).toBe(8_500_000);
    expect(percentOfMinorUnits(99_999, 3333)).toBe(33_329); // 33329.6667 floored
    expect(percentOfMinorUnits(Number.MAX_SAFE_INTEGER, 10000)).toBe(Number.MAX_SAFE_INTEGER);
    expect(() => percentOfMinorUnits(1.5, 100)).toThrow(RangeError);
  });

  it("computes shares clamped to 0–10000", () => {
    expect(shareInBasisPoints(25, 100)).toBe(2500);
    expect(shareInBasisPoints(200, 100)).toBe(10000);
    expect(shareInBasisPoints(5, 0)).toBe(0);
  });
});
