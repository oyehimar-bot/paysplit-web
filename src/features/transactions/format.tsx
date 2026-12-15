import { formatDate, formatSigned, NOT_AVAILABLE } from "@/features/dashboard/widget";
import type { TransactionItem } from "@/lib/api";
import { formatMinorUnits } from "@/lib/money";
import { Money } from "@/lib/hide-amounts";
import { cn } from "@/lib/utils";

/** Signed and green for money in, signed for money out, unsigned when the direction is unknown. */
export function TransactionAmount({ item, currency }: { item: TransactionItem; currency: string }) {
  if (item.signedAmount === null) {
    // Direction unknown: show the amount with no sign rather than guessing a credit.
    return item.amount === null
      ? <span className="text-fg-muted">{NOT_AVAILABLE}</span>
      : <span className="font-semibold tabular-nums text-fg"><Money>{formatMinorUnits(item.amount, item.currency ?? currency)}</Money></span>;
  }
  return (
    <span className={cn("font-semibold whitespace-nowrap tabular-nums", item.signedAmount > 0 ? "text-success" : "text-fg")}>
      <Money>{formatSigned(item.signedAmount, item.currency ?? currency)}</Money>
    </span>
  );
}

const TYPE_LABELS: Record<string, string> = {
  salary: "Salary credit",
  salary_credit: "Salary credit",
  wallet: "Wallet allocation",
  wallet_allocation: "Wallet allocation",
  wallet_withdrawal: "Move to Salary Account",
  beneficiary: "Beneficiary transfer",
  beneficiary_transfer: "Beneficiary transfer",
};

export function typeLabel(type: string | null): string | null {
  if (!type) return null;
  const known = TYPE_LABELS[type.toLowerCase().replace(/[\s-]+/g, "_")];
  if (known) return known;
  const text = type.replace(/[_-]+/g, " ").trim().toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Filters and the ledger use Lagos days, so rows do too, wherever the Customer is. */
export function formatLagos(value: string | null): string | null {
  const dateOnly = value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value);
  return formatDate(value, {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(dateOnly ? {} : { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }),
  });
}

export type Outcome = "success" | "in-progress" | "failed" | "reversed" | "unknown";

/** Allow-list: only a status we know as final counts as one. Everything else is "unknown", never "failed". */
export function outcomeOf(status: string): Outcome {
  if (["success", "successful", "succeeded", "completed"].includes(status)) return "success";
  if (["pending", "processing", "retrying"].includes(status)) return "in-progress";
  if (["failed", "declined"].includes(status)) return "failed";
  if (status === "reversed") return "reversed";
  return "unknown";
}
