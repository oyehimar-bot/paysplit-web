"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { PageContainer } from "@/components/app/page-header";
import { Logo } from "@/components/brand/logo";
import { Banner } from "@/components/ui/banner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChevronLeftIcon, PrinterIcon, ReceiptIcon } from "@/components/ui/icons";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { NOT_AVAILABLE } from "@/features/dashboard/widget";
import { useDisplayCurrency } from "@/features/kyc/use-display-currency";
import { getErrorMessage, isApiError, reasonCopy, type TransactionDetail } from "@/lib/api";
import { formatMinorUnits } from "@/lib/money";
import { formatLagos, outcomeOf, TransactionAmount, typeLabel } from "./format";
import { useTransaction } from "./queries";

/**
 * GET /transactions/{id}. A successful transaction is a printable receipt:
 * `<article data-receipt>` has to stay a direct child of `<main>`, because the
 * print styles hide every other child (tokens.css).
 */
export function TransactionDetailPage({ id }: { id: string }) {
  const transaction = useTransaction(id);
  const currency = useDisplayCurrency();
  const notFound = isApiError(transaction.error) && transaction.error.status === 404;

  // `data` stays after a failed refresh, so a receipt never turns into an error page.
  if (transaction.data && outcomeOf(transaction.data.status) === "success") {
    return <Receipt item={transaction.data} currency={currency} />;
  }

  return (
    <PageContainer narrow>
      <Link href="/transactions" className="inline-flex min-h-(--target-touch) w-fit items-center gap-1 text-sm font-semibold text-link">
        <ChevronLeftIcon width={16} height={16} /> Back to Transactions
      </Link>
      <h1 className="text-2xl font-semibold text-fg sm:text-3xl">Transaction details</h1>
      {transaction.isPending ? (
        <Card aria-busy="true" className="flex flex-col gap-4">
          <LoadingLabel>Loading transaction…</LoadingLabel>
          <Skeleton className="h-10 w-48" /><Skeleton className="h-6 w-32" /><Skeleton className="h-40 w-full" />
        </Card>
      ) : transaction.isLoadingError && notFound ? (
        <Card>
          <EmptyState icon={ReceiptIcon} title="Transaction not found" headingLevel={2}>
            This transaction doesn&apos;t exist or isn&apos;t yours. Choose one from your Transactions.
          </EmptyState>
        </Card>
      ) : !transaction.data ? (
        <ErrorState title="We couldn't load this transaction" error={transaction.error} onRetry={() => void transaction.refetch()} retrying={transaction.isRefetching} />
      ) : (
        <>
          {transaction.isRefetchError && (
            <Banner tone="danger" role="alert" title="We couldn't refresh this transaction">
              {getErrorMessage(transaction.error)} This is the last answer we have.
            </Banner>
          )}
          <OutcomeNotice
            item={transaction.data}
            refresh={
              <Button size="sm" variant="secondary" loading={transaction.isRefetching} loadingLabel="Checking…" onClick={() => void transaction.refetch()}>
                Check again
              </Button>
            }
          />
          <Card className="flex flex-col gap-6">
            <Summary item={transaction.data} currency={currency} />
            <Details item={transaction.data} currency={currency} />
          </Card>
        </>
      )}
    </PageContainer>
  );
}

function OutcomeNotice({ item, refresh }: { item: TransactionDetail; refresh: ReactNode }) {
  const reason = reasonCopy(item.failureReason);
  switch (outcomeOf(item.status)) {
    case "in-progress":
      return (
        <Banner tone="pending" title="This transaction isn't final yet" action={refresh}>
          It can take a few minutes. You get a receipt once it&apos;s successful.
        </Banner>
      );
    case "failed":
      return (
        <Banner tone="danger" title="This transaction didn't go through">
          {reason ? `${reason} ` : "We don't have a reason yet. "}
          Check your Salary Account balance and the Destination&apos;s details before you try again.
        </Banner>
      );
    case "reversed":
      return (
        <Banner tone="neutral" title="This transaction was reversed">
          {reason ? `${reason} ` : ""}
          The money went back to where it came from.
        </Banner>
      );
    default:
      return (
        <Banner tone="attention" title="We can't confirm this transaction yet" action={refresh}>
          It may still go through, so don&apos;t send the money again until its status is final.
        </Banner>
      );
  }
}

function Summary({ item, currency }: { item: TransactionDetail; currency: string }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-3xl break-words sm:text-4xl"><TransactionAmount item={item} currency={currency} /></p>
      <p className="font-medium break-words text-fg">{item.description}</p>
      <div><StatusBadge domain="run" value={item.status} size="lg" /></div>
    </div>
  );
}

function Details({ item, currency }: { item: TransactionDetail; currency: string }) {
  const rows: [string, ReactNode, mono?: boolean][] = [
    ["Reference", item.reference ?? "Not available", item.reference !== null],
    ["Date", item.date ? `${formatLagos(item.date)}${item.date.length > 10 ? " (Lagos time)" : ""}` : "Not available"],
    ["Type", typeLabel(item.type) ?? "Not available"],
    ["From", item.source ?? "Not available"],
    ["To", item.destination ?? "Not available"],
  ];
  if (item.category) rows.push(["Category", item.category]);
  if (item.narration && item.narration !== item.description) rows.push(["Narration", item.narration]);
  if (item.feeUnusable) rows.push(["Fee", NOT_AVAILABLE]);
  if (item.fee !== null) rows.push(["Fee", formatMinorUnits(item.fee, item.currency ?? currency)]);
  if (item.splitRuleName) rows.push(["Split Rule", item.splitRuleName]);
  if (item.splitRunId) {
    rows.push(["Split Run", <Link key="run" href={`/split-rules/runs/${encodeURIComponent(item.splitRunId)}`} className="text-link underline">View Split Run</Link>]);
  }
  if (item.providerReference) rows.push(["Provider reference", item.providerReference, true]);
  return (
    <dl className="flex flex-col divide-y divide-(--receipt-rule) border-y border-(--receipt-rule) text-sm">
      {rows.map(([term, value, mono]) => (
        <div key={term} className="flex flex-wrap justify-between gap-x-6 gap-y-1 py-3">
          <dt className="text-fg-secondary">{term}</dt>
          <dd className={mono ? "min-w-0 font-mono break-all text-fg" : "min-w-0 break-words text-fg"}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Receipt({ item, currency }: { item: TransactionDetail; currency: string }) {
  return (
    <>
      <div data-print="hide" className="mx-auto flex w-full max-w-(--receipt-width) flex-wrap items-center justify-between gap-3 px-4 pt-8 sm:px-0">
        <Link href="/transactions" aria-label="Back to Transactions" className={buttonVariants({ variant: "secondary" })}>
          <ChevronLeftIcon width={16} height={16} /> Back
        </Link>
        <Button onClick={() => window.print()}><PrinterIcon width={18} height={18} /> Print or save as PDF</Button>
      </div>
      <article
        data-receipt
        aria-labelledby="receipt-title"
        className="mx-4 my-6 flex max-w-(--receipt-width) flex-col gap-6 rounded-(--card-radius) border border-(--card-border) bg-(--card-bg) p-6 shadow-(--card-shadow) sm:mx-auto sm:w-full sm:p-(--receipt-padding)"
      >
        <div className="flex items-center justify-between gap-4">
          <Logo />
          <h1 id="receipt-title" className="text-lg font-semibold text-fg">Receipt</h1>
        </div>
        <Summary item={item} currency={currency} />
        <Details item={item} currency={currency} />
        <p className="text-xs text-fg-secondary">Generated from the PaySplit ledger.</p>
      </article>
    </>
  );
}
