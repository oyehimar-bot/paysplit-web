"use client";

import Link from "next/link";
import { ChevronRightIcon, WalletIcon } from "@/components/ui/icons";
import { EmptyState, ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { useWallets } from "@/features/destinations/queries";
import { CategoryIcon, WALLET_TONE } from "@/features/destinations/wallet-look";
import { Money } from "@/lib/hide-amounts";
import { cn } from "@/lib/utils";
import { formatAmount, Widget } from "./widget";

const SHOWN = 5;

/** Figma's small Wallets list. Same query as Destinations, so both always agree. */
export function WalletsPanel({ currency }: { currency: string }) {
  const wallets = useWallets();
  const all = wallets.data ?? [];

  return (
    <Widget
      title="Wallets"
      action={
        all.length > 0 ? (
          <Link href="/destination" className="inline-flex min-h-(--target-touch) items-center gap-1 text-sm font-medium">
            {all.length > SHOWN ? `View all ${all.length} Wallets` : "View Wallets"}
            <ChevronRightIcon width={14} height={14} />
          </Link>
        ) : undefined
      }
    >
      {wallets.isPending && (
        <div aria-busy="true" className="flex flex-col gap-2">
          <LoadingLabel>Loading your Wallets…</LoadingLabel>
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      )}
      {wallets.isError && (
        <ErrorState title="We couldn't load your Wallets" error={wallets.error} onRetry={() => wallets.refetch()} retrying={wallets.isRefetching} />
      )}
      {wallets.isSuccess && all.length === 0 && (
        <EmptyState icon={WalletIcon} title="No Wallets yet">Create a Wallet for a goal like rent, school fees or savings.</EmptyState>
      )}
      {all.length > 0 && (
        <ul className="flex flex-col gap-2">
          {all.slice(0, SHOWN).map((wallet) => {
            const tone = WALLET_TONE[wallet.accentColor];
            return (
              <li key={wallet.id}>
                <Link
                  href={`/wallets/${encodeURIComponent(wallet.id)}`}
                  className={cn("flex flex-wrap items-center gap-3 rounded-(--radius-md) p-3 text-fg no-underline hover:text-fg hover:underline", tone.subtle)}
                >
                  <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-(--radius-sm) text-fg-inverse", tone.solid)}>
                    <CategoryIcon category={wallet.categoryName} width={18} height={18} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="text-sm font-semibold break-words">{wallet.name}</span>
                    {wallet.categoryName && <span className="text-xs text-fg-secondary">{wallet.categoryName}</span>}
                  </span>
                  <span className="text-sm font-semibold tabular-nums"><Money>{formatAmount(wallet.balance, currency)}</Money></span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Widget>
  );
}
