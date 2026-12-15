"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { PauseResume } from "@/components/app/pause-resume";
import { useToast } from "@/components/ui/toast";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { Banner } from "@/components/ui/banner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { useDisplayCurrency } from "@/features/kyc/use-display-currency";
import { getErrorMessage, type Beneficiary } from "@/lib/api";
import { formatMinorUnits } from "@/lib/money";
import { cn } from "@/lib/utils";
import { ArrowLeftRightIcon, CircleDashedIcon } from "@/components/ui/icons";
import { BeneficiaryDialog } from "./beneficiary-dialog";
import { WalletDialog } from "./wallet-dialog";
import { WalletMoveDialog } from "./wallet-move-dialog";
import { ActivityRows } from "./destination-page";
import { useBeneficiary, useBeneficiaryTransactions, useDeleteBeneficiary, useUpdateBeneficiary, useWallet, useWalletTransactions } from "./queries";

export function WalletDetailPage({ id }: { id: string }) {
  const wallet = useWallet(id);
  const activity = useWalletTransactions(id);
  const currency = useDisplayCurrency();
  const [editOpen, setEditOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const editTriggerRef = useRef<HTMLButtonElement>(null);
  const moveTriggerRef = useRef<HTMLButtonElement>(null);

  if (wallet.isPending) return <DetailLoading />;
  if (wallet.isError) return <PageContainer><ErrorState title="We couldn't load this Wallet" error={wallet.error} onRetry={() => void wallet.refetch()} retrying={wallet.isRefetching} /></PageContainer>;
  const item = wallet.data;
  return (
    <PageContainer>
      <PageHeader
        title={item.name}
        description={item.categoryName ?? "Wallet details"}
        action={<div className="flex flex-wrap gap-2"><Button variant="secondary" ref={moveTriggerRef} onClick={() => setMoveOpen(true)}>Move to Salary Account</Button><Button ref={editTriggerRef} onClick={() => setEditOpen(true)}>Edit Wallet</Button></div>}
      />
      <section aria-label="Wallet summary" className="grid gap-4 sm:grid-cols-2">
        <Card className="flex flex-col gap-2"><p className="text-sm text-fg-secondary">Available balance</p><p className="text-2xl font-semibold tabular-nums">{item.balance === null ? "Not available yet" : formatMinorUnits(item.balance, currency)}</p></Card>
        <Card className="flex flex-col gap-2"><p className="text-sm text-fg-secondary">Goal</p>{item.targetAmount === null ? <p className="font-medium">No goal set</p> : <><p className="text-2xl font-semibold tabular-nums">{formatMinorUnits(item.targetAmount, currency)}</p>{item.progressPercent === null ? <p className="text-sm text-fg-secondary">Progress not available yet</p> : <><div role="progressbar" aria-label={`${item.name} goal progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={item.progressPercent} className="h-2 overflow-hidden rounded-(--radius-full) bg-(--progress-track)"><div className="h-full rounded-(--radius-full) bg-(--color-wallet-blue-solid)" style={{ width: `${item.progressPercent}%` }} /></div><p className="text-sm text-fg-secondary">{item.progressPercent}% reached</p></>}</>}</Card>
      </section>
      <section aria-labelledby="wallet-transactions-heading" className="flex flex-col gap-4 rounded-(--card-radius) border border-(--card-border) bg-(--card-bg) p-4 shadow-(--card-shadow) sm:p-6">
        <h2 id="wallet-transactions-heading" className="text-lg font-semibold">Wallet activity</h2>
        {activity.isPending ? <ActivityLoading /> : activity.isError ? <ErrorState title="We couldn't load this Wallet's activity" error={activity.error} onRetry={() => void activity.refetch()} retrying={activity.isRefetching} /> : activity.data.length === 0 ? <EmptyState icon={CircleDashedIcon} title="No activity yet">When money enters or leaves this Wallet, the history will appear here.</EmptyState> : <ActivityRows rows={activity.data} currency={currency} />}
      </section>
      <WalletDialog open={editOpen} wallet={item} onOpenChange={setEditOpen} returnFocusTo={editTriggerRef} />
      <WalletMoveDialog open={moveOpen} wallet={item} onOpenChange={setMoveOpen} returnFocusTo={moveTriggerRef} />
    </PageContainer>
  );
}

export function BeneficiaryDetailPage({ id }: { id: string }) {
  const router = useRouter();
  const beneficiary = useBeneficiary(id);
  const activity = useBeneficiaryTransactions(id);
  const update = useUpdateBeneficiary();
  const toast = useToast();
  const deleteMutation = useDeleteBeneficiary();
  const currency = useDisplayCurrency();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const editTriggerRef = useRef<HTMLButtonElement>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);

  if (beneficiary.isPending) return <DetailLoading />;
  if (beneficiary.isError) return <PageContainer><ErrorState title="We couldn't load this Beneficiary" error={beneficiary.error} onRetry={() => void beneficiary.refetch()} retrying={beneficiary.isRefetching} /></PageContainer>;
  const item = beneficiary.data;
  return (
    <PageContainer>
      <PageHeader
        title={item.accountName}
        description={item.bankName ?? "Beneficiary details"}
        action={<div className="flex flex-wrap gap-2"><Button variant="secondary" ref={editTriggerRef} onClick={() => setEditOpen(true)}>Edit details</Button><PauseResume variant="secondary" size="md" name={item.accountName} status={item.status} saving={update.isPending ? (update.variables.status ?? null) : null} onSet={(next) => update.mutate({ id: item.id, status: next }, { onSuccess: () => toast.show(`${item.accountName} ${next === "paused" ? "paused" : "resumed"}.`) })} /></div>}
      />
      <Card className="flex flex-col gap-4 bg-(--color-beneficiary-subtle)">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-sm text-fg-secondary">Bank account</p><p className="text-lg font-semibold tabular-nums">{item.maskedAccountNumber}</p></div><StatusBadge domain="rule" value={item.status} /></div>
        <div className="grid gap-3 border-t border-line pt-3 sm:grid-cols-2"><div><p className="text-xs text-fg-muted">Category</p><p className="font-medium">{item.categoryName ?? "Not available yet"}</p></div><div><p className="text-xs text-fg-muted">Payment narration</p><p className="font-medium">{item.narration ?? "Not set"}</p></div></div>
      </Card>
      {update.isError && <Banner tone="danger" role="alert" title="We couldn't update this Beneficiary">{getErrorMessage(update.error)}</Banner>}
      <Button variant="danger" className="self-start" ref={deleteTriggerRef} onClick={() => setDeleteOpen(true)}>Delete Beneficiary</Button>
      <section aria-labelledby="beneficiary-transactions-heading" className="flex flex-col gap-4 rounded-(--card-radius) border border-(--card-border) bg-(--card-bg) p-4 shadow-(--card-shadow) sm:p-6">
        <h2 id="beneficiary-transactions-heading" className="text-lg font-semibold">Transfer history</h2>
        {activity.isPending ? <ActivityLoading /> : activity.isError ? <ErrorState title="We couldn't load transfer history" error={activity.error} onRetry={() => void activity.refetch()} retrying={activity.isRefetching} /> : activity.data.length === 0 ? <EmptyState icon={CircleDashedIcon} title="No transfers yet">Your transfers to this Beneficiary will appear here.</EmptyState> : <ActivityRows rows={activity.data} currency={currency} />}
      </section>
      <Link href="/destination" className={cn(buttonVariants({ variant: "secondary", className: "self-start" }))}><ArrowLeftRightIcon width={18} height={18} /> Back to Destinations</Link>
      <BeneficiaryEditDialog open={editOpen} beneficiary={item} onOpenChange={setEditOpen} returnFocusTo={editTriggerRef} />
      <Dialog open={deleteOpen} onOpenChange={(open) => { if (!deleteMutation.isPending && !open) { setDeleteOpen(false); deleteMutation.reset(); } }}>
        <DialogContent
          title="Delete Beneficiary?"
          description={`${item.accountName} and its Split Rule will be deleted.`}
          onCloseAutoFocus={(event) => {
            if (deleteTriggerRef.current?.isConnected) { event.preventDefault(); deleteTriggerRef.current.focus(); }
          }}
          footer={<><DialogClose asChild><Button variant="secondary" disabled={deleteMutation.isPending}>Cancel</Button></DialogClose><Button variant="danger" loading={deleteMutation.isPending} loadingLabel="Deleting Beneficiary…" onClick={() => deleteMutation.mutate(item.id, { onSuccess: () => { toast.show(`${item.accountName} deleted.`); router.replace("/destination"); }, onError: () => undefined })}>Delete Beneficiary</Button></>}
        >
          {deleteMutation.isError && <Banner tone="danger" role="alert" title="We couldn't delete this Beneficiary">{getErrorMessage(deleteMutation.error)}</Banner>}
        </DialogContent>
      </Dialog>
    </PageContainer>
  );
}

function BeneficiaryEditDialog({ beneficiary, open, onOpenChange, returnFocusTo }: { beneficiary: Beneficiary; open: boolean; onOpenChange: (open: boolean) => void; returnFocusTo: React.RefObject<HTMLElement | null> }) {
  return <BeneficiaryDialog beneficiary={beneficiary} open={open} onOpenChange={onOpenChange} returnFocusTo={returnFocusTo} />;
}

function DetailLoading() {
  return <PageContainer><LoadingLabel>Loading destination details…</LoadingLabel><Skeleton className="h-10 w-2/3" /><div className="grid gap-4 sm:grid-cols-2"><Skeleton className="h-36" /><Skeleton className="h-36" /></div><ActivityLoading /></PageContainer>;
}

function ActivityLoading() {
  return <div aria-busy="true" className="flex flex-col gap-3"><LoadingLabel>Loading transactions…</LoadingLabel><Skeleton className="h-10 w-full" /><Skeleton className="h-12 w-full" /><Skeleton className="h-12 w-full" /></div>;
}
