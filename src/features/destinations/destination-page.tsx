"use client";

import Link from "next/link";
import { useMemo, useRef, useState, type MouseEvent } from "react";
import { PauseResume } from "@/components/app/pause-resume";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { KycPrompt } from "@/features/kyc/kyc-prompt";
import { useToast } from "@/components/ui/toast";
import { useDisplayCurrency } from "@/features/kyc/use-display-currency";
import { formatDate } from "@/features/dashboard/widget";
import { formatMinorUnits } from "@/lib/money";
import {
  getErrorMessage,
  isApiError,
  type Beneficiary,
  type Wallet,
  type WalletActivity,
} from "@/lib/api";
import { returnFocus } from "@/lib/return-focus";
import { cn } from "@/lib/utils";
import {
  ArrowRightIcon,
  CircleDashedIcon,
  PlusIcon,
  TargetIcon,
  WalletIcon,
} from "@/components/ui/icons";
import { BeneficiaryDialog } from "./beneficiary-dialog";
import { useDeleteBeneficiary, useDeleteWallet, useUpdateBeneficiary, useBeneficiaries, useWalletActivity, useWallets } from "./queries";
import { WalletDialog } from "./wallet-dialog";
import { CategoryIcon, WALLET_TONE } from "./wallet-look";
import { WalletMoveDialog } from "./wallet-move-dialog";

type DestinationView = "wallets" | "beneficiaries";

export function DestinationPage() {
  const [view, setView] = useState<DestinationView>("wallets");
  const [walletDialogOpen, setWalletDialogOpen] = useState(false);
  const [beneficiaryDialogOpen, setBeneficiaryDialogOpen] = useState(false);
  const [editingWallet, setEditingWallet] = useState<Wallet | undefined>();
  const [editingBeneficiary, setEditingBeneficiary] = useState<Beneficiary | undefined>();
  const actionRef = useRef<HTMLElement>(null);

  const openWalletCreate = (event: MouseEvent<HTMLElement>) => {
    actionRef.current = event.currentTarget;
    setEditingWallet(undefined);
    setWalletDialogOpen(true);
  };
  const openBeneficiaryCreate = (event: MouseEvent<HTMLElement>) => {
    actionRef.current = event.currentTarget;
    setEditingBeneficiary(undefined);
    setBeneficiaryDialogOpen(true);
  };

  return (
    <PageContainer>
      <PageHeader
        title="Destinations"
        breadcrumb
        description="Give your salary clear destinations and keep track of every move."
        action={view === "wallets" ? (
          <Button onClick={openWalletCreate}><PlusIcon width={18} height={18} /> Create Wallet</Button>
        ) : (
          <Button onClick={openBeneficiaryCreate}><PlusIcon width={18} height={18} /> Add Beneficiary</Button>
        )}
      />
      <div className="flex w-fit items-center gap-1 rounded-(--segmented-radius) bg-(--segmented-bg) p-(--segmented-padding)" role="group" aria-label="Destination type">
        <button type="button" aria-pressed={view === "wallets"} onClick={() => setView("wallets")} className={cn("rounded-(--radius-md) px-4 py-2 text-sm font-medium text-fg-secondary", view === "wallets" && "bg-(--segmented-item-bg-active) text-(--segmented-item-fg-active) shadow-(--segmented-item-shadow-active) focus-visible:shadow-(--focus-ring)")}>Wallets</button>
        <button type="button" aria-pressed={view === "beneficiaries"} onClick={() => setView("beneficiaries")} className={cn("rounded-(--radius-md) px-4 py-2 text-sm font-medium text-fg-secondary", view === "beneficiaries" && "bg-(--segmented-item-bg-active) text-(--segmented-item-fg-active) shadow-(--segmented-item-shadow-active) focus-visible:shadow-(--focus-ring)")}>Beneficiaries</button>
      </div>

      {view === "wallets" ? (
        <WalletsView
          onCreate={openWalletCreate}
          onEdit={(wallet, target) => { actionRef.current = target; setEditingWallet(wallet); setWalletDialogOpen(true); }}
        />
      ) : (
        <BeneficiariesView
          onCreate={openBeneficiaryCreate}
          onEdit={(beneficiary, target) => { actionRef.current = target; setEditingBeneficiary(beneficiary); setBeneficiaryDialogOpen(true); }}
        />
      )}

      <WalletDialog
        open={walletDialogOpen}
        wallet={editingWallet}
        onOpenChange={(open) => { setWalletDialogOpen(open); if (!open) setEditingWallet(undefined); }}
        returnFocusTo={actionRef}
        headingId="wallet-list-title"
      />
      <BeneficiaryDialog
        open={beneficiaryDialogOpen}
        beneficiary={editingBeneficiary}
        onOpenChange={(open) => { setBeneficiaryDialogOpen(open); if (!open) setEditingBeneficiary(undefined); }}
        returnFocusTo={actionRef}
        headingId="beneficiary-list-title"
      />
    </PageContainer>
  );
}

