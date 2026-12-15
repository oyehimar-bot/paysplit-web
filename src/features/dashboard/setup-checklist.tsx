"use client";

import Link from "next/link";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { ChevronRightIcon, CircleCheckIcon, CircleDashedIcon, XIcon } from "@/components/ui/icons";
import { ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import type { SetupStep, SetupStepKey } from "@/lib/api";
import { useMe } from "@/lib/auth/queries";
import { readSetupDismissed, setSetupDismissed, subscribeToSetupDismissal } from "@/lib/setup-dismissal";
import { useSetupProgress } from "./queries";

/** Where each checklist step is completed. */
export const SETUP_STEP_HREF: Record<SetupStepKey, string> = {
  income: "/setup/income",
  wallet: "/destination",
  beneficiary: "/destination",
  splitRule: "/split-rules",
};

/** Dismissible card at the top of Dashboard; hidden once setup is complete. */
export function SetupChecklist() {
  const progress = useSetupProgress();
  const customerId = useMe().data?.user.id ?? "unknown";
  const dismissed = useSyncExternalStore(subscribeToSetupDismissal, () => readSetupDismissed(customerId), () => false);
  const showRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const pressed = useRef(false);

  const toggle = (value: boolean) => {
    pressed.current = true;
    setSetupDismissed(customerId, value);
  };
  // The pressed button goes away: carry focus to what replaced it.
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    (dismissed ? showRef : titleRef).current?.focus();
  }, [dismissed]);

  if (progress.isSuccess && progress.data.complete) return null;
  if (dismissed) {
    return (
      <div className="flex justify-end">
        <Button ref={showRef} variant="ghost" size="sm" onClick={() => toggle(false)}>
          Show setup checklist
        </Button>
      </div>
    );
  }

  return (
    <section
      aria-labelledby="setup-checklist-title"
      className="flex flex-col gap-4 rounded-(--card-radius) border border-(--card-border) bg-(--card-bg) p-4 shadow-(--card-shadow) sm:p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="setup-checklist-title" ref={titleRef} tabIndex={-1} className="text-lg font-semibold text-fg">
            Complete your account setup
          </h2>
          <p className="text-sm text-fg-secondary">Four steps and your salary splits itself every Payday.</p>
        </div>
        <button
          type="button"
          onClick={() => toggle(true)}
          aria-label="Dismiss setup checklist"
          className="-mt-2 -mr-2 inline-flex size-(--target-touch) shrink-0 items-center justify-center rounded-(--radius-md) text-fg-secondary hover:bg-hover hover:text-fg"
        >
          <XIcon width={20} height={20} />
        </button>
      </div>

      {progress.isPending && (
        <div className="flex flex-col gap-3" aria-busy="true">
          <LoadingLabel>Loading your setup checklist…</LoadingLabel>
          <Skeleton className="h-2 w-full" />
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-14" />
            ))}
          </div>
        </div>
      )}

      {progress.isError && (
        <ErrorState
          title="We couldn't load your setup checklist"
          error={progress.error}
          onRetry={() => progress.refetch()}
          retrying={progress.isRefetching}
        />
      )}

      {progress.isSuccess && (
        <>
          <div className="flex items-center gap-3">
            <div
              role="progressbar"
              aria-label="Setup progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.data.percent}
              className="h-(--progress-height) flex-1 overflow-hidden rounded-(--progress-radius) bg-(--progress-track)"
            >
              <div className="h-full rounded-(--progress-radius) bg-brand" style={{ width: `${progress.data.percent}%` }} />
            </div>
            <span className="text-sm font-semibold text-fg tabular-nums">{progress.data.percent}%</span>
          </div>

          {progress.data.steps.length === 0 ? (
            <p className="text-sm text-fg-secondary">Your checklist steps will appear here shortly.</p>
          ) : (
            <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {progress.data.steps.map((step, index) => (
                <li key={`${step.key}-${index}`}>
                  <StepRow step={step} />
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
}

const rowClass =
  "flex min-h-14 items-center gap-3 rounded-(--radius-md) border border-line px-3 py-2 text-sm text-fg no-underline";

function StepRow({ step }: { step: SetupStep }) {
  const href = SETUP_STEP_HREF[step.key as SetupStepKey] as string | undefined;
  const content = (
    <>
      {step.done ? (
        <CircleCheckIcon width={20} height={20} className="shrink-0 text-success-icon" aria-hidden="true" />
      ) : (
        <CircleDashedIcon width={20} height={20} className="shrink-0 text-fg-muted" aria-hidden="true" />
      )}
      <span className={step.done ? "flex-1 text-fg-secondary" : "flex-1 font-medium"}>
        {step.label}
        <span className="sr-only">{step.done ? ", done" : ", to do"}</span>
      </span>
      <ChevronRightIcon width={16} height={16} aria-hidden="true" className="shrink-0 text-fg-muted" />
    </>
  );
  if (!href) return <div className={rowClass}>{content}</div>;
  return (
    <Link href={href} className={`${rowClass} hover:bg-hover hover:text-fg`}>
      {content}
    </Link>
  );
}
