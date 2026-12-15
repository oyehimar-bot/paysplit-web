"use client";

import { useState, type ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { EyeIcon, EyeOffIcon } from "./icons";

export const inputClasses = cn(
  "block h-(--input-height) w-full rounded-(--input-radius) border border-(--input-border) bg-(--input-bg) px-3",
  "text-(length:--input-font-size) text-(--input-fg) placeholder:text-(--input-placeholder)",
  "transition-colors duration-(--duration-fast) hover:border-(--input-border-hover)",
  "aria-invalid:border-2 aria-invalid:border-(--input-border-invalid)",
  "disabled:cursor-not-allowed disabled:bg-sunken disabled:text-fg-disabled",
);

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(inputClasses, className)} {...props} />;
}

/** Password field with a show/hide toggle. Paste and password managers stay allowed (SC 3.3.8). */
export function PasswordInput({ className, id, ...props }: Omit<ComponentProps<"input">, "type">) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        id={id}
        type={visible ? "text" : "password"}
        className={cn(inputClasses, "pr-12", className)}
        {...props}
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-controls={id}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-(--input-radius) text-fg-secondary hover:text-fg"
      >
        {visible ? <EyeOffIcon width={20} height={20} /> : <EyeIcon width={20} height={20} />}
      </button>
    </div>
  );
}
