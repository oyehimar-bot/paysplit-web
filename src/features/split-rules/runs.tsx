"use client";

import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type RefObject } from "react";
import { PageContainer } from "@/components/app/page-header";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { ArrowRightIcon, ChevronLeftIcon, SplitIcon } from "@/components/ui/icons";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/features/dashboard/widget";
import { useSalaryAccount } from "@/features/kyc/queries";
import { useDisplayCurrency } from "@/features/kyc/use-display-currency";
import { CannotRememberNotice, ConfirmAgain } from "@/features/money-attempts/confirm-again";
import { wasRefused } from "@/features/money-attempts/store";
import { useAttemptRecords, useMoneyAttempt } from "@/features/money-attempts/use-money-attempt";
import { getErrorMessage, isApiError, reasonCopy, runSplitNow, type SplitRun, type SplitRunItem } from "@/lib/api";
import { formatMinorUnits } from "@/lib/money";
import { invalidateAfterRun, recheckHistory, RUNS_PAGE_SIZE, useSplitRun, useSplitRuns } from "./queries";
import { groupRunItems, isRunProcessing, reviewHistory, runOutcome } from "./run-status";

const TRIGGER_LABEL: Record<SplitRun["trigger"], string> = { automatic: "Payday", manual: "Run now", unknown: "Split Run" };
const DATE_TIME: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" };

