"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { ChevronRightIcon, ReceiptIcon, SearchIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { useDebouncedValue } from "@/features/split-rules/allocation-bar";
import { MAX_SEARCH } from "@/features/transactions/filters";
import { TransactionAmount as Amount } from "@/features/transactions/format";
import type { TransactionFilters, TransactionItem } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useRecentTransactions } from "./queries";
import { formatDate, Widget } from "./widget";

const TABS = [
  { value: "all", label: "All Transactions" },
  { value: "wallet", label: "Wallets" },
  { value: "beneficiary", label: "Beneficiaries" },
] as const;

/** The 5 newest matches, searched by the API so older ones are found too. Table from lg, stacked rows below. */
export function RecentActivity({ currency }: { currency: string }) {
  const id = useId();
  const [type, setType] = useState<TransactionFilters["type"]>("all");
  const [text, setText] = useState("");
  const search = useDebouncedValue(text.trim(), 400);
  const recent = useRecentTransactions({ type, search });
  const items = recent.data?.items ?? [];
  const total = recent.data?.total ?? null;
  const filtered = type !== "all" || search !== "";
  const stale = recent.isPlaceholderData || text.trim() !== search;
  const shown = total !== null && total > items.length
    ? `Showing ${items.length} of ${total.toLocaleString()} transactions`
    : `Showing ${items.length} ${items.length === 1 ? "transaction" : "transactions"}`;

  return (
    <Widget title="Recent activity" className="lg:col-span-2">
      {(filtered || text !== "" || items.length > 0) && (
        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
          <Segmented label="Show activity for" value={type} options={TABS} onChange={setType} />
          <div className="relative">
            <label htmlFor={`${id}-search`} className="sr-only">Search recent activity</label>
            <SearchIcon width={18} height={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-muted" />
            <Input
              id={`${id}-search`}
              type="search"
              className="pl-10 xl:w-56"
              placeholder="Search"
              autoComplete="off"
              maxLength={MAX_SEARCH}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
        </div>
      )}
      <p role="status" className="sr-only">{filtered && recent.isSuccess && !stale ? (items.length === 0 ? "No matches" : shown) : ""}</p>
      {recent.isPending && (
        <div aria-busy="true" className="flex flex-col gap-3">
          <LoadingLabel>Loading recent activity…</LoadingLabel>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      )}
      {recent.isError && (
        <ErrorState title="We couldn't load recent activity" error={recent.error} onRetry={() => recent.refetch()} retrying={recent.isRefetching} />
      )}
      {recent.isSuccess && items.length === 0 && (
        filtered ? (
          <EmptyState icon={ReceiptIcon} title="No matches">Try another search or choose All Transactions.</EmptyState>
        ) : (
          <EmptyState icon={ReceiptIcon} title="No transactions yet">Salary credits and Split Run transfers will show up here.</EmptyState>
        )
      )}
      {recent.isSuccess && items.length > 0 && (
        <div aria-busy={stale || undefined} className={cn("flex flex-col gap-3", stale && "opacity-60")}>
          <ActivityList items={items} currency={currency} />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-sm text-fg-secondary">
            <p>{shown}</p>
            <Link href={type === "all" ? "/transactions" : `/transactions?type=${type}`} className="inline-flex min-h-(--target-touch) items-center gap-1 font-medium">
              View all transactions
              <ChevronRightIcon width={14} height={14} />
            </Link>
          </div>
        </div>
      )}
    </Widget>
  );
}

function ActivityList({ items, currency }: { items: TransactionItem[]; currency: string }) {
  return (
    <>
      <ul className="flex flex-col divide-y divide-line lg:hidden">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0 font-medium break-words text-fg">{item.description}</span>
              <Amount item={item} currency={currency} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-fg-secondary">
              <span>{[item.category, formatDate(item.date)].filter(Boolean).join(" · ")}</span>
              <StatusBadge domain="run" value={item.status} />
            </div>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Your most recent transactions, up to 5</caption>
          <thead className="text-fg-secondary">
            <tr>
              <th scope="col" className="py-2 pr-4 font-medium">Destination or Split Rule</th>
              <th scope="col" className="py-2 pr-4 font-medium">Category</th>
              <th scope="col" className="py-2 pr-4 font-medium">Date</th>
              <th scope="col" className="py-2 pr-4 font-medium">Status</th>
              <th scope="col" className="py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-t border-line">
                <td className="py-3 pr-4 font-medium text-fg">{item.description}</td>
                <td className="py-3 pr-4 text-fg-secondary">{item.category ?? "—"}</td>
                <td className="py-3 pr-4 whitespace-nowrap text-fg-secondary">{formatDate(item.date) ?? ""}</td>
                <td className="py-3 pr-4">
                  <StatusBadge domain="run" value={item.status} />
                </td>
                <td className="py-3 text-right whitespace-nowrap">
                  <Amount item={item} currency={currency} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
