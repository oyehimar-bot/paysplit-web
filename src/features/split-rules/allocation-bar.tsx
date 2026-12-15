"use client";

import { useEffect, useState } from "react";
import { TriangleAlertIcon } from "@/components/ui/icons";
import type { WalletAccentColor } from "@/lib/api";
import { formatMinorUnits, shareInBasisPoints } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { Allocation, AllocationSegment } from "./logic";

const WALLET_SOLID: Record<WalletAccentColor, string> = {
  green: "bg-(--color-wallet-green-solid)",
  orange: "bg-(--color-wallet-orange-solid)",
  purple: "bg-(--color-wallet-purple-solid)",
  blue: "bg-(--color-wallet-blue-solid)",
  red: "bg-(--color-wallet-red-solid)",
  yellow: "bg-(--color-wallet-yellow-solid)",
  teal: "bg-(--color-wallet-teal-solid)",
  pink: "bg-(--color-wallet-pink-solid)",
};

/** Wallet segments use their accent; Beneficiaries use the slate stripe (§12). */
export function segmentClass(segment: Pick<AllocationSegment, "destinationType" | "accentColor">) {
  if (segment.destinationType === "beneficiary") return "bg-(image:--alloc-beneficiary-stripe)";
  return WALLET_SOLID[(segment.accentColor ?? "") as WalletAccentColor] ?? "bg-(--color-wallet-blue-solid)";
}

/** Returns `value` once it has been stable for `delay` ms (live-region debounce). */
export function useDebouncedValue<T>(value: T, delay = 500): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

/** "Over by X", or "at least X" while part of the total is unknown. */
export const overText = (allocation: Allocation, currency: string) =>
  `Over by ${allocation.total === null ? "at least " : ""}${formatMinorUnits(allocation.overBy, currency)}`;

export function allocationLabel(allocation: Allocation, baseline: number, currency: string) {
  const count = allocation.segments.length;
  const unallocated = allocation.overBy > 0
    ? `${overText(allocation, currency)}.`
    : allocation.remainder === null ? "The full total isn't available." : `${formatMinorUnits(allocation.remainder, currency)} unallocated.`;
  return `${allocation.total === null ? "At least " : ""}${formatMinorUnits(allocation.known, currency)} of ${formatMinorUnits(baseline, currency)} allocated across ${count} ${count === 1 ? "Split Rule" : "Split Rules"}. ${unallocated}`;
}

interface AllocationBarProps {
  allocation: Allocation;
  baseline: number;
  currency: string;
  compact?: boolean;
  className?: string;
}

/**
 * Active Split Rules in priority order across the monthly
 * baseline. Paused and unknown-status Split Rules are not drawn. When the total is over the
 * baseline, segments are scaled to the total and a danger cap marks overflow.
 */
export function AllocationBar({ allocation, baseline, currency, compact = false, className }: AllocationBarProps) {
  const over = allocation.overBy > 0;
  const scale = over ? allocation.known : baseline;
  return (
    <div
      role="img"
      aria-label={allocationLabel(allocation, baseline, currency)}
      className={cn(
        "flex w-full overflow-hidden rounded-(--alloc-radius) border border-(--alloc-track-border) bg-(--alloc-track)",
        compact ? "h-(--alloc-height-compact)" : "h-(--alloc-height)",
        className,
      )}
    >
      {allocation.segments.map((segment) => {
        const width = shareInBasisPoints(segment.amount, scale) / 100;
        if (segment.amount <= 0) return null;
        return (
          <span
            key={segment.id}
            data-segment={segment.id}
            className={cn(
              // When over, segments shrink proportionally to make room for the cap.
              "h-full border-r-(length:--alloc-gap)",
              !over && "shrink-0",
              "border-(--color-bg-surface) motion-safe:transition-[width] motion-safe:duration-(--duration-slow)",
              segmentClass(segment),
            )}
            style={{ width: `${width}%`, minWidth: "var(--alloc-segment-min-width)" }}
          />
        );
      })}
      {over && (
        <span data-over="true" className="flex h-full w-6 shrink-0 items-center justify-center bg-(--alloc-over-bg) text-(--color-text-inverse)">
          {!compact && <TriangleAlertIcon width={12} height={12} />}
        </span>
      )}
    </div>
  );
}
