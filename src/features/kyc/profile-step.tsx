"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, inputClasses } from "@/components/ui/input";
import { type KycCountry, putKycProfile } from "@/lib/api";
import { kycErrorMessage } from "./kyc-errors";
import { kycKeys } from "./queries";

export const profileSchema = z.object({
  countryCode: z.string().min(2, "Choose your country."),
  phoneNumber: z
    .string()
    .trim()
    .min(1, "Enter your mobile number.")
    .regex(/^\+?[\d\s()-]{6,20}$/, "Enter a valid mobile number, digits only."),
});
type Values = z.infer<typeof profileSchema>;

/** Step 1 — country + mobile (PUT /kyc/profile). The country picks the ID route in step 2. */
export function ProfileStep({
  countries,
  initial,
  onDone,
}: {
  countries: KycCountry[];
  initial: { countryCode: string | null; phoneNumber: string | null };
  onDone: (country: KycCountry) => void;
}) {
  const id = useId();
  const queryClient = useQueryClient();
  const form = useForm<Values>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      countryCode: countries.some((c) => c.code === initial.countryCode) ? (initial.countryCode ?? "") : "",
      phoneNumber: initial.phoneNumber ?? "",
    },
  });
  const countryCode = useWatch({ control: form.control, name: "countryCode" });
  const country = countries.find((c) => c.code === countryCode);
  const save = useMutation({
    mutationFn: putKycProfile,
    onSuccess: (status) => {
      queryClient.setQueryData(kycKeys.status, status);
      const chosen = countries.find((c) => c.code === form.getValues("countryCode"));
      if (chosen) onDone(chosen);
    },
  });
  const { errors } = form.formState;

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={form.handleSubmit((values) => save.mutate({ countryCode: values.countryCode, phoneNumber: values.phoneNumber.trim() }))}
    >
      {save.isError && (
        <Banner tone="danger" role="alert" title="We couldn't save your details">
          {kycErrorMessage(save.error, "profile")}
        </Banner>
      )}
      <Field id={`${id}-country`} label="Country" hint="Where your ID was issued. This decides which ID you can use." error={errors.countryCode?.message}>
        {(control) => (
          <select {...control} {...form.register("countryCode")} autoComplete="country" className={inputClasses}>
            <option value="">Choose your country</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        id={`${id}-phone`}
        label="Mobile number"
        hint={country ? `${country.name} numbers start with ${country.dialCode}. Local format is fine.` : undefined}
        error={errors.phoneNumber?.message}
      >
        {(control) => (
          <div className="flex">
            {country && (
              <span aria-hidden="true" className="flex items-center rounded-l-(--input-radius) border border-r-0 border-(--input-border) bg-sunken px-3 text-sm text-fg-secondary">
                {country.dialCode}
              </span>
            )}
            <Input
              {...control}
              {...form.register("phoneNumber")}
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              className={country ? "rounded-l-none" : undefined}
            />
          </div>
        )}
      </Field>
      <Button type="submit" loading={save.isPending} loadingLabel="Saving…" className="self-start">
        Continue
      </Button>
    </form>
  );
}
