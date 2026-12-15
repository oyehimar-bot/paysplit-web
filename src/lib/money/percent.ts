/**
 * Percentages as integer basis points (1% = 100 bp), ADR-0003.
 *
 * Split Rule percentages allow up to 2 decimals ("12.5" -> 1250 bp). Input is
 * parsed by splitting the decimal string, never with parseFloat, and amounts
 * derived from a percentage are floored in integer Minor Units with BigInt.
 */

export const MAX_BASIS_POINTS = 10_000;

export type PercentErrorReason = "EMPTY" | "INVALID_FORMAT" | "TOO_MANY_DECIMALS" | "OUT_OF_RANGE";

const PERCENT_MESSAGES: Record<PercentErrorReason, string> = {
  EMPTY: "Enter a percentage.",
  INVALID_FORMAT: "Enter a percentage, like 10 or 12.5.",
  TOO_MANY_DECIMALS: "Use at most two decimal places.",
  OUT_OF_RANGE: "Enter a percentage above 0 and up to 100.",
};

const PERCENT_PATTERN = /^(\d*)(?:\.(\d*))?$/;

export type PercentParseResult =
  | { ok: true; value: number }
  | { ok: false; reason: PercentErrorReason; message: string };

function fail(reason: PercentErrorReason): PercentParseResult {
  return { ok: false, reason, message: PERCENT_MESSAGES[reason] };
}

/** "12.5" -> 1250, "12.5%" -> 1250. Must be > 0 and <= 100%. */
export function safeParsePercentToBasisPoints(input: string): PercentParseResult {
  const raw = input.trim().replace(/\s*%$/, "");
  if (raw === "") return fail("EMPTY");
  const match = PERCENT_PATTERN.exec(raw);
  if (!match) return fail("INVALID_FORMAT");
  const [, whole = "", fraction = ""] = match;
  if (whole === "" && fraction === "") return fail("INVALID_FORMAT");
  if (fraction.length > 2) return fail("TOO_MANY_DECIMALS");
  if (whole.replace(/^0+/, "").length > 3) return fail("OUT_OF_RANGE");
  const value = Number((whole || "0") + fraction.padEnd(2, "0"));
  if (value <= 0 || value > MAX_BASIS_POINTS) return fail("OUT_OF_RANGE");
  return { ok: true, value };
}

/** 1250 -> "12.5", 1000 -> "10", 5 -> "0.05". */
export function basisPointsToPercentString(basisPoints: number): string {
  if (!Number.isSafeInteger(basisPoints)) throw new RangeError("Basis points must be an integer");
  const sign = basisPoints < 0 ? "-" : "";
  const digits = String(Math.abs(basisPoints)).padStart(3, "0");
  const whole = digits.slice(0, -2);
  const fraction = digits.slice(-2).replace(/0+$/, "");
  return `${sign}${whole}${fraction ? `.${fraction}` : ""}`;
}

/** 1250 -> "12.5%". */
export function formatBasisPoints(basisPoints: number): string {
  return `${basisPointsToPercentString(basisPoints)}%`;
}

/**
 * Reads an API percentage (`20`, `12.5`, `"12.50"`, or float noise such as
 * `30.000000000000004`) as basis points. Returns null for anything that is not
 * a 0–100 value within 1e-6 of a 2-decimal percent (`12.345`, `0.125`).
 */
export function basisPointsFromApiValue(value: unknown): number | null {
  const text = typeof value === "number" && Number.isFinite(value) ? String(value) : typeof value === "string" ? value.trim() : null;
  if (text === null || !/^\d+(\.\d+)?$/.test(text)) return null;
  const scaled = Number(text) * 100;
  const basisPoints = Math.round(scaled);
  if (Math.abs(scaled - basisPoints) > 1e-6) return null;
  return basisPoints >= 0 && basisPoints <= MAX_BASIS_POINTS ? basisPoints : null;
}

/** The API's percentage number for a basis-point value: 1250 -> 12.5. */
export function basisPointsToApiPercent(basisPoints: number): number {
  return Number(basisPointsToPercentString(basisPoints));
}

/** floor(amount × bp / 10000) in integer Minor Units, exact for every safe integer. */
export function percentOfMinorUnits(amount: number, basisPoints: number): number {
  if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(basisPoints)) throw new RangeError("Expected integers");
  return Number((BigInt(amount) * BigInt(basisPoints)) / BigInt(MAX_BASIS_POINTS));
}

/** Share of `whole` that `part` takes, in basis points (floored, clamped 0–10000). */
export function shareInBasisPoints(part: number, whole: number): number {
  if (whole <= 0 || part <= 0) return 0;
  const share = Number((BigInt(part) * BigInt(MAX_BASIS_POINTS)) / BigInt(whole));
  return Math.min(MAX_BASIS_POINTS, share);
}
