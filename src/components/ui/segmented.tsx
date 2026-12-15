"use client";

import { useId } from "react";

/** One choice out of a few. Native radios give arrow keys and a single tab stop. */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-(--segmented-radius) bg-(--segmented-bg) p-(--segmented-padding)"
    >
      {options.map((option) => (
        <label
          key={option.value}
          className="relative inline-flex min-h-(--target-touch) cursor-pointer items-center rounded-(--radius-md) px-4 text-sm font-medium text-(--segmented-item-fg) hover:text-fg has-checked:bg-(--segmented-item-bg-active) has-checked:text-(--segmented-item-fg-active) has-checked:shadow-(--segmented-item-shadow-active) has-focus-visible:shadow-(--focus-ring) forced-colors:has-checked:outline-2"
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
            className="sr-only"
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}
