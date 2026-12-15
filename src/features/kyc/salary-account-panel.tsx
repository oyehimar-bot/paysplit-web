"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Banner } from "@/components/ui/banner";
import { Button, buttonVariants } from "@/components/ui/button";
import { CopyIcon, ShieldCheckIcon } from "@/components/ui/icons";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";
import { reasonCopy, type SalaryAccount } from "@/lib/api";
import { Money } from "@/lib/hide-amounts";
import { formatMinorUnits } from "@/lib/money";
import { Widget } from "@/features/dashboard/widget";
import { AddIdentityDialog } from "./add-identity-dialog";
import { useSalaryAccount } from "./queries";

export const ADD_BVN_OR_NIN = "add_bvn_or_nin";

/** GET /salary-account: not_issued, pending (polls), active, failed, closed, plus the add_bvn_or_nin recovery. */
export function SalaryAccountPanel({ currency }: { currency: string }) {
  const account = useSalaryAccount();
  const [addIdOpen, setAddIdOpen] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const addIdTrigger = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  return (
    <Widget
      id="salary-account"
      title="Salary Account"
      headingRef={headingRef}
      action={account.isSuccess ? <StatusBadge domain="salary-account" value={account.data.status} /> : undefined}
    >
      {account.isPending && (
        <div aria-busy="true" className="flex flex-col gap-3">
          <LoadingLabel>Loading your Salary Account…</LoadingLabel>
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-4 w-40" />
        </div>
      )}
      {account.isError && (
        <ErrorState
          title="We couldn't load your Salary Account"
          error={account.error}
          onRetry={() => account.refetch()}
          retrying={account.isRefetching}
        />
      )}
      {/* Always mounted so the confirmation after "Add BVN or NIN" is announced. */}
      <p aria-live="polite" className="text-sm text-fg-secondary empty:hidden">
        {announcement}
      </p>
      {account.isSuccess && (
        <>
          {account.data.actionRequired === ADD_BVN_OR_NIN && (
            <Banner
              tone="attention"
              title="Add your BVN or NIN"
              action={
                <Button ref={addIdTrigger} size="sm" onClick={() => setAddIdOpen(true)}>
                  Add BVN or NIN
                </Button>
              }
            >
              Your identity is verified, but our banking partner needs a Nigerian ID number to open your Salary Account.
            </Banner>
          )}
          <AccountBody account={account.data} currency={account.data.currency ?? currency} />
          <AddIdentityDialog
            open={addIdOpen}
            onOpenChange={setAddIdOpen}
            returnFocusTo={addIdTrigger}
            fallbackFocusTo={headingRef}
            onAdded={() => setAnnouncement("Thanks. We're opening your Salary Account.")}
          />
        </>
      )}
    </Widget>
  );
}

function AccountBody({ account, currency }: { account: SalaryAccount; currency: string }) {
  switch (account.status) {
    case "not_issued":
      return (
        <EmptyState
          icon={ShieldCheckIcon}
          title="Verify your identity first"
          action={
            <Link href="/kyc" className={buttonVariants({ size: "sm" })}>
              Verify identity
            </Link>
          }
        >
          Your Salary Account is opened as soon as your identity is approved.
        </EmptyState>
      );
    case "pending":
      return (
        <p className="text-sm text-fg-secondary">
          Your Salary Account is being set up. This usually takes a few minutes; this panel updates on its own.
        </p>
      );
    case "active":
      return <ActiveAccount account={account} currency={currency} />;
    case "failed":
      return account.actionRequired === ADD_BVN_OR_NIN ? null : (
        <Banner tone="danger" title="We couldn't open your Salary Account">
          {reasonCopy(account.reason) ?? "Our banking partner declined the request."} Contact support and we&apos;ll sort it out.
        </Banner>
      );
    case "closed":
      return <p className="text-sm text-fg-secondary">This Salary Account is closed and can no longer receive salary.</p>;
    default:
      return <p className="text-sm text-fg-secondary">{reasonCopy(account.reason) ?? "We'll update this panel as soon as your account status changes."}</p>;
  }
}

function ActiveAccount({ account, currency }: { account: SalaryAccount; currency: string }) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-sm text-fg-secondary">Available balance</p>
        <p className="text-2xl font-semibold text-fg tabular-nums">
          <Money>{account.balance === null ? "Not available yet" : formatMinorUnits(account.balance, currency)}</Money>
        </p>
      </div>
      <dl className="grid gap-3 text-sm">
        <div>
          <dt className="text-fg-secondary">Account number</dt>
          <dd className="flex flex-wrap items-center gap-2">
            {account.accountNumber ? (
              <>
                <span className="text-lg font-semibold tracking-wider text-fg tabular-nums">{account.accountNumber}</span>
                <CopyButton value={account.accountNumber} />
              </>
            ) : (
              <span className="text-fg-muted">Not available yet</span>
            )}
          </dd>
        </div>
        {account.bankName && (
          <div>
            <dt className="text-fg-secondary">Bank</dt>
            <dd className="font-medium text-fg">{account.bankName}</dd>
          </div>
        )}
        {account.accountName && (
          <div>
            <dt className="text-fg-secondary">Account name</dt>
            <dd className="font-medium text-fg">{account.accountName}</dd>
          </div>
        )}
      </dl>
      <p className="text-xs text-fg-secondary">Give these details to your employer so your salary lands here.</p>
    </div>
  );
}

function CopyButton({ value }: { value: string }) {
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Account number copied");
    } catch {
      setMessage("Couldn't copy. Select the number and copy it manually.");
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setMessage(""), 4000);
  };

  return (
    <>
      <Button variant="secondary" size="sm" onClick={copy} aria-label="Copy account number">
        <CopyIcon width={16} height={16} aria-hidden="true" />
        Copy
      </Button>
      <span role="status" className="text-xs text-fg-secondary">
        {message}
      </span>
    </>
  );
}
