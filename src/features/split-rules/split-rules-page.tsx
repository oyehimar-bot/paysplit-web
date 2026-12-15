"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { ArrowDownIcon, ArrowUpIcon, PauseIcon, PencilIcon, PlayIcon, PlusIcon, SplitIcon, TrashIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/features/dashboard/widget";
import { useBeneficiaries, useWallets } from "@/features/destinations/queries";
import { KycPrompt } from "@/features/kyc/kyc-prompt";
import { useDisplayCurrency } from "@/features/kyc/use-display-currency";
import { getErrorMessage, type SplitRule } from "@/lib/api";
import { formatBasisPoints, formatMinorUnits, percentOfMinorUnits } from "@/lib/money";
import { returnFocus } from "@/lib/return-focus";
import { cn } from "@/lib/utils";
import { AllocationBar, allocationLabel, overText, segmentClass, useDebouncedValue } from "./allocation-bar";
import { computeAllocation, reorderPriorities, type Allocation } from "./logic";
import { PERCENT_NOTE, RuleDialog, type RulePreset } from "./rule-dialog";
import { ReorderRollbackError, useDeleteSplitRule, useReorderSplitRules, useSplitRuleSummary, useSplitRules, useUpdateSplitRule } from "./queries";
import { RunHistory, RunNowDialog } from "./runs";

const LIST_HEADING_ID = "split-rule-list-title";

const ICON_BUTTON = "inline-flex size-(--target-touch) shrink-0 items-center justify-center rounded-(--radius-md) p-0 text-fg-secondary hover:bg-hover hover:text-fg";

type StatusFilter = "all" | "active" | "paused";
interface RuleDialogState {
  open: boolean;
  rule?: SplitRule;
  preset?: RulePreset;
  /** The deep-linked destinationId wasn't one of the Customer's Destinations. */
  missingDeepLink?: boolean;
}

