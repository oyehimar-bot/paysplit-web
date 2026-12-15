"use client";

import Link from "next/link";
import { ChevronRightIcon, PieChartIcon } from "@/components/ui/icons";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { Money } from "@/lib/hide-amounts";
import { formatMinorUnits } from "@/lib/money";
import { useDashboardSummary } from "./queries";
import { NOT_AVAILABLE, Widget } from "./widget";

const SLICES = [
  { key: "wallets", label: "To Wallets", color: "var(--chart-wallets)" },
  { key: "beneficiaries", label: "To Beneficiaries", color: "var(--chart-beneficiaries)" },
  { key: "remaining", label: "Unallocated", color: "var(--chart-track)" },
] as const;

/** Figma "Salary Partition" donut: how this month's salary plan splits. Shares come straight from the API partition. */
export function SalaryPartition({ currency }: { currency: string }) {
  const summary = useDashboardSummary();

  return (
    <Widget
      title="Salary partition"
      action={
        <Link href="/split-rules" className="inline-flex min-h-(--target-touch) items-center gap-1 text-sm font-medium">
          See Split Rules
          <ChevronRightIcon width={14} height={14} />
        </Link>
      }
    >
      {summary.isPending && (
        <div aria-busy="true" className="flex flex-col items-center gap-4">
          <LoadingLabel>Loading salary partition…</LoadingLabel>
          <Skeleton className="size-40 rounded-(--radius-full)" />
          <Skeleton className="h-4 w-40" />
        </div>
      )}
      {summary.isError && (
        <ErrorState
          title="We couldn't load your salary partition"
          error={summary.error}
          onRetry={() => summary.refetch()}
          retrying={summary.isRefetching}
        />
      )}
      {summary.isSuccess && <PartitionBody partition={summary.data.partition} currency={summary.data.currency ?? currency} />}
    </Widget>
  );
}

function PartitionBody({
  partition,
  currency,
}: {
  partition: { remaining: number | null; wallets: number | null; beneficiaries: number | null };
  currency: string;
}) {
  // A missing part is not ₦0: without all three there are no shares to draw.
  if (SLICES.some((s) => partition[s.key] === null)) {
    return (
      <div className="flex flex-col gap-3 text-sm">
        <p className="text-fg-secondary">Your full salary partition isn&apos;t available yet.</p>
        <ul className="flex flex-col gap-2">
          {SLICES.map((s) => {
            const value = partition[s.key];
            return (
              <li key={s.key} className="flex flex-wrap justify-between gap-2">
                <span className="text-fg-secondary">{s.label}</span>
                <span className="font-medium text-fg tabular-nums"><Money>{value === null ? NOT_AVAILABLE : formatMinorUnits(value, currency)}</Money></span>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }
  const values = SLICES.map((s) => ({ ...s, value: Math.max(0, partition[s.key] ?? 0) }));
  const total = values.reduce((sum, s) => sum + s.value, 0);
  if (total === 0) {
    return (
      <EmptyState icon={PieChartIcon} title="Nothing to split yet">
        Add your salary and a Split Rule to see how each Payday is shared out.
      </EmptyState>
    );
  }

  const remaining = Math.max(0, partition.remaining ?? 0);
  const stops = values.map((s, i) => {
    const before = values.slice(0, i).reduce((sum, v) => sum + v.value, 0);
    return `${s.color} ${(before / total) * 100}% ${((before + s.value) / total) * 100}%`;
  });

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row lg:flex-col">
      <div
        aria-hidden="true"
        className="relative size-52 shrink-0 rounded-(--radius-full)"
        style={{ background: `conic-gradient(${stops.join(", ")})` }}
      >
        {/* The list says the same in words, so this stays a picture. */}
        <div className="absolute inset-4 flex flex-col items-center justify-center gap-1 rounded-(--radius-full) bg-(--card-bg) p-3 text-center">
          <span className="text-xs text-fg-secondary">Salary remaining</span>
          <span className="max-w-full text-base font-semibold break-words text-fg tabular-nums"><Money>{formatMinorUnits(remaining, currency)}</Money></span>
          <span className="text-xs text-success">{Math.round((remaining / total) * 100)}% left</span>
        </div>
      </div>
      <ul className="flex w-full flex-col gap-2 text-sm">
        {values.map((s) => (
          <li key={s.key} className="flex items-center gap-2">
            <span aria-hidden="true" className="size-3 shrink-0 rounded-(--radius-sm) border border-line" style={{ background: s.color }} />
            <span className="flex-1 text-fg-secondary">{s.label}</span>
            <span className="font-medium text-fg tabular-nums"><Money>{formatMinorUnits(s.value, currency)}</Money></span>
            <span className="w-10 text-right text-fg-secondary tabular-nums">{Math.round((s.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