function WalletsView({ onCreate, onEdit }: {
  onCreate: (event: MouseEvent<HTMLElement>) => void;
  onEdit: (wallet: Wallet, target: HTMLElement) => void;
}) {
  const wallets = useWallets();
  const currency = useDisplayCurrency();
  const listHeadingRef = useRef<HTMLHeadingElement>(null);
  // Hold the id so Move always reads the latest Wallet from the query.
  const [movingId, setMovingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Wallet | null>(null);
  const moveTriggerRef = useRef<HTMLElement>(null);
  const deleteTriggerRef = useRef<HTMLElement>(null);
  const deleteMutation = useDeleteWallet();
  const switchingToMoveRef = useRef(false);
  const deletedRef = useRef(false);
  const toast = useToast();
  const walletNotEmpty = isApiError(deleteMutation.error) && deleteMutation.error.code === "WALLET_NOT_EMPTY";

  if (wallets.isPending) return <WalletGridSkeleton />;
  if (wallets.isError) return <ErrorState title="We couldn't load your Wallets" error={wallets.error} onRetry={() => void wallets.refetch()} retrying={wallets.isRefetching} />;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="wallet-list-title" className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 ref={listHeadingRef} tabIndex={-1} id="wallet-list-title" className="text-lg font-semibold text-fg">Your Wallets</h2>
          <p className="text-sm text-fg-secondary">{wallets.data.length} {wallets.data.length === 1 ? "Wallet" : "Wallets"}</p>
        </div>
        {wallets.data.length === 0 ? (
          <Card><EmptyState icon={WalletIcon} title="No Wallets yet" headingLevel={3}>
            Create a Wallet for a goal like rent, school fees or savings.
          </EmptyState><div className="flex justify-center pb-5"><Button onClick={onCreate}><PlusIcon width={18} height={18} /> Create your first Wallet</Button></div></Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {wallets.data.map((wallet) => (
              <WalletCard key={wallet.id} wallet={wallet} currency={currency} onEdit={(target) => onEdit(wallet, target)} onMove={(target) => { moveTriggerRef.current = target; setMovingId(wallet.id); }} onDelete={(target) => { deleteTriggerRef.current = target; setDeleting(wallet); }} />
            ))}
          </div>
        )}
      </section>
      <WalletActivitySection />
      <WalletMoveDialog
        open={movingId !== null}
        wallet={wallets.data.find((wallet) => wallet.id === movingId) ?? null}
        onOpenChange={(open) => { if (!open) setMovingId(null); }}
        returnFocusTo={moveTriggerRef}
      />
      <Dialog open={deleting !== null} onOpenChange={(open) => { if (!deleteMutation.isPending && !open) { setDeleting(null); deleteMutation.reset(); } }}>
        <DialogContent
          title="Delete this Wallet?"
          description={deleting ? `${deleting.name} and its Split Rule will be deleted. This cannot be undone.` : undefined}
          onCloseAutoFocus={(event) => {
            if (switchingToMoveRef.current) {
              // Focus belongs to the Move dialog that is opening instead.
              switchingToMoveRef.current = false;
              event.preventDefault();
              return;
            }
            // After a delete the card is about to go, so its button can't keep focus.
            returnFocus(event, deletedRef.current ? null : deleteTriggerRef.current, "wallet-list-title");
            deletedRef.current = false;
          }}
          footer={<>
            <DialogClose asChild><Button variant="secondary" disabled={deleteMutation.isPending}>Cancel</Button></DialogClose>
            {walletNotEmpty && deleting ? (
              // Retrying the delete would hit the same 409, so offer the way out instead.
              <Button onClick={() => {
                switchingToMoveRef.current = true;
                moveTriggerRef.current = deleteTriggerRef.current;
                setMovingId(deleting.id);
                setDeleting(null);
                deleteMutation.reset();
              }}>Move money</Button>
            ) : (
              <Button variant="danger" loading={deleteMutation.isPending} loadingLabel="Deleting Wallet…" onClick={() => deleting && deleteMutation.mutate(deleting.id, { onSuccess: () => { deletedRef.current = true; setDeleting(null); toast.show(`${deleting.name} deleted.`); }, onError: () => undefined })}>Delete Wallet</Button>
            )}
          </>}
        >
          {deleteMutation.isError && (
            <Banner tone="danger" role="alert" title={walletNotEmpty ? "Move the Wallet balance first" : "We couldn't delete this Wallet"}>
              {walletNotEmpty ? "This Wallet still holds money. Move the available balance to your Salary Account, then try again." : getErrorMessage(deleteMutation.error)}
            </Banner>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function WalletCard({ wallet, currency, onEdit, onMove, onDelete }: {
  wallet: Wallet;
  currency: string;
  onEdit: (target: HTMLElement) => void;
  onMove: (target: HTMLElement) => void;
  onDelete: (target: HTMLElement) => void;
}) {
  const tone = WALLET_TONE[wallet.accentColor];
  const editRef = useRef<HTMLButtonElement>(null);
  const progress = wallet.progressPercent;
  return (
    <Card className={cn("flex flex-col gap-4 border-transparent", tone.subtle)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-(--radius-md) text-fg-inverse", tone.solid)}><CategoryIcon category={wallet.categoryName} width={23} height={23} /></span>
          <div className="min-w-0"><h3 className="font-semibold break-words text-fg">{wallet.name}</h3><p className="text-sm text-fg-muted">{wallet.categoryName ?? "Wallet"}</p>{wallet.createdAt && <p className="text-xs text-fg-secondary">Created {formatDate(wallet.createdAt)}</p>}</div>
        </div>
        <p className="text-lg font-semibold text-fg tabular-nums">{wallet.balance === null ? "Not available yet" : formatMinorUnits(wallet.balance, currency)}</p>
      </div>
      {wallet.targetAmount !== null ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 text-xs text-fg-secondary"><span>Goal: {formatMinorUnits(wallet.targetAmount, currency)}</span><span className="font-semibold tabular-nums">{progress === null ? "Progress not available yet" : `${progress}%`}</span></div>
          {progress !== null && (
            <div
              role="progressbar"
              aria-label={`${wallet.name} goal progress`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              aria-valuetext={`${wallet.balance === null ? "Balance not available yet" : formatMinorUnits(wallet.balance, currency)} of ${formatMinorUnits(wallet.targetAmount, currency)} (${progress}%)`}
              className="relative h-4 rounded-(--radius-full) bg-(--progress-track)"
            >
              {/* Figma's bar: black with slanted stripes and a round silver knob at the end. */}
              <div className="progress-stripes h-full min-w-4 rounded-(--radius-full)" style={{ width: `${progress}%` }} />
              <span className="progress-knob absolute top-1/2 size-5 -translate-y-1/2 rounded-(--radius-full)" style={{ left: `calc((100% - 1.25rem) * ${progress / 100})` }} />
            </div>
          )}
        </div>
      ) : <p className="flex min-h-8 items-center gap-2 text-xs text-fg-secondary"><TargetIcon width={16} height={16} /> No goal set</p>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--color-border-subtle) pt-3">
        <Link href={`/wallets/${encodeURIComponent(wallet.id)}`} className="inline-flex min-h-(--target-touch) items-center gap-1 text-sm font-semibold text-(--color-text-link-hover)">View Wallet <ArrowRightIcon width={16} height={16} /></Link>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="ghost" aria-label={`Edit ${wallet.name}`} ref={editRef} onClick={() => editRef.current && onEdit(editRef.current)}>Edit</Button>
          <Button size="sm" variant="ghost" aria-label={`Move money from ${wallet.name}`} onClick={(event) => onMove(event.currentTarget)}>Move</Button>
          <Button size="sm" variant="ghost" aria-label={`Delete ${wallet.name}`} onClick={(event) => onDelete(event.currentTarget)}>Delete</Button>
        </div>
      </div>
    </Card>
  );
}

const DIRECTIONS = [
  { value: "all", label: "All" },
  { value: "in", label: "Money in" },
  { value: "out", label: "Money out" },
] as const;

function WalletActivitySection() {
  const [direction, setDirection] = useState<"all" | "in" | "out">("all");
  const [search, setSearch] = useState("");
  const currency = useDisplayCurrency();
  const activity = useWalletActivity(direction);
  const rows = useMemo(() => activity.data?.filter((item) => !search || `${item.reference ?? ""} ${item.destination ?? ""} ${item.categoryName ?? ""}`.toLowerCase().includes(search.toLowerCase())) ?? [], [activity.data, search]);
  return (
    <section aria-labelledby="wallet-activity-title" className="flex flex-col gap-4 rounded-(--card-radius) border border-(--card-border) bg-(--card-bg) p-4 shadow-(--card-shadow) sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h2 id="wallet-activity-title" className="text-lg font-semibold text-fg">All Wallet Activity</h2>
        <div className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="wallet-activity-search">Search wallet activity</label>
          <Input id="wallet-activity-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" className="sm:w-52" />
          <Segmented label="Activity type" value={direction} options={DIRECTIONS} onChange={setDirection} />
        </div>
      </div>
      {activity.isPending ? <ActivitySkeleton /> : activity.isError ? <ErrorState title="We couldn't load Wallet activity" error={activity.error} onRetry={() => void activity.refetch()} retrying={activity.isRefetching} /> : rows.length === 0 ? (
        <EmptyState icon={CircleDashedIcon} title={search ? "No matching activity" : "No Wallet activity yet"}>
          {search ? "Try another search." : "When salary is allocated or money moves back, it will appear here."}
        </EmptyState>
      ) : <ActivityRows rows={rows} currency={currency} />}
    </section>
  );
}

export function ActivityRows({ rows, currency }: { rows: WalletActivity[]; currency: string }) {
  return (
    <div>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="border-b border-line text-xs text-fg-muted"><tr><th className="px-3 py-3 font-medium">Reference</th><th className="px-3 py-3 font-medium">Destination</th><th className="px-3 py-3 font-medium">Category</th><th className="px-3 py-3 font-medium">Date</th><th className="px-3 py-3 font-medium">Status</th><th className="px-3 py-3 text-right font-medium">Amount</th></tr></thead>
          <tbody className="divide-y divide-line">{rows.map((row) => <tr key={row.id}><td className="px-3 py-3 font-medium text-fg">{row.reference ?? "—"}</td><td className="px-3 py-3">{row.destination ?? "Wallet activity"}</td><td className="px-3 py-3">{row.categoryName ?? "—"}</td><td className="px-3 py-3">{formatDate(row.date) ?? "—"}</td><td className="px-3 py-3"><StatusBadge domain="run" value={row.status ?? "unknown"} /></td><td className="px-3 py-3 text-right font-semibold tabular-nums">{row.amount === null ? "Not available yet" : `${row.direction === "in" ? "+" : row.direction === "out" ? "−" : ""}${formatMinorUnits(Math.abs(row.amount), currency)}`}</td></tr>)}</tbody>
        </table>
      </div>
      <ul className="flex flex-col divide-y divide-line md:hidden">{rows.map((row) => <li key={row.id} className="flex flex-col gap-2 py-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><p className="font-medium break-words text-fg">{row.destination ?? "Wallet activity"}</p><p className="text-xs text-fg-secondary">{row.reference ?? "No reference"} · {formatDate(row.date) ?? "Date unavailable"}</p></div><p className="shrink-0 text-right font-semibold tabular-nums">{row.amount === null ? "—" : `${row.direction === "in" ? "+" : row.direction === "out" ? "−" : ""}${formatMinorUnits(Math.abs(row.amount), currency)}`}</p></div><div className="flex items-center justify-between"><span className="text-xs text-fg-muted">{row.categoryName ?? "—"}</span><StatusBadge domain="run" value={row.status ?? "unknown"} /></div></li>)}</ul>
    </div>
  );
}

function BeneficiariesView({ onCreate, onEdit }: { onCreate: (event: MouseEvent<HTMLElement>) => void; onEdit: (beneficiary: Beneficiary, target: HTMLElement) => void }) {
  const [status, setStatus] = useState<"all" | "active" | "paused">("all");
  const [search, setSearch] = useState("");
  const beneficiaries = useBeneficiaries(status);
  const update = useUpdateBeneficiary();
  const deleteMutation = useDeleteBeneficiary();
  const [deleting, setDeleting] = useState<Beneficiary | null>(null);
  const [deleteTrigger, setDeleteTrigger] = useState<HTMLElement | null>(null);
  const deletedRef = useRef(false);
  const toast = useToast();
  const rows = useMemo(() => beneficiaries.data?.filter((item) => !search || `${item.accountName} ${item.bankName ?? ""} ${item.maskedAccountNumber} ${item.categoryName ?? ""}`.toLowerCase().includes(search.toLowerCase())) ?? [], [beneficiaries.data, search]);

  if (beneficiaries.isPending) return <BeneficiaryGridSkeleton />;
  if (beneficiaries.isError) return <ErrorState title="We couldn't load Beneficiaries" error={beneficiaries.error} onRetry={() => void beneficiaries.refetch()} retrying={beneficiaries.isRefetching} />;

  return (
    <div className="flex flex-col gap-5">
      <KycPrompt to="add a Beneficiary" />
      <section aria-labelledby="beneficiary-list-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="beneficiary-list-title" tabIndex={-1} className="text-lg font-semibold text-fg">Your Beneficiaries</h2>
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="beneficiary-search">Search Beneficiaries</label>
            <Input id="beneficiary-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search" className="h-10 sm:w-52" />
            <select aria-label="Beneficiary status" value={status} onChange={(event) => setStatus(event.target.value as typeof status)} className="h-10 rounded-(--input-radius) border border-(--input-border) bg-(--input-bg) px-3 text-sm"><option value="all">All</option><option value="active">Active</option><option value="paused">Paused</option></select>
          </div>
        </div>
        {rows.length === 0 ? (
          <Card><EmptyState icon={CircleDashedIcon} title={search ? "No matching Beneficiaries" : "No Beneficiaries yet"}>
            {search ? "Try a different name, bank or last four digits." : "Add a Nigerian bank account so you can direct part of your salary to someone."}
          </EmptyState>{!search && <div className="flex justify-center pb-5"><Button onClick={onCreate}><PlusIcon width={18} height={18} /> Add your first Beneficiary</Button></div>}</Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {rows.map((beneficiary) => (
              <BeneficiaryCard
                key={beneficiary.id}
                beneficiary={beneficiary}
                onEdit={(target) => onEdit(beneficiary, target)}
                onSetStatus={(next) => update.mutate({ id: beneficiary.id, status: next }, { onSuccess: () => toast.show(`${beneficiary.accountName} ${next === "paused" ? "paused" : "resumed"}.`) })}
                onDelete={(target) => { setDeleteTrigger(target); setDeleting(beneficiary); }}
                saving={update.isPending && update.variables?.id === beneficiary.id ? (update.variables.status ?? null) : null}
              />
            ))}
          </div>
        )}
        {update.isError && <Banner tone="danger" role="alert" title="We couldn't update this Beneficiary">{getErrorMessage(update.error)}</Banner>}
      </section>
      <Dialog open={deleting !== null} onOpenChange={(open) => { if (!deleteMutation.isPending && !open) { setDeleting(null); deleteMutation.reset(); } }}>
        <DialogContent
          title="Delete Beneficiary?"
          description={deleting ? `${deleting.accountName} and its Split Rule will be deleted.` : undefined}
          onCloseAutoFocus={(event) => {
            returnFocus(event, deletedRef.current ? null : deleteTrigger, "beneficiary-list-title");
            deletedRef.current = false;
          }}
          footer={<><DialogClose asChild><Button variant="secondary" disabled={deleteMutation.isPending}>Cancel</Button></DialogClose><Button variant="danger" loading={deleteMutation.isPending} loadingLabel="Deleting Beneficiary…" onClick={() => deleting && deleteMutation.mutate(deleting.id, { onSuccess: () => { deletedRef.current = true; setDeleting(null); toast.show(`${deleting.accountName} deleted.`); }, onError: () => undefined })}>Delete Beneficiary</Button></>}
        >
          {deleteMutation.isError && <Banner tone="danger" role="alert" title="We couldn't delete this Beneficiary">{getErrorMessage(deleteMutation.error)}</Banner>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BeneficiaryCard({ beneficiary, onEdit, onSetStatus, onDelete, saving }: { beneficiary: Beneficiary; onEdit: (target: HTMLElement) => void; onSetStatus: (next: "active" | "paused") => void; onDelete: (target: HTMLElement) => void; saving: "active" | "paused" | null }) {
  const editRef = useRef<HTMLButtonElement>(null);
  return (
    <Card className="flex flex-col gap-4 border-(--color-border-default) bg-(--color-beneficiary-subtle)">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-(--radius-full) bg-sunken text-fg-secondary"><span className="text-lg font-semibold">{beneficiary.accountName.charAt(0).toUpperCase()}</span></span>
          <div className="min-w-0"><h3 className="font-semibold break-words text-fg">{beneficiary.accountName}</h3><p className="text-sm break-words text-fg-muted">{beneficiary.bankName ?? "Nigerian bank"}</p></div>
        </div>
        <StatusBadge domain="rule" value={beneficiary.status} />
      </div>
      <div className="flex flex-col gap-1 border-t border-line pt-3 text-sm"><p className="font-medium text-fg tabular-nums">{accountEnding(beneficiary.maskedAccountNumber)}</p><p className="text-fg-muted">{beneficiary.categoryName ?? "Category not available"}{beneficiary.narration ? ` · ${beneficiary.narration}` : ""}</p></div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <Link href={`/beneficiaries/${encodeURIComponent(beneficiary.id)}`} className="inline-flex min-h-(--target-touch) items-center gap-1 text-sm font-semibold text-(--color-text-link-hover)">View history <ArrowRightIcon width={16} height={16} /></Link>
        <div className="flex flex-wrap gap-1"><Button size="sm" variant="ghost" aria-label={`Edit ${beneficiary.accountName}`} ref={editRef} onClick={() => editRef.current && onEdit(editRef.current)}>Edit</Button><PauseResume name={beneficiary.accountName} status={beneficiary.status} saving={saving} onSet={onSetStatus} /><Button size="sm" variant="ghost" aria-label={`Delete ${beneficiary.accountName}`} onClick={(event) => onDelete(event.currentTarget)}>Delete</Button></div>
      </div>
    </Card>
  );
}

function WalletGridSkeleton() {
  return <section aria-busy="true" className="flex flex-col gap-4"><LoadingLabel>Loading Wallets…</LoadingLabel><div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((item) => <Card key={item} className="flex flex-col gap-4"><Skeleton className="h-12 w-full" /><Skeleton className="h-16 w-full" /><Skeleton className="h-10 w-full" /></Card>)}</div><ActivitySkeleton /></section>;
}
function BeneficiaryGridSkeleton() {
  return <section aria-busy="true" className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"><LoadingLabel>Loading Beneficiaries…</LoadingLabel>{[0, 1, 2].map((item) => <Card key={item} className="flex flex-col gap-4"><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-10 w-full" /></Card>)}</section>;
}
function ActivitySkeleton() {
  return <Card aria-busy="true" className="flex flex-col gap-3"><LoadingLabel>Loading activity…</LoadingLabel><Skeleton className="h-9 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></Card>;
}

/** Never show "Account ending ••••" when no digits are known. */
export function accountEnding(masked: string | null | undefined): string {
  const lastFour = /(\d{4})\D*$/.exec(masked ?? "")?.[1];
  return lastFour ? `Account ending ${lastFour}` : "Account number hidden";
}
