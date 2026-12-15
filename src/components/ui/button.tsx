import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps, MouseEvent } from "react";
import { cn } from "@/lib/utils";
import { SpinnerIcon } from "./icons";

export const buttonVariants = cva(
  [
    "relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap",
    "rounded-(--button-radius) px-(--button-padding-x) font-semibold",
    "transition-colors duration-(--duration-fast) ease-(--ease-standard)",
    "disabled:cursor-not-allowed aria-busy:cursor-progress",
    // A loading button stays focusable (aria-disabled, not disabled) so keyboard
    // focus isn't dropped to <body> mid-submit.
  ],
  {
    variants: {
      variant: {
        primary:
          "bg-(--button-primary-bg) text-(--button-primary-fg) hover:bg-(--button-primary-bg-hover) active:bg-(--button-primary-bg-active) disabled:bg-(--button-disabled-bg) disabled:text-(--button-disabled-fg) aria-busy:bg-(--button-primary-bg) aria-busy:text-(--button-primary-fg)",
        secondary:
          "border border-(--button-secondary-border) bg-(--button-secondary-bg) text-(--button-secondary-fg) hover:bg-(--button-secondary-bg-hover) disabled:text-(--button-disabled-fg)",
        ghost:
          "text-(--button-ghost-fg) hover:bg-hover disabled:text-(--button-disabled-fg)",
        danger:
          "bg-(--button-danger-bg) text-(--button-danger-fg) hover:bg-(--button-danger-bg-hover) disabled:bg-(--button-disabled-bg) disabled:text-(--button-disabled-fg)",
      },
      size: {
        sm: "h-(--button-height-sm) text-sm",
        md: "h-(--button-height-md) text-base",
        lg: "h-(--button-height-lg) text-base",
      },
      block: { true: "w-full" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

type ButtonProps = ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** Keeps the width, shows a spinner and blocks repeat submits. */
    loading?: boolean;
    loadingLabel?: string;
  };

export function Button({
  className,
  variant,
  size,
  block,
  asChild = false,
  loading = false,
  loadingLabel = "Working…",
  disabled,
  type = "button",
  children,
  onClick,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size, block }), className);

  if (asChild) {
    return (
      <Slot className={classes} onClick={onClick} {...props}>
        {children}
      </Slot>
    );
  }

  return (
    <button
      type={type}
      className={classes}
      disabled={disabled}
      aria-disabled={loading || undefined}
      aria-busy={loading || undefined}
      {...props}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        // Block clicks and submits while loading; focus stays on the button.
        if (loading) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      <span className={cn("inline-flex items-center gap-2", loading && "invisible")}>{children}</span>
      {loading && (
        <span className="absolute inset-0 flex items-center justify-center">
          <SpinnerIcon width={20} height={20} />
          <span className="sr-only">{loadingLabel}</span>
        </span>
      )}
    </button>
  );
}
