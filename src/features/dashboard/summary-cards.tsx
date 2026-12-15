"use client";

import Link from "next/link";
import type { ComponentType, ReactNode, SVGProps } from "react";
import { CalendarIcon, ChevronRightIcon, EyeIcon, EyeOffIcon, SplitIcon, WalletIcon } from "@/components/ui/icons";
import { ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import type { DashboardSummary } from "@/lib/api";
import { Money, useHideAmounts } from "@/lib/hide-amounts";
import { useDashboardSummary } from "./queries";
import { formatAmount, formatDate, NOT_AVAILABLE } from "./widget";

/** Last 4 digits only, as in Figma ("*****2345"). */
export function maskAccountNumber(value: string | null) {
  if (!value) return null;
  // Use only the last visible digits: the server may already mask with "*" or "x" ("012****789").
  const tail = value.replace(/\s+/g, "").match(/(\d+)\D*$/)?.[1];
  return tail ? `•••• ${tail.slice(-4)}` : null;
}

/**
 * Four separate figures, never summed: money in the Salary Account, salary received this period,
 * the amount Split Rules allocate, money already in Wallets, and the next expected Split Run / Payday.
 */
export function SummaryCards({ currency }: { currency: string }) {
  const summary = useDashboardSummary();

  if (summary.isPending) {
    return (
      <div aria-busy="true" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <LoadingLabel>Loading your balances…</LoadingLabel>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col gap-3 rounded-(--stat-card-radius) border border-line bg-surface p-5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-8 w-40" />
            <Skeleton className="h-4 w-24" />
          </div>
        ))}
      </div>
    );
  }

  if (summary.isError) {
    return (
      <ErrorState
        title="We couldn't load your balances"
        error={summary.error}
        onRetry={() => summary.refetch()}
        retrying={summary.isRefetching}
      />
    );
  }

  const data = summary.data;
  const cur = data.currency ?? currency;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <SalaryAccountCard data={data} currency={cur} />
      <StatCard
        href="/split-rules"
        icon={SplitIcon}
        label="Split allocation"
        value={<Money>{formatAmount(data.allocated.amount, cur)}</Money>}
        empty={data.allocated.amount === null}
      >
        {data.allocated.activeRules !== null && <span>{pluralize(data.allocated.activeRules, "active Split Rule")}</span>}
        {data.allocated.percentOfSalary !== null && <span>{data.allocated.percentOfSalary}% of salary</span>}
        {data.allocated.amount === null && !data.allocated.activeRules && <span>Create a Split Rule to plan your salary.</span>}
      </StatCard>
      <StatCard
        href="/destination"
        icon={WalletIcon}
        label="Total in Wallets"
        value={<Money>{formatAmount(data.wallets.total, cur)}</Money>}
        empty={data.wallets.total === null}
      >
        {data.wallets.count !== null && <span>{pluralize(data.wallets.count, "Wallet")}</span>}
        {data.wallets.targetCount !== null && <span>{pluralize(data.wallets.targetCount, "with a goal", "with a goal")}</span>}
        {data.wallets.total === null && <span>No Wallets yet.</span>}
      </StatCard>
      <StatCard
        href="/split-rules"
        icon={CalendarIcon}
        label="Expected next Split Run"
        value={formatDate(data.nextSplitRun.date) ?? NOT_AVAILABLE}
        empty={!data.nextSplitRun.date}
      >
        {data.nextSplitRun.fundStatus && (
          <span className="flex flex-wrap items-center gap-2">
            Funds: <StatusBadge domain="fund" value={data.nextSplitRun.fundStatus} />
          </span>
        )}
        {data.nextPayday && <span>Next Payday: {formatDate(data.nextPayday)}</span>}
        {!data.nextSplitRun.date && !data.nextPayday && <span>Add your Payday to schedule Split Runs.</span>}
      </StatCard>
    </div>
  );
}

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function SalaryAccountCard({ data, currency }: { data: DashboardSummary; currency: string }) {
  const masked = maskAccountNumber(data.salaryAccount.accountNumber);
  const { hidden, toggle } = useHideAmounts();
  const Eye = hidden ? EyeOffIcon : EyeIcon;
  return (
    <div className="flex flex-col gap-2 rounded-(--stat-card-radius) border border-line bg-surface p-5">
      <p className="text-sm font-medium text-fg-secondary">Salary Account balance</p>
      <div className="flex flex-wrap items-center gap-1">
        <p className={valueClass(data.salaryAccount.balance === null)}><Money>{formatAmount(data.salaryAccount.balance, currency)}</Money></p>
        <button
          type="button"
          aria-pressed={hidden}
          aria-label="Hide amounts"
          title={hidden ? "Show amounts" : "Hide amounts"}
          onClick={toggle}
          className="-my-2 inline-flex size-(--target-touch) items-center justify-center rounded-(--radius-md) text-fg-secondary hover:bg-hover hover:text-fg"
        >
          <Eye width={20} height={20} />
        </button>
      </div>
      <div className="flex flex-col gap-1 text-sm text-fg-secondary">
        {masked && (
          <span>
            <span className="sr-only">Account number ending </span>
            {masked}
            {data.salaryAccount.accountName && ` · ${data.salaryAccount.accountName}`}
          </span>
        )}
        <span>
          Salary received{data.salaryReceived.period ? ` (${data.salaryReceived.period})` : " this month"}:{" "}
          <span className="font-medium text-fg">
            {data.salaryReceived.amount === null
              ? NOT_AVAILABLE
              : data.salaryReceived.amount === 0
                ? "No salary received yet"
                : <Money>{formatAmount(data.salaryReceived.amount, currency)}</Money>}
          </span>
        </span>
        <a href="#salary-account" className="mt-1 inline-flex min-h-6 items-center gap-1 font-medium">
          View account details
          <ChevronRightIcon width={14} height={14} aria-hidden="true" />
        </a>
      </div>
    </div>
  );
}

const valueClass = (empty: boolean) =>
  empty ? "text-lg font-semibold text-fg-muted" : "text-(length:--stat-card-value-size) font-semibold text-fg tabular-nums";

/** The whole card is one link; brand-tinted background. */
function StatCard({
  href,
  icon: Icon,
  label,
  value,
  empty,
  children,
}: {
  href: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  label: string;
  value: ReactNode;
  empty: boolean;
  children?: ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group flex flex-col gap-2 rounded-(--stat-card-radius) border border-line bg-(--stat-card-bg) p-5 text-fg no-underline hover:border-line-strong hover:text-fg"
    >
      <span className="flex items-center justify-between gap-2 text-sm font-medium text-fg-secondary">
        {label}
        <Icon width={18} height={18} aria-hidden="true" className="text-fg-brand" />
      </span>
      <span className={valueClass(empty)}>{value}</span>
      <span className="flex flex-col gap-1 text-sm text-fg-secondary">{children}</span>
    </Link>
  );
}
