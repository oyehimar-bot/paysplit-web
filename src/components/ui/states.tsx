"use client";

import type { ComponentType, ReactNode, SVGProps } from "react";
import { getErrorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Banner } from "./banner";
import { Button } from "./button";

/** Skeleton block. Shimmer stops under reduced motion. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "block animate-pulse rounded-(--skeleton-radius) bg-(--skeleton-base) motion-reduce:animate-none",
        className,
      )}
    />
  );
}

/** One visually hidden "Loading …" status for a busy region. */
export function LoadingLabel({ children }: { children: ReactNode }) {
  return (
    <span role="status" className="sr-only">
      {children}
    </span>
  );
}

interface EmptyStateProps {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** Heading level that matches the region. */
  headingLevel?: 2 | 3;
  className?: string;
}

/** Icon in a sunken circle, title, one sentence, one action. */
export function EmptyState({ icon: Icon, title, children, action, headingLevel = 3, className }: EmptyStateProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className={cn("flex flex-col items-center gap-3 p-6 text-center", className)}>
      <span className="flex size-12 items-center justify-center rounded-(--radius-full) bg-sunken text-fg-secondary">
        <Icon width={24} height={24} />
      </span>
      <Heading className="text-lg font-semibold text-fg">{title}</Heading>
      {children && <p className="max-w-[360px] text-sm text-fg-secondary">{children}</p>}
      {action}
    </div>
  );
}

interface ErrorStateProps {
  title: string;
  error: unknown;
  onRetry: () => void;
  retrying?: boolean;
  className?: string;
}

/** Danger banner in place of content: what happened + what to do + Retry. */
export function ErrorState({ title, error, onRetry, retrying, className }: ErrorStateProps) {
  return (
    <Banner
      tone="danger"
      title={title}
      className={className}
      action={
        <Button variant="secondary" size="sm" onClick={onRetry} loading={retrying} loadingLabel="Retrying…">
          Retry
        </Button>
      }
    >
      {getErrorMessage(error)}
    </Banner>
  );
}
