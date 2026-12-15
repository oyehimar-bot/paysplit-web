"use client";

import { type Control, type FieldValues, type Path, useController } from "react-hook-form";
import { CircleAlertIcon } from "@/components/ui/icons";
import { cn } from "@/lib/utils";

export interface RadioOption {
  value: string;
  label: string;
  hint?: string;
}

const NIGERIA_OPTIONS: RadioOption[] = [
  { value: "bvn", label: "BVN", hint: "Bank Verification Number" },
  { value: "nin", label: "NIN", hint: "National Identification Number" },
];

/** Native radios in a fieldset (keyboard + screen reader for free), styled as selectable cards. */
export function RadioCards<T extends FieldValues>({
  control,
  name,
  legend,
  options,
  error,
}: {
  control: Control<T>;
  name: Path<T>;
  legend: string;
  options: RadioOption[];
  error?: string;
}) {
  const { field } = useController({ control, name });
  const errorId = `${name}-radio-error`;
  return (
    <fieldset className="flex flex-col gap-2" aria-describedby={error ? errorId : undefined}>
      <legend className="mb-2 text-sm font-medium text-fg">{legend}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((option) => {
          const checked = field.value === option.value;
          return (
            <label
              key={option.value}
              className={cn(
                "flex min-h-(--target-touch) cursor-pointer items-start gap-3 rounded-(--radius-md) border p-3 has-focus-visible:shadow-(--focus-ring)",
                checked ? "border-2 border-brand bg-brand-subtle" : "border-line-default hover:bg-hover",
              )}
            >
              <input
                type="radio"
                name={field.name}
                value={option.value}
                checked={checked}
                onChange={() => field.onChange(option.value)}
                onBlur={field.onBlur}
                className="mt-0.5 size-4 accent-(--color-action-primary)"
              />
              <span className="flex flex-col">
                <span className="text-sm font-semibold text-fg">{option.label}</span>
                {option.hint && <span className="text-xs text-fg-secondary">{option.hint}</span>}
              </span>
            </label>
          );
        })}
      </div>
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-danger">
          <CircleAlertIcon className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
    </fieldset>
  );
}

export function IdMethodRadios<T extends FieldValues>(props: { control: Control<T>; name: Path<T>; error?: string }) {
  return <RadioCards {...props} legend="ID type" options={NIGERIA_OPTIONS} />;
}
