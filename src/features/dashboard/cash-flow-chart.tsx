"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { CalendarIcon, ChartIcon, ChevronDownIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { dateRangeError } from "@/features/transactions/filters";
import type { CashFlow, CashFlowBucket, CashFlowRange } from "@/lib/api";
import { Money, useHideAmounts } from "@/lib/hide-amounts";
import { formatCompactMinorUnits, formatMinorUnits } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useCashFlow } from "./queries";
import { formatDate, NOT_AVAILABLE, Widget } from "./widget";

const HALF = 120; // px for each half (up = Wallets, down = Beneficiaries)
const DEFAULT_RANGE: CashFlowRange = { from: "", to: "" };

function rangeLabel({ from, to }: CashFlowRange) {
  if (from && to) return `${formatDate(from)} to ${formatDate(to)}`;
  if (from) return `From ${formatDate(from)}`;
  if (to) return `Up to ${formatDate(to)}`;
  return "Last 9 months";
}

/**
 * Figma diverging bars: money moved to Wallets above the line, to Beneficiaries below.
 * Text summary, legend with labels (not colour alone), a value axis, details per period
 * on hover or with the arrow keys, and a data table.
 */
export function CashFlowChart({ currency }: { currency: string }) {
  const [range, setRange] = useState(DEFAULT_RANGE);
  const flow = useCashFlow(range);

  return (
    <Widget title="Cash flow" className="lg:col-span-2" action={<DateRange range={range} onApply={setRange} />}>
      {flow.isPending && (
        <div aria-busy="true" className="flex flex-col gap-3">
          <LoadingLabel>Loading cash flow…</LoadingLabel>
          <Skeleton className="h-4 w-60" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}
      {flow.isError && (
        <ErrorState title="We couldn't load your cash flow" error={flow.error} onRetry={() => flow.refetch()} retrying={flow.isRefetching} />
      )}
      {flow.isSuccess && (
        <div aria-busy={flow.isPlaceholderData || undefined} className={cn(flow.isPlaceholderData && "opacity-60")}>
          <CashFlowBody flow={flow.data} range={range} currency={flow.data.currency ?? currency} />
        </div>
      )}
    </Widget>
  );
}

function DateRange({ range, onApply }: { range: CashFlowRange; onApply: (range: CashFlowRange) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(range);
  const [error, setError] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const apply = (next: CashFlowRange) => {
    const problem = dateRangeError(next);
    setError(problem);
    if (problem) return;
    onApply(next);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <>
      <Button
        ref={triggerRef}
        variant="secondary"
        size="sm"
        aria-expanded={open}
        aria-controls={open ? `${id}-panel` : undefined}
        aria-label={`Date range: ${rangeLabel(range)}`}
        className="max-w-full whitespace-normal"
        onClick={() => {
          setDraft(range);
          setError(null);
          setOpen((now) => !now);
        }}
      >
        <CalendarIcon width={16} height={16} />
        {rangeLabel(range)}
        <ChevronDownIcon width={16} height={16} className={cn(open && "rotate-180")} />
      </Button>
      {open && (
        <form
          id={`${id}-panel`}
          aria-label="Cash flow dates"
          noValidate
          className="flex w-full flex-col gap-4 rounded-(--radius-md) border border-line p-4"
          onSubmit={(event) => {
            event.preventDefault();
            apply(draft);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            setOpen(false);
            triggerRef.current?.focus();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-from`} label="From" error={error ?? undefined}>
              {(control) => <Input {...control} type="date" max={draft.to || undefined} value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} />}
            </Field>
            <Field id={`${id}-to`} label="To" hint="Up to 62 days shows each day, longer shows months.">
              {(control) => (
                <Input
                  {...control}
                  type="date"
                  aria-invalid={error ? true : undefined}
                  aria-describedby={[control["aria-describedby"], error ? `${id}-from-error` : null].filter(Boolean).join(" ")}
                  min={draft.from || undefined}
                  value={draft.to}
                  onChange={(event) => setDraft({ ...draft, to: event.target.value })}
                />
              )}
            </Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm">Show these dates</Button>
            <Button size="sm" variant="ghost" onClick={() => apply(DEFAULT_RANGE)}>Show last 9 months</Button>
          </div>
        </form>
      )}
    </>
  );
}

/** A round top for the axis (such as 1, 2.5 or 5 times a power of ten), in whole Minor Units. */
export function axisTop(max: number): number {
  if (max <= 0) return 0;
  const power = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 2.5, 3, 4, 5, 6, 8, 10].map((step) => Math.ceil(step * power)).find((top) => top >= max) ?? max;
}

function CashFlowBody({ flow, range, currency }: { flow: CashFlow; range: CashFlowRange; currency: string }) {
  const { buckets, monthOverMonth } = flow;
  const { hidden } = useHideAmounts();
  const chosen = Boolean(range.from || range.to);
  const max = Math.max(0, ...buckets.flatMap((b) => [b.wallets ?? 0, b.beneficiaries ?? 0]));
  const missing = buckets.some((b) => b.wallets === null || b.beneficiaries === null);
  if (buckets.length === 0 || (max === 0 && !missing)) {
    return (
      <EmptyState icon={ChartIcon} title={chosen ? "No money moved in these dates" : "No Split Runs yet"}>
        {chosen ? "Choose other dates to see how much went to Wallets and Beneficiaries." : "After your first Split Run you'll see how much went to Wallets and Beneficiaries each month."}
      </EmptyState>
    );
  }

  // Totals over the period: each bucket counts once, no overlap between the two series.
  const toWallets = buckets.reduce((sum, b) => sum + (b.wallets ?? 0), 0);
  const toBeneficiaries = buckets.reduce((sum, b) => sum + (b.beneficiaries ?? 0), 0);
  const fmt = (v: number | null) => (v === null ? NOT_AVAILABLE : formatMinorUnits(v, currency));
  const least = missing ? "at least " : "";
  const period = chosen ? rangeLabel(range) : `Over the last ${buckets.length} ${buckets.length === 1 ? "period" : "periods"}`;
  const summary = hidden
    ? "Amounts are hidden."
    : `${period}, ${least}${fmt(toWallets)} went to Wallets and ${least}${fmt(toBeneficiaries)} to Beneficiaries.${missing ? " Some amounts aren't available yet." : ""}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div>
          <p className="text-sm text-fg-secondary">Total moved{missing ? ", at least" : ""}</p>
          <p className="flex flex-wrap items-baseline gap-x-3 text-2xl font-semibold text-fg tabular-nums">
            <Money>{fmt(toWallets + toBeneficiaries)}</Money>
            {monthOverMonth !== null && <MonthChange percent={monthOverMonth} />}
          </p>
        </div>
        <ul className="flex flex-wrap gap-4 text-sm text-fg-secondary" aria-label="Legend">
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="size-3 rounded-(--radius-sm) bg-(--chart-wallets)" />
            Wallets (above the line)
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="size-3 rounded-(--radius-sm) bg-(--chart-beneficiaries)" />
            Beneficiaries (below the line)
          </li>
        </ul>
      </div>
      <p aria-live="polite" className="text-sm text-fg-secondary">{summary}</p>

      <Bars buckets={buckets} top={axisTop(max)} currency={currency} fmt={fmt} hidden={hidden} />

      <details className="text-sm">
        <summary className="inline-flex min-h-(--target-touch) cursor-pointer items-center font-medium text-link">View as table</summary>
        <div className="overflow-x-auto">
          <table className="mt-2 w-full text-left">
            <caption className="sr-only">Cash flow by period</caption>
            <thead className="text-fg-secondary">
              <tr>
                <th scope="col" className="py-2 pr-4 font-medium">Period</th>
                <th scope="col" className="py-2 pr-4 text-right font-medium">To Wallets</th>
                <th scope="col" className="py-2 text-right font-medium">To Beneficiaries</th>
              </tr>
            </thead>
            <tbody>
              {buckets.map((b, i) => (
                <tr key={`${b.label}-${i}`} className="border-t border-line">
                  <th scope="row" className="py-2 pr-4 font-normal">{b.label}</th>
                  <td className="py-2 pr-4 text-right tabular-nums"><Money>{fmt(b.wallets)}</Money></td>
                  <td className="py-2 text-right tabular-nums"><Money>{fmt(b.beneficiaries)}</Money></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

/** "+18% from last month": the sign says the direction, not the colour. */
function MonthChange({ percent }: { percent: number }) {
  const sign = percent > 0 ? "+" : percent < 0 ? "−" : "";
  return (
    <span className="text-sm font-normal text-fg-secondary">
      <span className={cn("font-semibold", percent > 0 && "text-success")}>{sign}{Math.abs(percent).toLocaleString("en-NG", { maximumFractionDigits: 1 })}%</span> from last month
    </span>
  );
}

function Bars({ buckets, top, currency, fmt, hidden }: {
  buckets: CashFlowBucket[];
  top: number;
  currency: string;
  fmt: (value: number | null) => string;
  hidden: boolean;
}) {
  const [active, setActive] = useState<number | null>(null);
  const [stop, setStop] = useState(buckets.length - 1);
  const plotRef = useRef<HTMLDivElement>(null);
  const count = buckets.length;
  const tabStop = Math.min(stop, count - 1);
  const shown = active !== null && active < count ? active : null;
  const pct = (v: number | null) => `${top === 0 ? 0 : ((v ?? 0) / top) * 100}%`;
  // Daily ranges have up to 62 bars: label every few so they don't run into each other.
  const every = Math.ceil(count / 10);
  const ticks = [1, 0.5, 0, -0.5, -1];

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") return setActive(null);
    const from = shown ?? tabStop;
    const next = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: count - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    plotRef.current?.querySelectorAll<HTMLButtonElement>("button")[Math.min(count - 1, Math.max(0, next))]?.focus();
  };

  return (
    <div className="flex gap-2">
      {!hidden && top > 0 && (
        <div aria-hidden="true" className="relative w-14 shrink-0 text-right text-xs text-(--chart-axis-fg) tabular-nums" style={{ height: HALF * 2 }}>
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - tick) * 50}%` }}>
              {formatCompactMinorUnits(Math.abs(tick) * top, currency)}
            </span>
          ))}
        </div>
      )}
      <div className="min-w-0 flex-1 overflow-x-auto pt-2 pb-1">
        <div
          ref={plotRef}
          role="group"
          aria-label="Cash flow by period. Use the left and right arrow keys to move between periods."
          className="relative -mt-2 flex pt-2"
          style={{ minWidth: Math.max(448, count * (count > 12 ? 26 : 64)) }}
          onPointerLeave={() => setActive(null)}
          onKeyDown={onKeyDown}
        >
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-2" style={{ height: HALF * 2 }}>
            {ticks.map((tick) => (
              <span key={tick} className={cn("absolute inset-x-0 border-t", tick === 0 ? "border-(--chart-axis-fg)" : "border-dashed border-(--chart-grid)")} style={{ top: `${(1 - tick) * 50}%` }} />
            ))}
          </div>
          {buckets.map((b, i) => (
            <div key={`${b.label}-${i}`} className="relative flex min-w-6 flex-1 flex-col items-center">
              <button
                type="button"
                tabIndex={i === tabStop ? 0 : -1}
                aria-label={hidden ? `${b.label}: amounts hidden` : `${b.label}: ${fmt(b.wallets)} to Wallets, ${fmt(b.beneficiaries)} to Beneficiaries`}
                onPointerEnter={() => setActive(i)}
                onClick={() => setActive(i)}
                onFocus={() => { setActive(i); setStop(i); }}
                onBlur={() => setActive(null)}
                className={cn("flex w-full flex-col items-center rounded-(--radius-sm) focus-visible:shadow-[inset_0_0_0_2px_var(--color-focus-ring)]", shown === i && "bg-hover")}
              >
                <span className="flex w-full items-end justify-center px-1" style={{ height: HALF }}>
                  <span className="w-full max-w-10 rounded-t-(--radius-sm) bg-(--chart-wallets)" style={{ height: pct(b.wallets) }} />
                </span>
                <span className="flex w-full items-start justify-center px-1" style={{ height: HALF }}>
                  <span className="w-full max-w-10 rounded-b-(--radius-sm) bg-(--chart-beneficiaries)" style={{ height: pct(b.beneficiaries) }} />
                </span>
              </button>
              <span aria-hidden="true" className="mt-2 h-4 text-xs whitespace-nowrap text-(--chart-axis-fg)">{i % every === 0 ? b.label : ""}</span>
            </div>
          ))}
          {/* The button's name already says this to a screen reader. */}
          {shown !== null && (
            <div
              aria-hidden="true"
              data-testid="cash-flow-tooltip"
              className="absolute top-4 z-10 mx-4 w-48 rounded-(--radius-md) border border-line bg-surface p-3 text-xs shadow-(--shadow-md)"
              style={shown < count / 2 ? { left: `${((shown + 0.5) / count) * 100}%` } : { right: `${((count - shown - 0.5) / count) * 100}%` }}
            >
              <p className="mb-1 text-fg-secondary">{buckets[shown].label}</p>
              <p className="flex items-center gap-2 font-semibold text-fg tabular-nums"><span className="size-2 rounded-(--radius-full) bg-(--chart-wallets)" /><Money>{fmt(buckets[shown].wallets)}</Money></p>
              <p className="flex items-center gap-2 font-semibold text-fg tabular-nums"><span className="size-2 rounded-(--radius-full) bg-(--chart-beneficiaries)" /><Money>{fmt(buckets[shown].beneficiaries)}</Money></p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
