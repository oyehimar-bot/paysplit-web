import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { CircleAlertIcon, CircleCheckIcon, ClockIcon, InfoIcon } from "./icons";

type Tone = "neutral" | "info" | "pending" | "attention" | "success" | "danger";

// Static class strings so Tailwind can see them.
const TONES: Record<Tone, { box: string; icon: string; Icon: typeof InfoIcon }> = {
  neutral: { box: "bg-neutral-bg border-neutral-border text-neutral", icon: "text-neutral-icon", Icon: InfoIcon },
  info: { box: "bg-info-bg border-info-border text-info", icon: "text-info-icon", Icon: InfoIcon },
  pending: { box: "bg-pending-bg border-pending-border text-pending", icon: "text-pending-icon", Icon: ClockIcon },
  attention: { box: "bg-attention-bg border-attention-border text-attention", icon: "text-attention-icon", Icon: CircleAlertIcon },
  success: { box: "bg-success-bg border-success-border text-success", icon: "text-success-icon", Icon: CircleCheckIcon },
  danger: { box: "bg-danger-bg border-danger-border text-danger", icon: "text-danger-icon", Icon: CircleAlertIcon },
};

interface BannerProps extends Omit<ComponentProps<"div">, "title"> {
  tone?: Tone;
  title?: ReactNode;
  action?: ReactNode;
}

/** Inline alert: tone + icon + text, never colour alone. Pass role="alert" for post-action errors. */
export function Banner({ tone = "info", title, action, children, className, ...props }: BannerProps) {
  const { box, icon, Icon } = TONES[tone];
  return (
    <div
      className={cn(
        // The normal link blue is only 4.4:1 on these tints.
        "[--color-text-link:var(--color-text-link-hover)]",
        "flex gap-3 rounded-(--banner-radius) border-l-(length:--banner-border-left-width) p-(--banner-padding) text-sm",
        box,
        className,
      )}
      {...props}
    >
      <Icon width={20} height={20} className={cn("shrink-0", icon)} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div>{children}</div>}
        {action && <div className="mt-1">{action}</div>}
      </div>
    </div>
  );
}
