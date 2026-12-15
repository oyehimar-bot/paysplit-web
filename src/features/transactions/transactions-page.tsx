"use client";

import Link from "next/link";
import { useId, useRef } from "react";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { DownloadIcon, ReceiptIcon, SearchIcon } from "@/components/ui/icons";
import { Input, inputClasses } from "@/components/ui/input";
import { Pager } from "@/components/ui/pager";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { useDisplayCurrency } from "@/features/kyc/use-display-currency";
import { EXPORT_ROW_LIMIT, getErrorMessage, type TransactionFilters, type TransactionItem } from "@/lib/api";
import { cn } from "@/lib/utils";
import { MAX_SEARCH, useTransactionFilters } from "./filters";
import { formatLagos, TransactionAmount, typeLabel } from "./format";
import { TRANSACTIONS_PAGE_SIZE, useTransactions } from "./queries";
import { useStatement } from "./use-statement";

const TYPE_OPTIONS = [
  { value: "all", label: "All Transactions" },
  { value: "wallet", label: "Wallets" },
  { value: "beneficiary", label: "Beneficiaries" },
  { value: "salary", label: "Salary" },
] as const;

const count = (n: number) => `${n.toLocaleString()} ${n === 1 ? "transaction" : "transactions"}`;

export function TransactionsPage() {
  const id = useId();
  const list = useTransactionFilters();
  const transactions = useTransactions(list.filters, list.page);
  const statement = useStatement();
  const currency = useDisplayCurrency();
  const headingRef = useRef<HTMLHeadingElement>(null);

  const items = transactions.data?.items ?? [];
  const total = transactions.data?.total ?? null;
  // With wrong dates nothing is on its way, so the list isn't busy: it still shows the last good filters.
  const stale = transactions.isPlaceholderData || (list.draftPending && !list.dateError);
  const empty = items.length === 0;

  // Why the download is off. Waiting is only said to screen readers: the dimmed list shows it.
  const exportHint = statement.isPending ? { text: "Stay on this page until the download starts." }
    : list.dateError ? { off: true, text: "Correct the dates to download a statement." }
    : transactions.isLoadingError ? { off: true, text: "You can download a statement once your transactions load." }
    : transactions.isPending || stale ? { off: true, quiet: true, text: "Wait for the list to load." }
    : empty && list.page === 1 ? { off: true, text: list.active ? "Nothing matches, so there is nothing to download." : "There is nothing to download yet." }
    : null;

  /** Every outcome goes through one live region that is always in the page (WCAG 4.1.3). */
  const announcement = list.dateError ? `Check the dates. ${list.dateError}`
    : transactions.isPending || stale ? ""
    : transactions.isLoadingError ? `We couldn't load your transactions. ${getErrorMessage(transactions.error)}`
    : !empty ? (total === null ? "Transactions updated" : count(total))
    : list.page > 1 ? "No transactions on this page"
    : list.active ? "No matches"
    : "No transactions yet";

  const clear = () => {
    list.clear();
    headingRef.current?.focus(); // the button that was pressed goes away
  };

  return (
    <PageContainer>
      <PageHeader
        title="Transactions"
        description="Every Ledger Transaction on your account. Dates use Lagos time."
        action={
          <div className="flex flex-col gap-1 sm:items-end">
          <Button
            variant="secondary"
            disabled={exportHint?.off}
            aria-describedby={exportHint ? `${id}-export-hint` : undefined}
            loading={statement.isPending}
            loadingLabel="Preparing your statement…"
            onClick={() => statement.download(list.filters)}
          >
            <DownloadIcon width={18} height={18} /> Download CSV
          </Button>
          {exportHint && <p id={`${id}-export-hint`} className={exportHint.quiet ? "sr-only" : "text-sm text-fg-secondary"}>{exportHint.text}</p>}
          </div>
        }
      />
      {statement.isError && (
        <Banner tone="danger" role="alert" title="We couldn't download your statement">
          {getErrorMessage(statement.error)}
        </Banner>
      )}
      {total !== null && total > EXPORT_ROW_LIMIT && (
        <Banner tone="info" title={`A statement holds up to ${EXPORT_ROW_LIMIT.toLocaleString()} rows`}>
          You have {count(total)} here. Choose a shorter date range to get them all.
        </Banner>
      )}

      <Segmented label="Transaction type" value={list.filters.type} options={TYPE_OPTIONS} onChange={(type) => list.setFilter({ type })} />

      <form
        role="search"
        aria-label="Filter transactions"
        className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5"
        onSubmit={(event) => {
          event.preventDefault();
          list.commitDraft();
        }}
      >
        <Field id={`${id}-search`} label="Search">
          {(control) => (
            <div className="relative">
              <SearchIcon width={18} height={18} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-fg-muted" />
              <Input
                {...control}
                type="search"
                className="pl-10"
                placeholder="Reference or name"
                autoComplete="off"
                maxLength={MAX_SEARCH}
                value={list.draft.search}
                onChange={(event) => list.setDraft({ search: event.target.value })}
              />
            </div>
          )}
        </Field>
        <Field id={`${id}-direction`} label="Direction">
          {(control) => (
            <select
              {...control}
              className={inputClasses}
              value={list.filters.direction}
              onChange={(event) => list.setFilter({ direction: event.target.value as TransactionFilters["direction"] })}
            >
              <option value="all">Money in and out</option>
              <option value="in">Money in</option>
              <option value="out">Money out</option>
            </select>
          )}
        </Field>
        <Field id={`${id}-status`} label="Status">
          {(control) => (
            <select
              {...control}
              className={inputClasses}
              value={list.filters.status}
              onChange={(event) => list.setFilter({ status: event.target.value as TransactionFilters["status"] })}
            >
              <option value="all">Any status</option>
              <option value="success">Successful</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="reversed">Reversed</option>
            </select>
          )}
        </Field>
        <Field id={`${id}-from`} label="From" error={list.dateError ?? undefined}>
          {(control) => (
            <Input {...control} type="date" max={list.draft.to || undefined} value={list.draft.from} onChange={(event) => list.setDraft({ from: event.target.value })} />
          )}
        </Field>
        <Field id={`${id}-to`} label="To">
          {(control) => (
            <Input
              {...control}
              type="date"
              aria-invalid={list.dateError ? true : undefined}
              aria-describedby={list.dateError ? `${id}-from-error` : undefined}
              min={list.draft.from || undefined}
              value={list.draft.to}
              onChange={(event) => list.setDraft({ to: event.target.value })}
            />
          )}
        </Field>
        {/* Enter in any field applies at once; browsers need a submit button for that. */}
        <button type="submit" hidden>Apply filters</button>
      </form>

      <section aria-labelledby={`${id}-results`} className="flex min-w-0 flex-col gap-4 rounded-(--card-radius) border border-(--card-border) bg-(--card-bg) p-4 shadow-(--card-shadow) sm:p-6">
        <div className="flex min-h-(--target-touch) flex-wrap items-center justify-between gap-2">
          <h2 id={`${id}-results`} ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-fg">
            {list.active ? "Matching transactions" : "All transactions"}
          </h2>
          {list.active && items.length > 0 && <Button variant="ghost" size="sm" onClick={clear}>Clear filters</Button>}
        </div>
        {/* Only the count is also useful on screen; every other outcome is shown in full below. */}
        <p role="status" className={total !== null && announcement === count(total) ? "text-sm text-fg-secondary" : "sr-only"}>{announcement}</p>
        {transactions.isRefetchError && (
          <Banner tone="danger" role="alert" title="We couldn't refresh your transactions">{getErrorMessage(transactions.error)}</Banner>
        )}

        {transactions.isPending ? (
          <div aria-busy="true" className="flex flex-col gap-3">
            <LoadingLabel>Loading transactions…</LoadingLabel>
            {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : transactions.isLoadingError ? (
          <ErrorState title="We couldn't load your transactions" error={transactions.error} onRetry={() => void transactions.refetch()} retrying={transactions.isRefetching} />
        ) : items.length > 0 ? (
          <div aria-busy={stale || undefined} className={cn(stale && "opacity-60")}>
            <TransactionList items={items} currency={currency} />
          </div>
        ) : list.page > 1 ? (
          <EmptyState icon={ReceiptIcon} title="No transactions on this page" action={<Button variant="secondary" onClick={() => list.setPage(1)}>Go to the first page</Button>} />
        ) : list.active ? (
          <EmptyState icon={SearchIcon} title="No matches" action={<Button variant="secondary" onClick={clear}>Clear filters</Button>}>
            Try a different date range or status.
          </EmptyState>
        ) : (
          <EmptyState icon={ReceiptIcon} title="No transactions yet">
            Salary credits, Wallet allocations and Beneficiary transfers will appear here.
          </EmptyState>
        )}

        {items.length > 0 && (
          <Pager
            label="Transaction pages"
            page={list.page}
            pageSize={TRANSACTIONS_PAGE_SIZE}
            total={total}
            count={items.length}
            busy={stale}
            onChange={(page) => {
              list.setPage(page);
              headingRef.current?.focus();
            }}
          />
        )}
      </section>
    </PageContainer>
  );
}

/** Links to the details only when the API gave this row an id. */
function Description({ item }: { item: TransactionItem }) {
  return item.serverId ? (
    <Link href={`/transactions/${encodeURIComponent(item.serverId)}`} className="inline-flex min-h-6 items-center font-medium break-words text-link underline-offset-2 hover:underline">
      {item.description}
    </Link>
  ) : (
    <span className="font-medium break-words text-fg">{item.description}</span>
  );
}

/** Table from lg, cards below . */
function TransactionList({ items, currency }: { items: TransactionItem[]; currency: string }) {
  return (
    <>
      <ul className="flex flex-col divide-y divide-line lg:hidden">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <Description item={item} />
                <StatusBadge domain="run" value={item.status} />
              </div>
              <span className="shrink-0 text-right"><TransactionAmount item={item} currency={currency} /></span>
            </div>
            <p className="text-sm text-fg-secondary">
              {[typeLabel(item.type), item.source && `From ${item.source}`, item.destination && `To ${item.destination}`].filter(Boolean).join(" · ")}
            </p>
            <p className="flex flex-wrap gap-x-3 text-sm text-fg-secondary">
              <span>{formatLagos(item.date) ?? "Date not available"}</span>
              {item.reference && <span className="font-mono break-all">{item.reference}</span>}
            </p>
          </li>
        ))}
      </ul>

      <div className="hidden overflow-x-auto lg:block">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Transactions, newest first</caption>
          <thead className="text-fg-secondary">
            <tr>
              {["Description", "Type", "From", "To", "Date", "Status"].map((heading) => (
                <th key={heading} scope="col" className="py-2 pr-4 font-medium">{heading}</th>
              ))}
              <th scope="col" className="py-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="border-t border-line align-top">
                <td className="max-w-64 py-3 pr-4">
                  <Description item={item} />
                  {item.reference && <span className="block font-mono text-xs break-all text-fg-secondary">{item.reference}</span>}
                </td>
                <td className="py-3 pr-4 text-fg-secondary">
                  {typeLabel(item.type) ?? "—"}
                  {item.category && <span className="block text-xs">{item.category}</span>}
                </td>
                <td className="max-w-40 py-3 pr-4 break-words text-fg-secondary">{item.source ?? "—"}</td>
                <td className="max-w-40 py-3 pr-4 break-words text-fg-secondary">{item.destination ?? "—"}</td>
                <td className="py-3 pr-4 whitespace-nowrap text-fg-secondary">{formatLagos(item.date) ?? "—"}</td>
                <td className="py-3 pr-4"><StatusBadge domain="run" value={item.status} /></td>
                <td className="py-3 text-right whitespace-nowrap"><TransactionAmount item={item} currency={currency} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function TransactionsFallback() {
  return (
    <PageContainer>
      <PageHeader title="Transactions" description="Every Ledger Transaction on your account. Dates use Lagos time." />
      <Card aria-busy="true" className="flex flex-col gap-3">
        <LoadingLabel>Loading transactions…</LoadingLabel>
        {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
      </Card>
    </PageContainer>
  );
}
