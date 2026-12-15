"use client";

import { PageContainer, PageHeader } from "@/components/app/page-header";
import { ErrorState } from "@/components/ui/states";
import { useIncome } from "@/features/dashboard/queries";
import { IncomeForm } from "@/features/setup/income-form";
import { PasswordCard } from "./password-card";
import { PreferencesCard } from "./preferences-card";
import { ProfileCard } from "./profile-card";
import { SettingsCard, SettingsSkeleton } from "./settings-card";

export function SettingsPage() {
  return (
    <PageContainer narrow>
      <PageHeader title="Settings" description="Your profile, salary details, notifications and password." />
      <ProfileCard />
      <IncomeCard />
      <PreferencesCard />
      <PasswordCard />
    </PageContainer>
  );
}

function IncomeCard() {
  const income = useIncome();
  return (
    <SettingsCard title="Salary and Payday" description="Split Runs use these details.">
      {income.isPending ? (
        <SettingsSkeleton label="Loading your salary details…" />
      ) : income.isLoadingError ? (
        <ErrorState title="We couldn't load your salary details" error={income.error} onRetry={() => void income.refetch()} retrying={income.isRefetching} />
      ) : (
        <IncomeForm initial={income.data ?? null} embedded />
      )}
    </SettingsCard>
  );
}