export function SplitRulesPage({ destinationId }: { destinationId?: string }) {
  const router = useRouter();
  const toast = useToast();
  const rulesQuery = useSplitRules();
  const summary = useSplitRuleSummary();
  const wallets = useWallets();
  const beneficiaries = useBeneficiaries("all");
  const displayCurrency = useDisplayCurrency();
  // Only a well-formed ISO code from the summary replaces the display currency.
  const summaryCurrency = summary.data?.currency?.trim().toUpperCase();
  const currency = summaryCurrency && /^[A-Z]{3}$/.test(summaryCurrency) ? summaryCurrency : displayCurrency;

  const [dialog, setDialog] = useState<RuleDialogState>({ open: false });
  const [runOpen, setRunOpen] = useState(false);
  const [deleting, setDeleting] = useState<SplitRule | null>(null);
  const actionRef = useRef<HTMLElement>(null);
  const runTriggerRef = useRef<HTMLButtonElement>(null);
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  const deletedRef = useRef(false);

  // Rules with Wallet accents and Destination names filled in from the Destination lists.
  const rules = useMemo<SplitRule[]>(() => (rulesQuery.data ?? []).map((rule) => {
    const wallet = rule.walletId ? wallets.data?.find((item) => item.id === rule.walletId) : undefined;
    const beneficiary = rule.beneficiaryId ? beneficiaries.data?.find((item) => item.id === rule.beneficiaryId) : undefined;
    return {
      ...rule,
      accentColor: rule.accentColor ?? wallet?.accentColor ?? null,
      destinationName: rule.destinationName ?? wallet?.name ?? beneficiary?.accountName ?? null,
    };
  }), [rulesQuery.data, wallets.data, beneficiaries.data]);

  const baseline = summary.data?.monthlySalary ?? null;
  const allocation = useMemo(() => computeAllocation(rules, baseline), [rules, baseline]);

  const openCreate = (event: MouseEvent<HTMLElement>) => {
    actionRef.current = event.currentTarget;
    setDialog({ open: true });
  };

  // `/split-rules?destinationId=…` from "Save and Create Split Rule": open once, prefilled (or edit an existing Split Rule).
  // Only an id found in the Customer's own Wallets or Beneficiaries is used; anything else is ignored with a notice.
  const linkedRule = rules.find((rule) => destinationId && (rule.walletId === destinationId || rule.beneficiaryId === destinationId));
  const linkedType = wallets.data?.some((item) => item.id === destinationId) ? "wallet" : beneficiaries.data?.some((item) => item.id === destinationId) ? "beneficiary" : null;
  // A Destination saved a moment ago may not be in a cached list yet: wait for the refresh before saying it's missing.
  const linkReady = rulesQuery.isSuccess && !wallets.isPending && !beneficiaries.isPending
    && Boolean(linkedRule || linkedType || !(wallets.isFetching || beneficiaries.isFetching));
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current || !destinationId || !linkReady) return;
    deepLinked.current = true;
    setDialog(linkedRule
      ? { open: true, rule: linkedRule }
      : linkedType
        ? { open: true, preset: { destinationType: linkedType, destinationId } }
        : { open: false, missingDeepLink: true });
    router.replace("/split-rules", { scroll: false });
  }, [destinationId, linkReady, linkedRule, linkedType, router]);

  const remove = useDeleteSplitRule();

  return (
    <PageContainer>
      <PageHeader
        title="Split Rules"
        breadcrumb
        description="Decide where each Payday goes. Split Rules run in priority order, 1 first."
        action={
          <div className="flex flex-wrap gap-2">
            <Button ref={runTriggerRef} variant="secondary" onClick={() => setRunOpen(true)}>
              <PlayIcon width={16} height={16} /> Run Split Run now
            </Button>
            <Button onClick={openCreate}><PlusIcon width={18} height={18} /> Add Split Rule</Button>
          </div>
        }
      />

      <KycPrompt to="create a Split Rule" />

      {dialog.missingDeepLink && (
        <Banner tone="attention" title="That Destination wasn't found">
          The link pointed to a Wallet or Beneficiary we couldn&apos;t find, so nothing was preselected. Choose Add Split Rule to pick one.
        </Banner>
      )}

      <AllocationCard
        summaryState={summary}
        rulesState={rulesQuery}
        rulesReady={rulesQuery.isSuccess}
        allocation={allocation}
        baseline={baseline}
        currency={currency}
        hasPercentage={rules.some((rule) => rule.method === "percentage")}
        unreadable={rules.filter((rule) => !rule.valueValid).length}
        unknownStatus={rules.filter((rule) => rule.status === "unknown").length}
      />

      <RulesSection
        query={rulesQuery}
        rules={rules}
        baseline={baseline}
        currency={currency}
        headingRef={listHeadingRef}
        onCreate={openCreate}
        onEdit={(rule, target) => { actionRef.current = target; setDialog({ open: true, rule }); }}
        onDelete={(rule, target) => { actionRef.current = target; setDeleting(rule); }}
      />

      <RunHistory poll={!runOpen} />

      <RuleDialog
        open={dialog.open}
        rule={dialog.rule}
        preset={dialog.preset}
        rules={rules}
        wallets={wallets.data ?? []}
        beneficiaries={beneficiaries.data ?? []}
        baseline={baseline}
        currency={currency}
        onEditRule={(rule) => setDialog({ open: true, rule })}
        onOpenChange={(open) => setDialog((state) => (open ? { ...state, open } : { open: false }))}
        returnFocusTo={actionRef}
        headingId={LIST_HEADING_ID}
      />
      <RunNowDialog open={runOpen} onOpenChange={setRunOpen} returnFocusTo={runTriggerRef} />
      <Dialog open={deleting !== null} onOpenChange={(open) => { if (!remove.isPending && !open) { setDeleting(null); remove.reset(); } }}>
        <DialogContent
          title="Delete this Split Rule?"
          description={deleting ? `${deleting.name} will stop taking money from each Payday. Its Destination and past Split Runs stay.` : undefined}
          onCloseAutoFocus={(event) => {
            // After a delete the row is about to go, so its button can't keep focus.
            returnFocus(event, deletedRef.current ? null : actionRef.current, LIST_HEADING_ID);
            deletedRef.current = false;
          }}
          footer={
            <>
              <DialogClose asChild><Button variant="secondary" disabled={remove.isPending}>Cancel</Button></DialogClose>
              <Button
                variant="danger"
                loading={remove.isPending}
                loadingLabel="Deleting Split Rule…"
                onClick={() => deleting && remove.mutate(deleting.id, { onSuccess: () => { deletedRef.current = true; setDeleting(null); toast.show("Split Rule deleted."); }, onError: () => undefined })}
              >
                Delete Split Rule
              </Button>
            </>
          }
        >
          {remove.isError && <Banner tone="danger" role="alert" title="We couldn't delete this Split Rule">{getErrorMessage(remove.error)}</Banner>}
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: "success" | "danger" }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-sm text-fg-secondary">{label}</dt>
      <dd className={cn("text-2xl font-semibold tabular-nums", tone === "success" ? "text-success" : tone === "danger" ? "text-danger" : "text-fg")}>{value}</dd>
    </div>
  );
}

