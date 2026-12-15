import { z } from "zod";

/**
 * Helpers for adapters over undocumented success bodies (ADR-0002).
 *
 * /docs-json leaves every 200 body untyped, so each adapter reads a field from
 * a short list of likely keys. Rules:
 * - A missing figure becomes `null` and the UI says "Not available yet".
 * - A money figure that exists but is not an integer number of Minor Units
 *   fails the whole parse (INVALID_RESPONSE). It is never rounded.
 */

export type Ctx = z.core.$RefinementCtx;
export type Json = Record<string, unknown>;

export function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Read `a.b.0.c` from an unknown value. */
export function get(source: unknown, path: string): unknown {
  let current: unknown = source;
  for (const key of path.split(".")) {
    if (Array.isArray(current) && /^\d+$/.test(key)) current = current[Number(key)];
    else if (isRecord(current)) current = current[key];
    else return undefined;
  }
  return current;
}

/** First value found at any of the paths (null and undefined are skipped). */
export function pick(source: unknown, paths: readonly string[]): unknown {
  for (const path of paths) {
    const value = get(source, path);
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

/** Unwrap `{ data: {...} }` / `{ data: [...] }` envelopes. */
export function unwrap(value: unknown): unknown {
  if (isRecord(value) && "data" in value && (isRecord(value.data) || Array.isArray(value.data))) {
    const otherKeys = Object.keys(value).filter((key) => key !== "data");
    const looksLikeEnvelope = otherKeys.every((key) =>
      ["message", "success", "statusCode", "meta", "pagination", "total", "page", "limit"].includes(key),
    );
    if (looksLikeEnvelope && isRecord(value.data)) return value.data;
  }
  return value;
}

const LIST_KEYS = ["items", "data", "results", "rows", "records"] as const;

/** The array in a list response: the root, or `items` / `data` / … (plus extra keys). */
export function listFrom(value: unknown, extraKeys: readonly string[] = []): unknown[] {
  if (Array.isArray(value)) return value;
  for (const key of [...extraKeys, ...LIST_KEYS]) {
    const candidate = get(value, key);
    if (Array.isArray(candidate)) return candidate;
    if (isRecord(candidate)) {
      const nested = listFrom(candidate, extraKeys);
      if (nested.length > 0) return nested;
    }
  }
  return [];
}

/** Like `listFrom`, but a body with no list at all fails the parse instead of reading as "nothing here". */
export function requireList(raw: unknown, ctx: Ctx, label: string, extraKeys: readonly string[] = []): unknown[] {
  const keys = [...extraKeys, ...LIST_KEYS];
  if (Array.isArray(raw) || (isRecord(raw) && keys.some((key) => Array.isArray(get(raw, key))))) {
    return listFrom(raw, extraKeys);
  }
  ctx.addIssue({ code: "custom", message: `${label} must be a list` });
  return [];
}

/**
 * Only the last 4 digits ever leave an adapter: "0123456789" -> "•••• 6789".
 * In a number that is already masked, only the digits after the mask are the real
 * last ones: "012****789" -> "••••", never "•••• 2789".
 */
export function maskAccountNumber(raw: string | null): string {
  if (!raw) return "••••";
  const digits = raw.slice(raw.search(/[^*•●xX]*$/)).replace(/\D/g, "");
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : "••••";
}

const DAY = "(?:0?[1-9]|[12]\\d|3[01])";
const MONTH = "(?:0?[1-9]|1[0-2])";
const YEAR = "(?:19|20)\\d{2}";
/** What has to be recognised first, so a date or amount next to a number isn't read as part of it. */
const TOKENS = new RegExp(
  [
    // Kept: dates, a compact date with its time…
    `(?<keep>(?<!\\d)(?:${YEAR}([-/])${MONTH}\\2${DAY}|${DAY}([-/])${MONTH}\\3${YEAR})(?![-/]?\\d)`,
    `(?<!\\d)${YEAR}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\\d|3[01])[ T-]?(?:[01]\\d|2[0-3])[0-5]\\d(?:[0-5]\\d)?(?!\\d)`,
    // …and amounts: after a currency, with thousands commas, or with two decimals.
    "(?:[₦$£€]|(?<![A-Za-z])(?:NGN|USD|GHS|KES|ZAR|GBP|EUR)) ?(?:0(?!\\d)|[1-9]\\d*)(?:,\\d{3})*(?:\\.\\d+)?(?!\\d)",
    "(?<!\\d)[1-9]\\d{0,2}(?:,\\d{3})+(?:\\.\\d+)?(?!\\d)",
    "(?<![\\d.])[1-9]\\d*\\.\\d{2}(?![\\d.]))",
    // Already masked, in one or more blocks: "0123****89", "**** **** 6789".
    "(?<masked>\\d*(?:(?:[*•●]{2,}|(?<![A-Za-z])[xX]{3,}(?![A-Za-z]))[ -]?)+\\d*)",
    "(?<plain>\\d{10,})",
  ].join("|"),
  "g",
);
/** "0123 456 789", "0123-456-789", "0123.456.789", "(0123) 456/789"… up to three separators between groups. */
const GROUPED = /(?<!\d)\d{1,9}(?:[\s\-./_()\u2010-\u2015]{1,3}\d{1,9})+(?!\d)/g;

const maskGrouped = (text: string) =>
  text.replace(GROUPED, (match) => {
    const digits = match.replace(/\D/g, "").length;
    return digits < 10 ? match : digits === 10 ? maskAccountNumber(match) : "••••";
  });

/**
 * Masks account numbers inside free text (descriptions, narration, names): 10 or
 * more digits, also split by spaces, dashes, dots, slashes, underscores or brackets. Dates and amounts stay. When a group
 * isn't exactly 10 digits nobody can say where the account number ends, so it
 * shows no digits at all rather than wrong ones.
 */
export function maskAccountNumbersIn(text: string): string {
  let result = "";
  let end = 0;
  for (const token of text.matchAll(TOKENS)) {
    const [match] = token;
    const needsMask = token.groups!.keep === undefined && /\d/.test(match);
    result += maskGrouped(text.slice(end, token.index));
    result += needsMask ? maskAccountNumber(match) + (match.endsWith(" ") ? " " : "") : match;
    end = token.index + match.length;
  }
  return result + maskGrouped(text.slice(end));
}

const maskedText = (text: string | null) => (text === null ? null : maskAccountNumbersIn(text));

/** `readString` for text that a Customer, a bank or a Beneficiary name can put an account number in. */
export const readText = (source: unknown, paths: readonly string[]) => maskedText(readString(source, paths));

const INTEGER_STRING = /^-?\d+$/;
const DECIMAL_STRING = /^-?\d+(\.\d+)?$/;

/**
 * Integer Minor Units or null. Accepts a safe integer, an integer string, or
 * `{ amount }`. Anything else that is present raises an issue on `ctx`.
 */
export function readMinor(source: unknown, paths: readonly string[], ctx: Ctx, label: string): number | null {
  let value = pick(source, paths);
  if (isRecord(value)) value = pick(value, ["amount", "value", "minor", "total"]);
  if (typeof value === "number") {
    if (Number.isSafeInteger(value)) return value;
  } else if (typeof value === "string" && DECIMAL_STRING.test(value.trim())) {
    const asNumber = Number(value.trim());
    if (INTEGER_STRING.test(value.trim()) && Number.isSafeInteger(asNumber)) return asNumber;
  } else {
    // Missing, or a shape we don't read as money (array, object without amount, text).
    return null;
  }
  ctx.addIssue({ code: "custom", message: `${label} is not an integer Minor Unit amount` });
  return null;
}

export function readString(source: unknown, paths: readonly string[]): string | null {
  const value = pick(source, paths);
  if (typeof value === "string" && value.trim() !== "") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

export function readNumber(source: unknown, paths: readonly string[]): number | null {
  const value = pick(source, paths);
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
}

export function readBoolean(source: unknown, paths: readonly string[]): boolean | null {
  const value = pick(source, paths);
  if (typeof value === "boolean") return value;
  if (typeof value === "string") {
    const lower = value.toLowerCase();
    if (["completed", "complete", "done", "true", "approved", "success"].includes(lower)) return true;
    if (["pending", "not_started", "incomplete", "false", "todo", "in_progress"].includes(lower)) return false;
  }
  return null;
}

/** ISO date/time string that `Date` can parse, else null. */
export function readDate(source: unknown, paths: readonly string[]): string | null {
  const value = readString(source, paths);
  if (!value) return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
}

/** A Zod adapter: `unknown` in, normalized object out; issues fail the parse. */
export function adapter<T>(normalize: (raw: unknown, ctx: Ctx) => T) {
  return z.unknown().transform((raw, ctx) => normalize(unwrap(raw), ctx));
}
