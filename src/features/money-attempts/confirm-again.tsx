"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Banner } from "@/components/ui/banner";

/** The explicit "yes, again" before a money request that could be a repeat (ADR-0004). */
export function ConfirmAgain({ checked, onChange, asked, disabled, children }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Above zero: the Customer just tried to send, so focus moves here from the disabled button. */
  asked: number;
  disabled?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (asked > 0) ref.current?.focus();
  }, [asked]);
  return (
    <label htmlFor={id} className="flex min-h-(--target-touch) items-center gap-3 text-sm text-fg">
      <input
        ref={ref}
        id={id}
        type="checkbox"
        className="size-5 shrink-0 accent-(--color-action-primary)"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      {children}
    </label>
  );
}

/** Shown before sending when storage is full or blocked. */
export function CannotRememberNotice({ children }: { children: ReactNode }) {
  return (
    <Banner tone="attention" role="alert" title="This browser can't remember this request">
      Its storage is full or blocked. If you don&apos;t get an answer and then reload or close this page, PaySplit can&apos;t warn you before a second request. {children}
    </Banner>
  );
}
