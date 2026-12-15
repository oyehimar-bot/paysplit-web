"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { Banner } from "@/components/ui/banner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CheckIcon, CircleCheckIcon, ClockIcon } from "@/components/ui/icons";
import { ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { KYC_STEPS, reasonCopy, type KycCountry, type KycStatus, type KycStep } from "@/lib/api";
import { cn } from "@/lib/utils";
import { IdentityStep } from "./identity-step";
import { LivenessStep } from "./liveness-step";
import { ProfileStep } from "./profile-step";
import { useKycCountries, useKycStatus, useSalaryAccount } from "./queries";

const STEP_META: Record<KycStep, { label: string; title: string; description: string }> = {
  profile: { label: "Your details", title: "Your country and mobile number", description: "We use your country to pick the right ID check." },
  identity: { label: "ID check", title: "Verify your ID", description: "We check your ID with the issuer. The name must match your PaySplit account." },
  liveness: { label: "Selfie", title: "Take a quick selfie", description: "We match your face to your ID to make sure it's really you." },
};

/** /kyc: 3-step stepper that resumes from GET /kyc/status (currentStep). */
export function KycFlow() {
  const status = useKycStatus();
  const countries = useKycCountries();
  const hasData = status.data !== undefined && countries.data !== undefined;
  const retrying = status.isRefetching || countries.isRefetching;
  const retry = () => {
    if (status.isError) void status.refetch();
    if (countries.isError) void countries.refetch();
  };

  return (
    <PageContainer narrow>
      <PageHeader title="Verify your identity" description="We need this before we can open your Salary Account." />
      {(status.isPending || countries.isPending) && !status.isError && !countries.isError && (
        <Card aria-busy="true" className="flex flex-col gap-4">
          <LoadingLabel>Loading your verification progress…</LoadingLabel>
          <Skeleton className="h-8 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </Card>
      )}
      {/* Only a first load that fails replaces the stepper; a failed background
          refetch keeps the Customer's step and selfie. */}
      {hasData ? (
        <>
          {(status.isError || countries.isError) && (
            <Banner
              tone="attention"
              title="We couldn't refresh your verification progress"
              action={
                <Button variant="secondary" size="sm" onClick={retry} loading={retrying} loadingLabel="Retrying…">
                  Retry
                </Button>
              }
            >
              You can carry on with this step.
            </Banner>
          )}
          <KycStepper status={status.data} countries={countries.data} />
        </>
      ) : (
        (status.isError || countries.isError) && (
          <ErrorState
            title="We couldn't load your verification progress"
            error={status.error ?? countries.error}
            onRetry={retry}
            retrying={retrying}
          />
        )
      )}
    </PageContainer>
  );
}

/** What happens after approval, from the Salary Account's own status. */
function ApprovedNote() {
  const account = useSalaryAccount();
  switch (account.data?.status) {
    case "active":
      return "You're verified and your Salary Account is open. Its account number is on your Dashboard.";
    case "pending":
    case "not_issued":
      return "You're verified. We're opening your Salary Account now; its account number appears on your Dashboard once it's ready.";
    default:
      return "You're verified. Your Dashboard shows the status of your Salary Account.";
  }
}

type View = KycStep | "approved" | "review";

function initialView(status: KycStatus): View {
  if (status.status === "approved") return "approved";
  if (status.status === "pending_review") return "review";
  return status.currentStep ?? "profile";
}

function KycStepper({ status, countries }: { status: KycStatus; countries: KycCountry[] }) {
  const [view, setView] = useState<View>(() => initialView(status));
  const [countryCode, setCountryCode] = useState(status.countryCode);
  const country = countries.find((c) => c.code === countryCode) ?? null;
  // Identity needs the region; without a saved country, go back to step 1.
  const current: View = view === "identity" && !country ? "profile" : view;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);

  useEffect(() => {
    // Move focus to the new step's heading so keyboard and screen reader users land in the right place.
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [current]);

  if (current === "approved") {
    return (
      <Card className="flex flex-col items-center gap-3 text-center">
        <span className="flex size-16 items-center justify-center rounded-(--radius-full) bg-success-bg text-success-icon">
          <CircleCheckIcon width={32} height={32} aria-hidden="true" />
        </span>
        <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-fg">
          Identity approved
        </h2>
        <p role="status" className="max-w-md text-sm text-fg-secondary">
          <ApprovedNote />
        </p>
        <Link href="/dashboard" className={buttonVariants({ className: "mt-2" })}>
          Go to Dashboard
        </Link>
      </Card>
    );
  }

  if (current === "review") {
    return (
      <Card className="flex flex-col items-center gap-3 text-center">
        <span className="flex size-16 items-center justify-center rounded-(--radius-full) bg-pending-bg text-pending-icon">
          <ClockIcon width={32} height={32} aria-hidden="true" />
        </span>
        <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-fg">
          We&apos;re reviewing your identity
        </h2>
        <p className="max-w-md text-sm text-fg-secondary">There&apos;s nothing else to do. We&apos;ll notify you as soon as it&apos;s approved.</p>
        <Link href="/dashboard" className={buttonVariants({ variant: "secondary", className: "mt-2" })}>
          Back to Dashboard
        </Link>
      </Card>
    );
  }

  const meta = STEP_META[current];
  const index = KYC_STEPS.indexOf(current);

  return (
    <div className="flex flex-col gap-6">
      <StepIndicator current={index} />
      {status.status === "rejected" && view === initialView(status) && (
        <Banner tone="danger" title="Your last attempt wasn't approved">
          {reasonCopy(status.reason) ?? "Check your details and try again."}
        </Banner>
      )}
      {status.status === "action_required" && view === initialView(status) && (
        <Banner tone="attention" title="We need a little more from you">
          {reasonCopy(status.reason) ?? "Finish the step below to continue."}
        </Banner>
      )}
      <Card className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-fg-brand">
            Step {index + 1} of {KYC_STEPS.length}
          </p>
          <h2 ref={headingRef} tabIndex={-1} className="text-xl font-semibold text-fg">
            {meta.title}
          </h2>
          <p className="text-sm text-fg-secondary">{meta.description}</p>
        </div>
        {current === "profile" && (
          <ProfileStep
            countries={countries}
            initial={{ countryCode, phoneNumber: status.phoneNumber }}
            onDone={(chosen) => {
              setCountryCode(chosen.code);
              setView("identity");
            }}
          />
        )}
        {current === "identity" && country && (
          <>
            <IdentityStep key={country.code} country={country} check={status.identity} onDone={() => setView("liveness")} />
            <button type="button" className="min-h-6 self-start text-sm font-medium text-link underline" onClick={() => setView("profile")}>
              Change country ({country.name})
            </button>
          </>
        )}
        {current === "liveness" && (
          <LivenessStep check={status.liveness} onApproved={() => setView("approved")} onReview={() => setView("review")} onBackToIdentity={() => setView("identity")} />
        )}
      </Card>
    </div>
  );
}

function StepIndicator({ current }: { current: number }) {
  return (
    <ol aria-label="Verification steps" className="flex gap-2">
      {KYC_STEPS.map((step, i) => {
        const done = i < current;
        const active = i === current;
        return (
          <li key={step} aria-current={active ? "step" : undefined} className="flex flex-1 flex-col gap-2">
            <span aria-hidden="true" className={cn("h-1 rounded-(--radius-full)", done || active ? "bg-brand" : "bg-(--progress-track)")} />
            <span className={cn("flex items-center gap-1.5 text-xs sm:text-sm", active ? "font-semibold text-fg" : "text-fg-secondary")}>
              {done && <CheckIcon width={14} height={14} aria-hidden="true" className="text-success-icon" />}
              {STEP_META[step].label}
              {done && <span className="sr-only">, completed</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
