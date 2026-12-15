"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { XIcon } from "./icons";

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

interface DialogContentProps {
  title: ReactNode;
  description?: ReactNode;
  /** "sm" 420px (confirm) or "md" 560px (forms). */
  size?: "sm" | "md";
  children?: ReactNode;
  footer?: ReactNode;
  /** Figma's form header: centred title on a soft wave, full-width buttons. */
  centered?: boolean;
  className?: string;
  /** Where focus goes on close when the opener no longer exists (e.g. a menu item). */
  onCloseAutoFocus?: (event: Event) => void;
}

/**
 * Radix Dialog: focus trap, Esc, focus returns to the trigger.
 * Below `sm` it docks to the bottom as a sheet (§8.3).
 */
export function DialogContent({
  title,
  description,
  size = "sm",
  centered = false,
  children,
  footer,
  className,
  onCloseAutoFocus,
}: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-(--z-overlay) bg-(--color-bg-overlay)" />
      <DialogPrimitive.Content
        className={cn(
          "fixed inset-x-0 bottom-0 z-(--z-modal) flex max-h-[90dvh] flex-col overflow-y-auto rounded-t-(--modal-radius) bg-(--modal-bg) text-fg shadow-(--modal-shadow)",
          "sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[calc(100%-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-(--modal-radius)",
          size === "sm" ? "sm:max-w-(--modal-width-sm)" : "sm:max-w-(--modal-width-md)",
          className,
        )}
        onCloseAutoFocus={onCloseAutoFocus}
        {...(description ? {} : { "aria-describedby": undefined })}
      >
        <div className={cn("flex items-start gap-4 p-6", centered ? "relative bg-sunken bg-(image:--dialog-wave) bg-cover px-14 text-center" : "pb-0")}>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <DialogPrimitive.Title className="text-xl font-semibold text-fg">{title}</DialogPrimitive.Title>
            {description && (
              <DialogPrimitive.Description className="text-sm text-fg-secondary">{description}</DialogPrimitive.Description>
            )}
          </div>
          <DialogPrimitive.Close
            aria-label="Close"
            className={cn("inline-flex size-(--target-touch) shrink-0 items-center justify-center rounded-(--radius-md) text-fg-secondary hover:bg-hover hover:text-fg", centered ? "absolute top-3 right-3" : "-mt-1 -mr-2")}
          >
            <XIcon width={20} height={20} />
          </DialogPrimitive.Close>
        </div>
        {children && <div className="flex flex-col gap-4 p-6">{children}</div>}
        {footer && (
          <div className={cn("flex flex-col-reverse gap-3 border-t border-line p-6 pt-4", !centered && "sm:flex-row sm:justify-end")}>{footer}</div>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
