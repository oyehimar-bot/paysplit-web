/**
 * Minor Unit money engine (ADR-0003).
 *
 * Every amount in the app is an integer number of Minor Units (kobo, cents…).
 * User input is converted by splitting the decimal string, never with
 * `parseFloat(x) * 100`, and display goes through Intl.NumberFormat with an
 * exact decimal string so no float ever touches a balance.
 */

export const DEFAULT_CURRENCY = "NGN";
export const DEFAULT_LOCALE = "en-NG";
export const DEFAULT_FRACTION_DIGITS = 2;

export type MoneyErrorReason =
  | "EMPTY"
  | "INVALID_FORMAT"
  | "TOO_MANY_DECIMALS"
  | "NEGATIVE"
  | "OVERFLOW"
  | "NOT_INTEGER";

const MESSAGES: Record<MoneyErrorReason, string> = {
  EMPTY: "Enter an amount.",
  INVALID_FORMAT: "Enter a valid amount, like 1250.50.",
  TOO_MANY_DECIMALS: "Use at most two decimal places.",
  NEGATIVE: "Enter an amount of zero or more.",
  OVERFLOW: "That amount is too large.",
  NOT_INTEGER: "Amounts must be whole Minor Units.",
};

export class MoneyError extends Error {
  readonly reason: MoneyErrorReason;

  constructor(reason: MoneyErrorReason, message = MESSAGES[reason]) {
    super(message);
    this.name = "MoneyError";
    this.reason = reason;
  }
}

export interface ParseOptions {
  /** Digits after the decimal point for the currency (2 for NGN, USD, GBP…). */
  fractionDigits?: number;
  allowNegative?: boolean;
}

// optional sign, whole part (plain digits or correctly grouped thousands), optional fraction
const DECIMAL_PATTERN = /^(-)?(\d{1,3}(?:,\d{3})+|\d*)(?:\.(\d*))?$/;
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/** "850000.5" -> 85000050. Throws MoneyError on anything that is not an exact amount. */
export function parseToMinorUnits(input: string, options: ParseOptions = {}): number {
  const fractionDigits = options.fractionDigits ?? DEFAULT_FRACTION_DIGITS;
  const raw = input.trim().replace(/−/g, "-");
  if (raw === "") throw new MoneyError("EMPTY");

  const match = DECIMAL_PATTERN.exec(raw);
  if (!match) throw new MoneyError("INVALID_FORMAT");

  const [, sign, groupedWhole, fraction = ""] = match;
  const whole = groupedWhole.replace(/,/g, "");
  if (whole === "" && fraction === "") throw new MoneyError("INVALID_FORMAT");
  if (fraction.length > fractionDigits) throw new MoneyError("TOO_MANY_DECIMALS");
  if (sign && !options.allowNegative) throw new MoneyError("NEGATIVE");

  const magnitude = BigInt((whole || "0") + fraction.padEnd(fractionDigits, "0"));
  if (magnitude > MAX_SAFE) throw new MoneyError("OVERFLOW");

  const value = Number(magnitude);
  return sign && value !== 0 ? -value : value;
}

export type SafeParseResult =
  | { ok: true; value: number }
  | { ok: false; reason: MoneyErrorReason; message: string };

export function safeParseToMinorUnits(input: string, options?: ParseOptions): SafeParseResult {
  try {
    return { ok: true, value: parseToMinorUnits(input, options) };
  } catch (error) {
    if (error instanceof MoneyError) return { ok: false, reason: error.reason, message: error.message };
    throw error;
  }
}

function assertMinorUnits(amount: number): void {
  if (!Number.isSafeInteger(amount)) throw new MoneyError("NOT_INTEGER");
}

/** 85000055 -> "850000.55". Exact for every safe integer. */
export function minorUnitsToDecimalString(
  amount: number,
  fractionDigits = DEFAULT_FRACTION_DIGITS,
): string {
  assertMinorUnits(amount);
  const sign = amount < 0 ? "-" : "";
  const digits = String(Math.abs(amount)).padStart(fractionDigits + 1, "0");
  if (fractionDigits === 0) return sign + digits;
  return `${sign}${digits.slice(0, -fractionDigits)}.${digits.slice(-fractionDigits)}`;
}

export interface FormatOptions {
  locale?: string;
  fractionDigits?: number;
}

/** Formats integer Minor Units as currency, e.g. 85000055 -> "₦850,000.55". */
/** The Customer's currency isn't known yet: amounts show as plain numbers, never with a guessed symbol. */
export const CURRENCY_PENDING = "";

/** "Amount (NGN)", or just "Amount" while the currency isn't known. */
export const labelWithCurrency = (label: string, currency: string) => (currency === CURRENCY_PENDING ? label : `${label} (${currency})`);

export function formatMinorUnits(
  amount: number,
  currency: string = DEFAULT_CURRENCY,
  options: FormatOptions = {},
): string {
  const fractionDigits = options.fractionDigits ?? DEFAULT_FRACTION_DIGITS;
  const decimal = minorUnitsToDecimalString(amount, fractionDigits);
  const locale = options.locale ?? DEFAULT_LOCALE;
  const digits = { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits };
  let formatter: Intl.NumberFormat;
  try {
    formatter = new Intl.NumberFormat(locale, { style: "currency", currency, ...digits });
  } catch {
    // An unrecognised code (e.g. "naira") must never crash a page: show the plain code instead.
    const plain = new Intl.NumberFormat(locale, digits).format(decimal as Intl.StringNumericLiteral).replace("-", "−");
    return `${currency.trim()} ${plain}`.trim();
  }
  // Intl formats decimal strings exactly (no float round-trip).
  return formatter.format(decimal as Intl.StringNumericLiteral).replace("-", "−");
}

/** Short axis label such as "₦300K". Rounded, so only for a scale, never for an amount someone relies on. */
export function formatCompactMinorUnits(amount: number, currency: string = DEFAULT_CURRENCY): string {
  const major = amount / 10 ** DEFAULT_FRACTION_DIGITS;
  const digits = { notation: "compact", maximumFractionDigits: 1 } as const;
  try {
    return new Intl.NumberFormat(DEFAULT_LOCALE, { style: "currency", currency, ...digits }).format(major);
  } catch {
    return new Intl.NumberFormat(DEFAULT_LOCALE, digits).format(major);
  }
}

export interface CurrencySources {
  salaryAccountCurrency?: string | null;
  kycCountryCurrency?: string | null;
}

/** `salaryAccount.currency ?? kycCountry.currency ?? "NGN"` . */
export function resolveDisplayCurrency(sources: CurrencySources): string {
  const candidate = sources.salaryAccountCurrency?.trim() || sources.kycCountryCurrency?.trim();
  return candidate && /^[a-z]{3}$/i.test(candidate) ? candidate.toUpperCase() : DEFAULT_CURRENCY;
}
export * from "./percent";