function AllocationCard({ summaryState, rulesState, rulesReady, allocation, baseline, currency, hasPercentage, unreadable, unknownStatus }: {
  summaryState: ReturnType<typeof useSplitRuleSummary>;
  rulesState: ReturnType<typeof useSplitRules>;
  rulesReady: boolean;
  unreadable: number;
  unknownStatus: number;
  allocation: Allocation;
  baseline: number | null;
  currency: string;
  hasPercentage: boolean;
}) {
  const label = baseline ? allocationLabel(allocation, baseline, currency) : "";
  const liveLabel = useDebouncedValue(label);

  if (summaryState.isPending || (rulesState.isPending && !summaryState.isError)) {
    return (
      <Card aria-busy="true" className="flex flex-col gap-4">
        <LoadingLabel>Loading your allocation…</LoadingLabel>
        <div className="grid gap-4 sm:grid-cols-3"><Skeleton className="h-14" /><Skeleton className="h-14" /><Skeleton className="h-14" /></div>
        <Skeleton className="h-4 w-full" />
      </Card>
    );
  }
  if (summaryState.isError) {
    return <ErrorState title="We couldn't load your allocation" error={summaryState.error} onRetry={() => void summaryState.refetch()} retrying={summaryState.isRefetching} />;
  }
  // A failed Split Rules list ends the loading state instead of spinning forever.
  if (rulesState.isError) {
    return <ErrorState title="We couldn't load your allocation" error={rulesState.error} onRetry={() => void rulesState.refetch()} retrying={rulesState.isRefetching} />;
  }

  const data = summaryState.data;
  // Client math once the Split Rules are loaded (so the bar and figures agree), else the summary's own figures.
  const total = rulesReady && allocation.total !== null ? allocation.total : data.totalAllocated;
  const remainder = rulesReady && allocation.remainder !== null ? allocation.remainder : data.remainder;
  const percent = allocation.total === null ? "Not available" : `${Math.floor(allocation.allocatedBasisPoints / 100)}% of salary`;

  return (
    <Card className="flex flex-col gap-5">
      <h2 className="sr-only">Allocation summary</h2>
      <dl className="grid gap-4 sm:grid-cols-3">
        <Figure label="Monthly salary" value={baseline === null ? "Not set" : formatMinorUnits(baseline, currency)} />
        <Figure label="Total allocated" value={total === null ? "Not available" : formatMinorUnits(total, currency)} tone={allocation.overBy > 0 ? "danger" : undefined} />
        <Figure label="Remainder in your Salary Account" value={remainder === null ? "Not available" : formatMinorUnits(remainder, currency)} tone="success" />
      </dl>
      {baseline ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <p className="font-medium text-fg">Allocation progress: {percent}</p>
            <p className="text-(--alloc-remaining-fg)">
              {allocation.overBy > 0 ? overText(allocation, currency) : allocation.remainder !== null && `${formatMinorUnits(allocation.remainder, currency)} unallocated`}
            </p>
          </div>
          <AllocationBar allocation={allocation} baseline={baseline} currency={currency} />
          <p aria-live="polite" className="sr-only">{liveLabel}</p>
          {allocation.segments.length > 0 && (
            <ul aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-fg-secondary">
              {allocation.segments.map((segment) => (
                <li key={segment.id} className="flex items-center gap-1.5">
                  <span className={cn("size-2.5 rounded-(--radius-full)", segmentClass(segment))} />
                  {segment.name}
                </li>
              ))}
              <li className="flex items-center gap-1.5"><span className="size-2.5 rounded-(--radius-full) border border-(--alloc-track-border) bg-(--alloc-track)" />{allocation.total === null ? "Unallocated or not known" : "Unallocated, stays in your Salary Account"}</li>
            </ul>
          )}
        </div>
      ) : (
        <Banner tone="info" title="Add your monthly salary">
          Split Rules are checked against your monthly salary. <Link className="font-semibold underline" href="/setup/income">Add your monthly salary</Link> to see how they divide it.
        </Banner>
      )}
      {allocation.overBy > 0 && (
        <Banner tone="danger" title={`${overText(allocation, currency)}. Reduce a Split Rule to continue.`}>
          Your active Split Rules add up to more than your monthly salary.
        </Banner>
      )}
      {unknownStatus > 0 && (
        <Banner tone="attention" title={unknownStatus === 1 ? "One Split Rule has a status we don't know" : `${unknownStatus} Split Rules have a status we don't know`}>
          {unknownStatus === 1 ? "It" : "They"} may or may not take money on your next Payday, so the bar leaves {unknownStatus === 1 ? "it" : "them"} out and the totals, which are PaySplit&apos;s own figures, can be higher. Choose Pause or Resume below to set {unknownStatus === 1 ? "it" : "each one"}.
        </Banner>
      )}
      {unreadable > 0 && (
        <Banner tone="attention" title={unreadable === 1 ? "One Split Rule has an amount we can't read" : `${unreadable} Split Rules have amounts we can't read`}>
          Totals use PaySplit&apos;s own figures until you edit {unreadable === 1 ? "it" : "them"}. Look for &ldquo;Not available&rdquo; below.
        </Banner>
      )}
      {hasPercentage && <Banner tone="info">{PERCENT_NOTE}</Banner>}
    </Card>
  );
}

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
];