function RunItemList({ title, items, currency, empty }: { title: string; items: SplitRunItem[]; currency: string; empty: string }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-fg">{title} ({items.length})</h3>
      {items.length === 0 ? (
        <p className="text-sm text-fg-muted">{empty}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-(--radius-md) border border-line">
          {items.map((item) => (
            <li key={`${item.id}-${item.ruleId ?? ""}`} className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <div className="min-w-0">
                <p className="font-medium break-words text-fg">{item.name}</p>
                <p className="text-xs text-fg-secondary">
                  {item.destinationType === "wallet" ? "Wallet" : item.destinationType === "beneficiary" ? "Beneficiary" : "Destination"}
                  {item.reason ? ` · ${reasonCopy(item.reason) ?? "No reason available yet."}` : ""}
                  {item.reference ? ` · Ref ${item.reference}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span className="font-semibold text-fg tabular-nums">{item.amount === null ? "—" : formatMinorUnits(item.amount, currency)}</span>
                <StatusBadge domain="run" value={item.status} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function RunSummary({ run, currency }: { run: SplitRun; currency: string }) {
  const groups = groupRunItems(run);
  return (
    <div className="flex flex-col gap-4">
      <dl className="grid grid-cols-2 gap-3 text-sm">
        <div><dt className="text-fg-secondary">Status</dt><dd className="mt-1"><StatusBadge domain="run" value={run.status} /></dd></div>
        <div><dt className="text-fg-secondary">Total allocated</dt><dd className="mt-1 font-semibold text-fg tabular-nums">{run.totalAllocated === null ? "Not available" : formatMinorUnits(run.totalAllocated, currency)}</dd></div>
        {run.startingBalance !== null && <div><dt className="text-fg-secondary">Salary Account balance before</dt><dd className="mt-1 font-semibold text-fg tabular-nums">{formatMinorUnits(run.startingBalance, currency)}</dd></div>}
        <div><dt className="text-fg-secondary">Started by</dt><dd className="mt-1 text-fg">{TRIGGER_LABEL[run.trigger]}</dd></div>
      </dl>
      <RunItemList title="Allocated" items={groups.allocated} currency={currency} empty="Nothing was allocated." />
      {groups.processing.length > 0 && (
        <>
          <RunItemList title="Still processing" items={groups.processing} currency={currency} empty="" />
          <p className="text-sm text-fg-secondary">Transfers to Beneficiaries can take a few minutes. Their status updates in your Split Run history.</p>
        </>
      )}
      {groups.failed.length > 0 && (
        <>
          <RunItemList title="Didn't go through" items={groups.failed} currency={currency} empty="" />
          <p className="text-sm text-fg-secondary">This money was not sent, or was returned. It stays in your Salary Account.</p>
        </>
      )}
      {groups.unknown.length > 0 && (
        <>
          <RunItemList title="Status unknown" items={groups.unknown} currency={currency} empty="" />
          <p className="text-sm text-fg-secondary">We couldn&apos;t confirm these transfers yet. Check your Ledger Transactions before running again.</p>
        </>
      )}
      <RunItemList title="Skipped" items={groups.skipped} currency={currency} empty="No Split Rules were skipped." />
    </div>
  );
}

export function RunNowDialog({ open, onOpenChange, returnFocusTo }: { open: boolean; onOpenChange: (open: boolean) => void; returnFocusTo?: RefObject<HTMLElement | null> }) {
  const client = useQueryClient();
  const history = useSplitRuns(1);
  const account = useSalaryAccount();
  const currency = useDisplayCurrency();
  const toast = useToast();
  const resultRef = useRef<HTMLParagraphElement>(null);
  const refetchHistory = history.refetch;

  const records = useAttemptRecords("split-run");
  const { customerId, lastConfirmed } = records;
  const checking = history.isFetching || records.loading;
  // A failed or paused check is "couldn't check", even when older data is still cached.
  const readable = history.isSuccess && !history.isPaused;
  const review = reviewHistory(readable ? history.data : null, lastConfirmed, history.dataUpdatedAt);
  const attempt = useMoneyAttempt({
    action: "split-run",
    records,
    evidence: review,
    // Another tab or device may have started a Split Run while this dialog sat open.
    recheck: () => recheckHistory(client, customerId),
    send: () => runSplitNow(),
    runIdOf: (run) => run.id,
    // A request without an answer may still have moved money: refresh on every outcome.
    onSettled: () => invalidateAfterRun(client),
  });

  // Always decide from fresh history, so a run that already started is never missed.
  useEffect(() => {
    if (open) void refetchHistory();
  }, [open, refetchHistory]);

  const result = attempt.data;
  const outcome = result ? runOutcome(result) : null;
  // After a run, focus moves to the result instead of falling to the dialog.
  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  const sending = attempt.phase === "sending";
  const idle = attempt.phase === "idle";
  const waiting = checking || attempt.phase === "checking";
  // The question stays in place during the check on click. If it vanished, the dialog would shrink under the
  // pointer, and the second half of a double-click would land outside and close it.
  const settled = !checking || attempt.phase === "checking";
  const cannotCheck = settled && !readable;
  const asking = attempt.needsConfirm && settled && !sending;
  const canRun = idle && !checking && (!attempt.needsConfirm || attempt.confirmed);
  const refusal = wasRefused(attempt.error) ? attempt.error : null;
  const code = isApiError(refusal) ? refusal.code : undefined;
  const latest = asking && review.mustAsk ? review.latest : null;
  const latestDate = latest ? formatDate(latest.createdAt, DATE_TIME) : null;
  const missingRun = asking && review.mustAsk && !cannotCheck && !latest ? lastConfirmed?.runId : null;

  const close = (next: boolean) => {
    if (sending) return;
    onOpenChange(next);
    if (!next) attempt.reset();
  };

  const start = async () => {
    if (!canRun) return;
    const run = await attempt.start(undefined);
    if (!run) return;
    const { toast: message, tone } = runOutcome(run);
    toast.show(message, tone);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        size="md"
        title={outcome ? outcome.title : "Run Split Run now?"}
        description={result ? undefined : "PaySplit applies your active Split Rules, in priority order, to the money in your Salary Account right now."}
        onCloseAutoFocus={(event) => {
          const target = returnFocusTo?.current;
          if (target?.isConnected) {
            event.preventDefault();
            target.focus();
          }
        }}
        footer={
          result ? (
            <>
              <Button variant="secondary" asChild>
                <Link href={`/split-rules/runs/${encodeURIComponent(result.id)}`}>View Split Run details</Link>
              </Button>
              {/* This button appears where "Run Split Run" was: the second half of a double-click must not close the result. */}
              <DialogClose asChild onClick={(event) => { if (event.detail > 1) event.preventDefault(); }}><Button>Done</Button></DialogClose>
            </>
          ) : (
            <>
              <DialogClose asChild><Button variant="secondary" disabled={sending}>Cancel</Button></DialogClose>
              <Button
                loading={sending || waiting}
                loadingLabel={sending ? "Running Split Run…" : "Checking Split Run history…"}
                // While a click is being handled the button stays focusable (aria-disabled).
                disabled={idle && !canRun}
                onClick={() => void start()}
              >
                Run Split Run
              </Button>
            </>
          )
        }
      >
        {result && outcome ? (
          <div className="flex flex-col gap-3">
            <p ref={resultRef} tabIndex={-1} className="font-semibold text-fg outline-none">{outcome.intro}</p>
            <RunSummary run={result} currency={currency} />
          </div>
        ) : (
          <>
            <ul className="list-disc space-y-1 pl-5 text-sm text-fg-secondary">
              <li>Percentage Split Rules use the current Salary Account balance, not your monthly salary.</li>
              <li>Split Rules that don&apos;t fit the balance left at their turn are skipped.</li>
              <li>Transfers to Beneficiaries may show as processing for a few minutes.</li>
            </ul>
            {account.data?.balance != null && (
              <p className="text-sm text-fg">Salary Account balance now: <span className="font-semibold tabular-nums">{formatMinorUnits(account.data.balance, currency)}</span></p>
            )}
            {attempt.unconfirmed && (
              <Banner tone="attention" role="alert" title="We couldn't confirm whether the Split Run started">
                {latest && latest.id !== attempt.unconfirmed.runId
                  ? "It may have moved money already. The Split Run below may be that one, or a different one."
                  : "It may have moved money already, even if it isn't in your Split Run history yet. Wait a few minutes and check your history before trying again."}
              </Banner>
            )}
            {refusal && !sending && (
              <Banner
                tone={code === "NOTHING_TO_SPLIT" || code === "NO_ACTIVE_RULES" ? "attention" : "danger"}
                role="alert"
                title="This Split Run didn't start"
                action={
                  code === "SALARY_ACCOUNT_NOT_ACTIVE" ? (
                    <Link className="font-semibold text-link underline" href="/dashboard">Check your Salary Account</Link>
                  ) : code === "NO_ACTIVE_RULES" ? (
                    <Button size="sm" variant="secondary" onClick={() => close(false)}>Review your Split Rules</Button>
                  ) : undefined
                }
              >
                {getErrorMessage(refusal)}
              </Banner>
            )}
            {latest && (
              <Banner
                tone="attention"
                role={attempt.asked > 0 ? "alert" : undefined}
                title={latestDate ? `A Split Run started on ${latestDate}` : "A Split Run started, but its date isn't available"}
                action={<Link className="font-semibold text-link underline" href={`/split-rules/runs/${encodeURIComponent(latest.id)}`}>View that Split Run</Link>}
              >
                {isRunProcessing(latest) ? "It is still processing. " : ""}Running again applies your Split Rules a second time and can send Beneficiaries money twice.
              </Banner>
            )}
            {missingRun && (
              <Banner
                tone="attention"
                title="Your last Split Run isn't in your history yet"
                action={<Link className="font-semibold text-link underline" href={`/split-rules/runs/${encodeURIComponent(missingRun)}`}>View that Split Run</Link>}
              >
                Running again applies your Split Rules a second time and can send Beneficiaries money twice.
              </Banner>
            )}
            {cannotCheck && (
              <Banner
                tone="attention"
                role={attempt.asked > 0 ? "alert" : undefined}
                title="We couldn't check your Split Run history"
                action={<Button size="sm" variant="secondary" onClick={() => void refetchHistory()}>Check again</Button>}
              >
                We can&apos;t tell whether a Split Run started recently.
              </Banner>
            )}
            {asking && attempt.unsaved && <CannotRememberNotice>Check your Split Run history before you try again.</CannotRememberNotice>}
            {asking && (
              <ConfirmAgain checked={attempt.confirmed} onChange={attempt.setConfirmed} asked={attempt.asked} disabled={waiting}>
                I&apos;ve checked my Split Run history and want to run again.
              </ConfirmAgain>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** `poll` is off while Run Now is open: that dialog does its own checks. */
export function RunHistory({ poll = true }: { poll?: boolean }) {
  const [page, setPage] = useState(1);
  const runs = useSplitRuns(page, { poll });
  const currency = useDisplayCurrency();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const items = runs.data?.runs ?? [];
  const total = runs.data?.total ?? null;
  const hasOlder = total !== null ? page * RUNS_PAGE_SIZE < total : items.length === RUNS_PAGE_SIZE;
  const go = (next: number) => {
    setPage(next);
    headingRef.current?.focus();
  };

  return (
    <section aria-labelledby="split-run-history-title" className="flex flex-col gap-4 rounded-(--card-radius) border border-(--card-border) bg-(--card-bg) p-4 shadow-(--card-shadow) sm:p-6">
      <h2 id="split-run-history-title" ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-fg">Split Run history</h2>
      {runs.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-3">
          <LoadingLabel>Loading Split Runs…</LoadingLabel>
          <Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" />
        </div>
      ) : runs.isLoadingError ? (
        <ErrorState title="We couldn't load your Split Runs" error={runs.error} onRetry={() => void runs.refetch()} retrying={runs.isRefetching} />
      ) : items.length === 0 && page === 1 ? (
        <EmptyState icon={SplitIcon} title="No Split Runs yet">
          Split Runs appear here after your salary arrives or when you choose Run now.
        </EmptyState>
      ) : (
        <>
          {runs.isRefetchError && (
            <Banner tone="attention" title="We couldn't refresh your Split Runs" action={<Button size="sm" variant="secondary" loading={runs.isRefetching} onClick={() => void runs.refetch()}>Try again</Button>}>
              What you see may be out of date.
            </Banner>
          )}
          <ul className="flex flex-col divide-y divide-line" aria-busy={runs.isPlaceholderData || undefined}>
            {items.map((run) => (
              <li key={run.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <p className="font-medium text-fg">{formatDate(run.createdAt, DATE_TIME) ?? "Date not available"}</p>
                  <p className="text-sm text-fg-secondary">
                    {TRIGGER_LABEL[run.trigger]}
                    {run.totalAllocated !== null ? ` · ${formatMinorUnits(run.totalAllocated, currency)} allocated` : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <StatusBadge domain="run" value={run.status} />
                  <Link
                    href={`/split-rules/runs/${encodeURIComponent(run.id)}`}
                    aria-label={`View details of the Split Run on ${formatDate(run.createdAt, DATE_TIME) ?? "an unknown date"}`}
                    className="inline-flex min-h-(--target-touch) items-center gap-1 text-sm font-semibold text-link"
                  >
                    View details <ArrowRightIcon width={16} height={16} />
                  </Link>
                </div>
              </li>
            ))}
          </ul>
          {(page > 1 || hasOlder) && (
            <nav aria-label="Split Run pages" className="flex items-center justify-between gap-3">
              <Button variant="secondary" size="sm" disabled={page === 1} onClick={() => go(page - 1)}>Newer</Button>
              <span className="text-sm text-fg-secondary">Page {page}</span>
              <Button variant="secondary" size="sm" disabled={!hasOlder || runs.isPlaceholderData} onClick={() => go(page + 1)}>Older</Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

export function SplitRunDetailPage({ id }: { id: string }) {
  const run = useSplitRun(id);
  const currency = useDisplayCurrency();
  const notFound = isApiError(run.error) && (run.error.code === "SPLIT_RUN_NOT_FOUND" || run.error.status === 404);

  return (
    <PageContainer narrow>
      <Link href="/split-rules" className="inline-flex min-h-(--target-touch) w-fit items-center gap-1 text-sm font-semibold text-link">
        <ChevronLeftIcon width={16} height={16} /> Back to Split Rules
      </Link>
      {(notFound || !run.data) && <h1 className="text-2xl font-semibold text-fg sm:text-3xl">Split Run details</h1>}
      {run.isPending ? (
        <Card aria-busy="true" className="flex flex-col gap-4">
          <LoadingLabel>Loading Split Run…</LoadingLabel>
          <Skeleton className="h-8 w-60" /><Skeleton className="h-16 w-full" /><Skeleton className="h-32 w-full" />
        </Card>
      ) : notFound ? (
        <Card>
          <EmptyState icon={SplitIcon} title="Split Run not found" headingLevel={2}>
            This Split Run doesn&apos;t exist or isn&apos;t yours. Choose one from your Split Run history.
          </EmptyState>
        </Card>
      ) : run.isLoadingError ? (
        <ErrorState title="We couldn't load this Split Run" error={run.error} onRetry={() => void run.refetch()} retrying={run.isRefetching} />
      ) : (
        <>
          <h1 className="text-2xl font-semibold text-fg sm:text-3xl">Split Run on {formatDate(run.data.createdAt, DATE_TIME) ?? "an unknown date"}</h1>
          {run.isRefetchError && (
            <Banner tone="attention" title="We couldn't refresh this Split Run" action={<Button size="sm" variant="secondary" loading={run.isRefetching} onClick={() => void run.refetch()}>Try again</Button>}>
              What you see may be out of date.
            </Banner>
          )}
          <Card><RunSummary run={run.data} currency={currency} /></Card>
        </>
      )}
    </PageContainer>
  );
}
