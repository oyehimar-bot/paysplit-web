import type { ComponentType, SVGProps } from "react";
import { cn } from "@/lib/utils";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CirclePauseIcon,
  CircleXIcon,
  ClockIcon,
  ContrastIcon,
  InfoIcon,
  LockIcon,
  RotateCwIcon,
  SkipForwardIcon,
  SpinnerIcon,
  TriangleAlertIcon,
  UndoIcon,
} from "./icons";

export type Tone = "neutral" | "info" | "pending" | "attention" | "success" | "danger";
export type StatusDomain = "kyc" | "salary-account" | "run" | "rule" | "fund";

type IconType = ComponentType<SVGProps<SVGSVGElement>>;
interface StatusSpec {
  tone: Tone;
  Icon: IconType;
  label: string;
}

/** One mapping, one place. */
const MAP: Record<StatusDomain, Record<string, StatusSpec>> = {
  kyc: {
    not_started: { tone: "neutral", Icon: CircleDashedIcon, label: "Not started" },
    in_progress: { tone: "info", Icon: CircleDotIcon, label: "In progress" },
    pending_review: { tone: "pending", Icon: ClockIcon, label: "Under review" },
    action_required: { tone: "attention", Icon: TriangleAlertIcon, label: "Action required" },
    approved: { tone: "success", Icon: CircleCheckIcon, label: "Approved" },
    rejected: { tone: "danger", Icon: CircleXIcon, label: "Rejected" },
  },
  "salary-account": {
    not_issued: { tone: "neutral", Icon: CircleDashedIcon, label: "Not issued" },
    pending: { tone: "pending", Icon: ClockIcon, label: "Being set up" },
    active: { tone: "success", Icon: CircleCheckIcon, label: "Active" },
    failed: { tone: "danger", Icon: CircleXIcon, label: "Setup failed" },
    closed: { tone: "neutral", Icon: LockIcon, label: "Closed" },
  },
  run: {
    pending: { tone: "pending", Icon: ClockIcon, label: "Pending" },
    processing: { tone: "info", Icon: SpinnerIcon, label: "Processing" },
    success: { tone: "success", Icon: CircleCheckIcon, label: "Successful" },
    successful: { tone: "success", Icon: CircleCheckIcon, label: "Successful" },
    completed: { tone: "success", Icon: CircleCheckIcon, label: "Successful" },
    partially_completed: { tone: "attention", Icon: ContrastIcon, label: "Partially completed" },
    failed: { tone: "danger", Icon: CircleXIcon, label: "Failed" },
    retrying: { tone: "info", Icon: RotateCwIcon, label: "Retrying" },
    skipped: { tone: "neutral", Icon: SkipForwardIcon, label: "Skipped: insufficient funds" },
    reversed: { tone: "neutral", Icon: UndoIcon, label: "Reversed" },
  },
  rule: {
    active: { tone: "success", Icon: CircleCheckIcon, label: "Active" },
    paused: { tone: "neutral", Icon: CirclePauseIcon, label: "Paused" },
    unknown: { tone: "attention", Icon: TriangleAlertIcon, label: "Status unknown" },
  },
  fund: {
    available: { tone: "success", Icon: CircleCheckIcon, label: "Available" },
    unavailable: { tone: "danger", Icon: CircleXIcon, label: "Unavailable" },
    insufficient: { tone: "attention", Icon: TriangleAlertIcon, label: "Insufficient" },
  },
};

const TONE_CLASSES: Record<Tone, { box: string; icon: string }> = {
  neutral: { box: "bg-neutral-bg text-neutral", icon: "text-neutral-icon" },
  info: { box: "bg-info-bg text-info", icon: "text-info-icon" },
  pending: { box: "bg-pending-bg text-pending", icon: "text-pending-icon" },
  attention: { box: "bg-attention-bg text-attention", icon: "text-attention-icon" },
  success: { box: "bg-success-bg text-success", icon: "text-success-icon" },
  danger: { box: "bg-danger-bg text-danger", icon: "text-danger-icon" },
};

function humanize(value: string) {
  const text = value.replace(/[_-]+/g, " ").trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Unknown";
}

/** Unknown values fall back to neutral + the raw value as label, never a crash. */
export function statusSpec(domain: StatusDomain, value: string): StatusSpec {
  return MAP[domain][value.toLowerCase()] ?? { tone: "neutral", Icon: InfoIcon, label: humanize(value) };
}

interface StatusBadgeProps {
  domain: StatusDomain;
  value: string;
  size?: "md" | "lg";
  className?: string;
}

/** Tone + icon + label (SC 1.4.1). `data-status` lets print show it as bordered text. */
export function StatusBadge({ domain, value, size = "md", className }: StatusBadgeProps) {
  const { tone, Icon, label } = statusSpec(domain, value);
  const classes = TONE_CLASSES[tone];
  return (
    <span
      data-status={value}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-(--badge-radius) px-(--badge-padding-x) font-semibold whitespace-nowrap",
        size === "lg" ? "h-8 text-sm" : "h-(--badge-height) text-(length:--badge-font-size)",
        classes.box,
        className,
      )}
    >
      <Icon width={14} height={14} className={classes.icon} />
      {label}
    </span>
  );
}
