"use client";

import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { DownloadIcon, PlusIcon } from "@/components/ui/icons";
import { KycPrompt } from "@/features/kyc/kyc-prompt";
import { useDisplayCurrency } from "@/features/kyc/use-display-currency";
import { SalaryAccountPanel } from "@/features/kyc/salary-account-panel";
import { NO_FILTERS } from "@/features/transactions/filters";
import { useStatement } from "@/features/transactions/use-statement";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/api";
import { HideAmountsProvider } from "@/lib/hide-amounts";
import { useMe } from "@/lib/auth/queries";
import { CashFlowChart } from "./cash-flow-chart";
import { RecentActivity } from "./recent-activity";
import { SalaryPartition } from "./salary-partition";
import { SetupChecklist } from "./setup-checklist";
import { SummaryCards } from "./summary-cards";
import { WalletsPanel } from "./wallets-panel";

/** "Good Afternoon" etc. from the local hour, as in the Figma dashboard hero. */
export function greetingFor(hour: number) {
  if (hour < 12) return "Good Morning";
  if (hour < 17) return "Good Afternoon";
  return "Good Evening";
}

export function Dashboard() {
  const me = useMe();
  const currency = useDisplayCurrency();
  const firstName = me.data?.user.firstName;
  const now = new Date();
  const today = new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(now);

  return (
    <div className="flex flex-col">
      <section aria-labelledby="dashboard-title" className="bg-(--hero-bg) bg-(image:--hero-bg-image) text-(--hero-fg)">
        <div className="mx-auto flex w-full max-w-(--layout-content-max) flex-col gap-4 px-4 pt-10 pb-8 sm:flex-row sm:items-end sm:justify-between sm:px-6 lg:px-8 lg:pt-14">
          <div className="flex flex-col gap-1">
            <h1 id="dashboard-title" className="text-2xl font-medium sm:text-3xl">
              {firstName ? `${greetingFor(now.getHours())}, ${firstName}!` : "Dashboard"}
            </h1>
            <p className="text-sm text-(--hero-fg-muted)">{today}</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <ExportButton />
            <Link href="/destination" className={buttonVariants({ size: "md" })}>
              <PlusIcon width={18} height={18} aria-hidden="true" />
              Create Wallet
            </Link>
          </div>
        </div>
      </section>

      <div className="mx-auto flex w-full max-w-(--layout-content-max) flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <KycPrompt />
        <SetupChecklist />
        <HideAmountsProvider>
        <SummaryCards currency={currency} />
        <div className="grid gap-6 lg:grid-cols-3">
          <CashFlowChart currency={currency} />
          <SalaryPartition currency={currency} />
          <RecentActivity currency={currency} />
          <div className="flex min-w-0 flex-col gap-6">
            <WalletsPanel currency={currency} />
            <SalaryAccountPanel currency={currency} />
          </div>
        </div>
        </HideAmountsProvider>
      </div>
    </div>
  );
}

/** Every transaction as CSV, through the same download as the Transactions page. */
function ExportButton() {
  const toast = useToast();
  const statement = useStatement((error) => toast.show(`We couldn't download your statement. ${getErrorMessage(error)}`, "danger"));
  return (
    <Button
      variant="secondary"
      aria-label="Export transactions as CSV"
      loading={statement.isPending}
      loadingLabel="Preparing your statement…"
      onClick={() => statement.download(NO_FILTERS)}
      className="border-(--hero-button-outline) bg-transparent text-(--hero-fg) hover:bg-transparent hover:underline"
    >
      Export <DownloadIcon width={18} height={18} />
    </Button>
  );
}
