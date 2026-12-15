"use client";

import { type ReactNode, type Ref, useId } from "react";
import { formatMinorUnits } from "@/lib/money";
import { cn } from "@/lib/utils";

/** Titled dashboard region: one h2 per widget so screen readers can jump between them. */
export function Widget({
  title,
  action,
  children,
  className,
  id,
  headingRef,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
  /** Lets the owner move focus to the heading (it becomes focusable with tabIndex -1). */
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const headingId = useId();
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn(
        "flex min-w-0 scroll-mt-24 flex-col gap-4 rounded-(--card-radius) border border-(--card-border) bg-(--card-bg) p-4 shadow-(--card-shadow) sm:p-6",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={headingId} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="text-lg font-semibold text-fg">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export const NOT_AVAILABLE = "Not available yet";

/** Minor Units → "₦1,250.00"; null stays visibly "Not available yet" rather than a fake ₦0. */
export function formatAmount(minor: number | null, currency: string) {
  return minor === null ? NOT_AVAILABLE : formatMinorUnits(minor, currency);
}

/** Explicit sign so direction is not shown by colour alone: "+₦500.00" / "−₦200.00". */
export function formatSigned(minor: number, currency: string) {
  const text = formatMinorUnits(minor, currency);
  return minor > 0 ? `+${text}` : text;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** "YYYY-MM-DD" calendar dates (Lagos) are formatted as-is; timestamps in the viewer's zone. */
export function formatDate(value: string | null, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  if (!value) return null;
  const date = DATE_ONLY.test(value) ? new Date(`${value}T00:00:00Z`) : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, { ...options, ...(DATE_ONLY.test(value) ? { timeZone: "UTC" } : {}) }).format(date);
}