/** A table cell that shows its column name in front when the row is a card. */
function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <td role="cell" className="grid grid-cols-[9rem_minmax(0,1fr)] gap-2 break-words text-fg lg:table-cell lg:px-2 lg:py-3">
      <span aria-hidden="true" className="text-fg-secondary lg:hidden">{label}</span>
      <div className="min-w-0">{children}</div>
    </td>
  );
}

function RulesSection({ query, rules, baseline, currency, headingRef, onCreate, onEdit, onDelete }: {
  query: ReturnType<typeof useSplitRules>;
  rules: SplitRule[];
  baseline: number | null;
  currency: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onCreate: (event: MouseEvent<HTMLElement>) => void;
  onEdit: (rule: SplitRule, target: HTMLElement) => void;
  onDelete: (rule: SplitRule, target: HTMLElement) => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const reorder = useReorderSplitRules();
  const update = useUpdateSplitRule();
  const tableRef = useRef<HTMLTableElement>(null);
  const pendingFocus = useRef<string | null>(null);

  const filtering = status !== "all" || search.trim() !== "";
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rules.filter((rule) =>
      (status === "all" || rule.status === status) &&
      (!needle || `${rule.name} ${rule.destinationName ?? ""}`.toLowerCase().includes(needle)));
  }, [rules, status, search]);

  // An unknown status shows Pause and Resume; once it is known one of them goes, so focus moves to the one that stays.
  const statusFocus = useRef<string | null>(null);
  useEffect(() => {
    const id = statusFocus.current;
    if (!id || rules.some((rule) => rule.id === id && rule.status === "unknown")) return;
    statusFocus.current = null;
    if (document.activeElement && document.activeElement !== document.body) return;
    Array.from(tableRef.current?.querySelectorAll<HTMLButtonElement>("button[data-status-of]") ?? []).find((button) => button.dataset.statusOf === id)?.focus();
  }, [rules]);

  // After a move, keep focus on the moved Split Rule's button (or its opposite at the edge).
  useEffect(() => {
    if (!pendingFocus.current) return;
    const key = pendingFocus.current;
    const buttons = Array.from(tableRef.current?.querySelectorAll<HTMLButtonElement>("button[data-move]") ?? []);
    buttons.find((button) => button.dataset.move === key)?.focus();
    pendingFocus.current = null;
  }, [rules]);

  const move = (index: number, direction: -1 | 1) => {
    if (reorder.isPending) return;
    const to = index + direction;
    if (to < 0 || to >= rules.length) return;
    const moved = rules[index];
    const { order, changes } = reorderPriorities(rules, index, to);
    const atEdge = to === 0 || to === rules.length - 1;
    const sameKey = direction === -1 ? "up" : "down";
    const oppositeKey = direction === -1 ? "down" : "up";
    pendingFocus.current = `${moved.id}:${atEdge ? oppositeKey : sameKey}`;
    const label = moved.name;
    setAnnouncement(`${label} moved to position ${to + 1} of ${rules.length}.`);
    reorder.mutate(
      { order, changes },
      {
        onError: (error) => {
          if (error instanceof ReorderRollbackError) {
            // The server may be half-reordered. Say so, and show the refetched order.
            setAnnouncement(`${label} was not moved, and the old order couldn't be restored.`);
            toast.show("We couldn't restore the old order. Check your Split Rules before the next Payday.", "danger");
            pendingFocus.current = null;
            headingRef.current?.focus();
            return;
          }
          setAnnouncement(`${label} was not moved.`);
          toast.show(`We couldn't change the order. ${getErrorMessage(error)}`, "danger");
        },
      },
    );
  };

  const setRuleStatus = (rule: SplitRule, next: "active" | "paused") => {
    if (next === "active") {
      const { overBy } = computeAllocation(rules.map((item) => (item.id === rule.id ? { ...item, status: next } : item)), baseline);
      if (overBy > 0) {
        toast.show(`We can't resume ${rule.name}. Your active Split Rules would be ${formatMinorUnits(overBy, currency)} over your monthly salary. Reduce or pause another Split Rule first.`, "danger");
        return;
      }
    }
    if (rule.status === "unknown") statusFocus.current = rule.id;
    update.mutate(
      { id: rule.id, dto: { status: next } },
      {
        onSuccess: () => toast.show(next === "paused" ? `${rule.name} paused.` : `${rule.name} resumed.`),
        onError: (error) => toast.show(`We couldn't ${next === "paused" ? "pause" : "resume"} ${rule.name}. ${getErrorMessage(error)}`, "danger"),
      },
    );
  };

  return (
    <section aria-labelledby={LIST_HEADING_ID} className="flex flex-col gap-4 rounded-(--card-radius) border border-(--card-border) bg-(--card-bg) p-4 shadow-(--card-shadow) sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id={LIST_HEADING_ID} ref={headingRef} tabIndex={-1} className="text-lg font-semibold text-fg">All Split Rules</h2>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="split-rule-search">Search Split Rules</label>
          <Input id="split-rule-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" className="h-10 sm:w-52" />
          <div role="group" aria-label="Split Rule status" className="flex items-center gap-1 rounded-(--segmented-radius) bg-(--segmented-bg) p-(--segmented-padding)">
            {FILTERS.map((filter) => (
              <button
                key={filter.value}
                type="button"
                aria-pressed={status === filter.value}
                onClick={() => setStatus(filter.value)}
                className={cn("min-h-9 rounded-(--radius-md) px-3 text-sm font-medium text-(--segmented-item-fg)", status === filter.value && "bg-(--segmented-item-bg-active) text-(--segmented-item-fg-active) shadow-(--segmented-item-shadow-active) focus-visible:shadow-(--focus-ring)")}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <p aria-live="polite" className="sr-only">{announcement}</p>

      {query.isPending ? (
        <div aria-busy="true" className="flex flex-col gap-3">
          <LoadingLabel>Loading Split Rules…</LoadingLabel>
          <Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" />
        </div>
      ) : query.isError ? (
        <ErrorState title="We couldn't load your Split Rules" error={query.error} onRetry={() => void query.refetch()} retrying={query.isRefetching} />
      ) : rules.length === 0 ? (
        <EmptyState icon={SplitIcon} title="No Split Rules yet" action={<Button onClick={onCreate}><PlusIcon width={18} height={18} /> Create Split Rule</Button>}>
          Split Rules decide where your salary goes, in priority order.
        </EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState icon={SplitIcon} title="No matching Split Rules">Try another search or status.</EmptyState>
      ) : (
        <>
          {filtering && <p className="text-sm text-fg-secondary">Show all Split Rules with no search to change their order.</p>}
          {/* One table at every width. Below lg each row is laid out as a card; the roles keep the table meaning that display changes drop. */}
          <table ref={tableRef} role="table" className="block w-full text-sm lg:table">
            <caption className="sr-only">Split Rules in priority order</caption>
            <thead role="rowgroup" className="sr-only lg:not-sr-only lg:table-header-group">
              <tr role="row" className="lg:border-b lg:border-line">
                {["Rule Name", "Destination", "Method", "Date Created", "Allocated This Month", "Action"].map((heading) => (
                  <th key={heading} role="columnheader" scope="col" className="px-2 py-3 text-left font-medium text-fg-secondary first:pl-0 last:pr-0">{heading}</th>
                ))}
              </tr>
            </thead>
            <tbody role="rowgroup" className="block divide-y divide-line lg:table-row-group">
              {visible.map((rule) => {
                const index = rules.indexOf(rule);
                const percentage = rule.method === "percentage";
                return (
                  <tr key={rule.id} role="row" className="grid gap-2 py-4 lg:table-row">
                    <th role="rowheader" scope="row" className="min-w-0 text-left font-normal lg:py-3 lg:pr-2">
                      <span className="flex flex-wrap items-center gap-2">
                        <span aria-hidden="true" className={cn("size-3 shrink-0 rounded-(--radius-full)", rule.status === "active" ? segmentClass(rule) : "border border-line", rule.status === "paused" && "bg-(image:--alloc-paused-pattern)")} />
                        <span className="inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-(--radius-full) bg-sunken px-2 text-xs font-semibold text-fg-secondary tabular-nums">
                          {rule.priorityKnown ? <><span className="sr-only">Priority </span>{rule.priority}</> : <><span aria-hidden="true">—</span><span className="sr-only">Priority unknown</span></>}
                        </span>
                        <h3 className="min-w-0 text-base font-semibold break-words text-fg lg:text-sm">{rule.name}</h3>
                        <StatusBadge domain="rule" value={rule.status} />
                      </span>
                    </th>
                    <Cell label="Destination">{rule.destinationName ?? "Not available"} ({rule.destinationType === "wallet" ? "Wallet" : "Beneficiary"})</Cell>
                    <Cell label="Method">
                      <span className="block">{percentage ? "Percentage" : "Fixed amount"}</span>
                      <span className={cn("block font-semibold tabular-nums", rule.status === "paused" ? "text-fg-muted" : "text-fg")}>
                        {!rule.valueValid ? "Not available" : percentage ? formatBasisPoints(rule.value) : formatMinorUnits(rule.value, currency)}
                      </span>
                      {percentage && rule.valueValid && baseline ? <span className="block text-fg-secondary">about {formatMinorUnits(percentOfMinorUnits(baseline, rule.value), currency)}</span> : null}
                    </Cell>
                    <Cell label="Date Created">{rule.createdAt ? formatDate(rule.createdAt) : "Not available yet"}</Cell>
                    <Cell label="Allocated This Month">
                      <span className="tabular-nums">{rule.allocatedThisMonth === null ? "Not available yet" : formatMinorUnits(rule.allocatedThisMonth, currency)}</span>
                    </Cell>
                    <td role="cell" className="lg:py-3 lg:pl-2">
                      <div className="flex flex-wrap items-center gap-1 lg:flex-nowrap lg:gap-0">
                        {!filtering && (
                          <>
                            <button
                              data-move={`${rule.id}:up`}
                              type="button"
                              aria-label={`Move ${rule.name} up`}
                              title="Move up"
                              disabled={index === 0}
                              aria-disabled={reorder.isPending || undefined}
                              onClick={() => move(index, -1)}
                              className={cn(ICON_BUTTON, "disabled:text-fg-disabled disabled:hover:bg-transparent")}
                            >
                              <ArrowUpIcon width={18} height={18} />
                            </button>
                            <button
                              data-move={`${rule.id}:down`}
                              type="button"
                              aria-label={`Move ${rule.name} down`}
                              title="Move down"
                              disabled={index === rules.length - 1}
                              aria-disabled={reorder.isPending || undefined}
                              onClick={() => move(index, 1)}
                              className={cn(ICON_BUTTON, "disabled:text-fg-disabled disabled:hover:bg-transparent")}
                            >
                              <ArrowDownIcon width={18} height={18} />
                            </button>
                          </>
                        )}
                        {/* Unknown status: both choices, so nothing depends on a guess. */}
                        {(["paused", "active"] as const).filter((next) => next !== rule.status).map((next, position) => {
                          const saving = update.isPending && update.variables?.id === rule.id;
                          const action = next === "paused" ? "Pause" : "Resume";
                          const Icon = next === "paused" ? PauseIcon : PlayIcon;
                          return (
                            <Button key={position} data-status-of={rule.id} variant="ghost" className={ICON_BUTTON} title={action} aria-label={`${action} ${rule.name}`} loading={saving && update.variables?.dto.status === next} disabled={saving && update.variables?.dto.status !== next} onClick={() => setRuleStatus(rule, next)}>
                              <Icon width={18} height={18} />
                            </Button>
                          );
                        })}
                        <button type="button" className={ICON_BUTTON} title="Edit" aria-label={`Edit ${rule.name}`} onClick={(event) => onEdit(rule, event.currentTarget)}>
                          <PencilIcon width={18} height={18} />
                        </button>
                        <button type="button" className={cn(ICON_BUTTON, "hover:text-danger")} title="Delete" aria-label={`Delete ${rule.name}`} onClick={(event) => onDelete(rule, event.currentTarget)}>
                          <TrashIcon width={18} height={18} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
