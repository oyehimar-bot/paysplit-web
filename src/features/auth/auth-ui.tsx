"use client";

import { createContext, useCallback, useContext, useEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatCountdown } from "./use-countdown";

const HEADING_CLASSES = "text-xl font-semibold text-fg sm:text-2xl";

/** Returns true when the heading for `step` should take focus on mount. */
type ShouldFocusStep = (step: string) => boolean;

const StepFocusContext = createContext<ShouldFocusStep | null>(null);

/**
 * Wraps a multi-step flow. Once the Customer moves past the first step, each
 * new step's heading takes focus so screen readers announce the change.
 * `focusInitial` also focuses the first heading, for flows the Customer was
 * sent into from another page.
 */
export function StepFocusScope({
  initialStep,
  focusInitial = false,
  children,
}: {
  initialStep: string;
  focusInitial?: boolean;
  children: ReactNode;
}) {
  const navigated = useRef(focusInitial);
  const shouldFocus = useCallback<ShouldFocusStep>(
    (step) => {
      if (step !== initialStep) navigated.current = true;
      return navigated.current;
    },
    [initialStep],
  );
  return <StepFocusContext.Provider value={shouldFocus}>{children}</StepFocusContext.Provider>;
}

/** Step heading; focused on mount once the flow has moved past its first step. */
export function StepHeading({ children, step }: { children: ReactNode; step: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  const shouldFocus = useContext(StepFocusContext);
  useEffect(() => {
    if (shouldFocus?.(step)) ref.current?.focus();
  }, [shouldFocus, step]);
  return (
    <h1 ref={ref} tabIndex={-1} className={HEADING_CLASSES}>
      {children}
    </h1>
  );
}

/** Figma modal header: centred mark, title and one-line description. */
export function AuthHeader({ title, step, children }: { title: string; step?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <LogoMark className="mb-3 size-10 text-fg" />
      {step ? <StepHeading step={step}>{title}</StepHeading> : <h1 className={HEADING_CLASSES}>{title}</h1>}
      {children && <p className="text-sm text-fg-secondary">{children}</p>}
    </div>
  );
}

/** Figma modal footer: full-bleed divider, then the primary action and the switch link. */
export function AuthActions({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-(--card-padding) flex flex-col gap-4 border-t border-line px-(--card-padding) pt-5 sm:-mx-(--card-padding-lg) sm:px-(--card-padding-lg)">
      {children}
    </div>
  );
}

export function StepIndicator({ steps, current }: { steps: string[]; current: number }) {
  return (
    <div role="group" aria-label="Signup progress" className="mx-auto flex w-full max-w-48 flex-col items-center gap-2">
      <p className="text-xs font-medium text-fg-muted">
        Step {current + 1} of {steps.length}
      </p>
      <ol className="flex w-full gap-1.5">
        {steps.map((label, index) => (
          <li key={label} aria-current={index === current ? "step" : undefined} className="flex-1">
            <span
              aria-hidden="true"
              className={
                index <= current
                  ? "block h-1 rounded-full bg-brand"
                  : "block h-1 rounded-full bg-sunken outline outline-1 outline-line-strong"
              }
            />
            <span className="sr-only">
              {label}
              {index < current ? " (done)" : ""}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function ResendButton({
  remaining,
  pending,
  onResend,
}: {
  remaining: number;
  pending: boolean;
  onResend: () => void;
}) {
  return (
    <p className="flex flex-wrap items-center justify-center gap-x-1 text-sm text-fg-secondary">
      Didn&apos;t get a code?
      <Button
        variant="ghost"
        size="sm"
        className="px-1 font-medium text-link underline hover:bg-transparent hover:text-link-hover disabled:no-underline"
        onClick={onResend}
        disabled={remaining > 0}
        loading={pending}
        loadingLabel="Sending a new code…"
      >
        {remaining > 0 ? `Resend code in ${formatCountdown(remaining)}` : "Resend code"}
      </Button>
    </p>
  );
}

/**
 * Six-box code entry from Figma. One real input (label, autofill, paste and
 * screen readers all see a single field) sits over six visual boxes.
 */
export function CodeInput({
  value,
  length = 6,
  className,
  ...props
}: Omit<ComponentProps<"input">, "value"> & { value: string; length?: number }) {
  // Show digits only, so a pasted "123 456" or "123-456" fills the boxes.
  const chars = value.replace(/\D/g, "").slice(0, length).split("");
  const active = Math.min(chars.length, length - 1);
  return (
    <div className={cn("group relative mx-auto flex w-fit gap-2 sm:gap-3", className)}>
      {Array.from({ length }, (_, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={cn(
            "flex size-12 items-center justify-center rounded-(--radius-md) border border-(--input-border) bg-(--input-bg) text-xl font-medium text-fg tabular-nums sm:size-14 sm:text-2xl",
            "group-has-[input[aria-invalid=true]]:border-2 group-has-[input[aria-invalid=true]]:border-(--input-border-invalid)",
            index === active && "group-has-[input:focus-visible]:border-2 group-has-[input:focus-visible]:border-(--input-border-focus)",
          )}
        >
          {chars[index] ?? ""}
        </span>
      ))}
      <input
        value={value}
        inputMode="numeric"
        autoComplete="one-time-code"
        className="absolute inset-0 h-full w-full cursor-text rounded-(--radius-md) bg-transparent text-transparent caret-transparent selection:bg-transparent focus-visible:shadow-(--focus-ring)"
        {...props}
      />
    </div>
  );
}
