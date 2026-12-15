"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { Fragment, useEffect, useId } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { PageContainer, PageHeader } from "@/components/app/page-header";
import { Banner } from "@/components/ui/banner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ErrorState, LoadingLabel, Skeleton } from "@/components/ui/states";
import { useIncome, useSaveIncome } from "@/features/dashboard/queries";
import { getErrorMessage, type Income } from "@/lib/api";
import { minorUnitsToDecimalString, safeParseToMinorUnits } from "@/lib/money";

export const incomeFormSchema = z.object({
  employerName: z.string().trim().min(1, "Enter your employer's name.").max(120, "Use 120 characters or fewer."),
  monthlyAmount: z.string().superRefine((value, ctx) => {
    const parsed = safeParseToMinorUnits(value);
    if (!parsed.ok) ctx.addIssue({ code: "custom", message: parsed.message });
    else if (parsed.value <= 0) ctx.addIssue({ code: "custom", message: "Enter an amount greater than zero." });
  }),
  paydayDay: z.string().regex(/^([1-9]|[12]\d|3[01])$/, "Choose a day between 1 and 31."),
});
type Values = z.infer<typeof incomeFormSchema>;

const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));

function toValues(income: Income | null | undefined): Values {
  return {
    employerName: income?.employerName ?? "",
    monthlyAmount: income?.monthlyAmount != null ? minorUnitsToDecimalString(income.monthlyAmount) : "",
    paydayDay: income?.paydayDay != null ? String(income.paydayDay) : "",
  };
}

/** Setup step 1: employer, monthly salary (sent as integer kobo) and Payday → PUT /setup/income. */
export function IncomeSetup() {
  const income = useIncome();

  return (
    <PageContainer narrow>
      <PageHeader title="Salary and Payday" description="Tell us what you earn and when, so Split Runs happen on the right day." />
      {income.isPending && (
        <Card aria-busy="true" className="flex flex-col gap-4">
          <LoadingLabel>Loading your salary details…</LoadingLabel>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </Card>
      )}
      {income.isError && (
        <ErrorState title="We couldn't load your salary details" error={income.error} onRetry={() => income.refetch()} retrying={income.isRefetching} />
      )}
      {income.isSuccess && <IncomeForm initial={income.data} />}
    </PageContainer>
  );
}

/** `embedded`: inside a Settings card, so no Card of its own and no "what next" link. */
export function IncomeForm({ initial, embedded = false }: { initial: Income | null; embedded?: boolean }) {
  const id = useId();
  const save = useSaveIncome();
  const stored = toValues(initial);
  const form = useForm<Values>({
    resolver: zodResolver(incomeFormSchema),
    defaultValues: stored,
    // The PUT always sends every field, so an untouched one has to follow the server:
    // saving only Payday must not put an old salary back.
    values: stored,
    resetOptions: { keepDirtyValues: true, keepErrors: true },
  });
  const { errors, dirtyFields } = form.formState;
  void dirtyFields; // subscribed: keepDirtyValues needs them tracked

  useEffect(() => {
    // Keep the submitted values when the response carried no income fields.
    if (save.isSuccess) form.reset(save.data ? toValues(save.data) : form.getValues(), { keepDirtyValues: false });
  }, [save.isSuccess, save.data, form]);

  const Wrapper = embedded ? Fragment : Card;
  return (
    <Wrapper>
      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={form.handleSubmit((values) => {
          const parsed = safeParseToMinorUnits(values.monthlyAmount);
          if (!parsed.ok) return;
          save.mutate({ employerName: values.employerName.trim(), monthlyAmount: parsed.value, paydayDay: Number(values.paydayDay) });
        })}
      >
        {save.isSuccess && (
          <Banner
            tone="success"
            role="status"
            title="Salary details saved"
            action={
              embedded ? undefined : (
                <Link href="/dashboard" className={buttonVariants({ variant: "secondary", size: "sm" })}>
                  Back to Dashboard
                </Link>
              )
            }
          >
            {embedded ? null : "Next, create a Wallet or add a Beneficiary for your Split Rules."}
          </Banner>
        )}
        {save.isError && (
          <Banner tone="danger" role="alert" title="We couldn't save your salary details">
            {getErrorMessage(save.error)}
          </Banner>
        )}
        <Field id={`${id}-employer`} label="Employer name" error={errors.employerName?.message}>
          {(control) => <Input {...control} {...form.register("employerName")} autoComplete="organization" maxLength={120} />}
        </Field>
        <Field
          id={`${id}-amount`}
          label="Monthly salary"
          hint="After tax, as it lands in your account. For example 450000 or 450,000.50."
          error={errors.monthlyAmount?.message}
        >
          {(control) => <Input {...control} {...form.register("monthlyAmount")} inputMode="decimal" autoComplete="off" />}
        </Field>
        <Field id={`${id}-payday`} label="Payday" hint="Day of the month your salary usually arrives." error={errors.paydayDay?.message}>
          {(control) => (
            <select
              {...control}
              {...form.register("paydayDay")}
              className="block h-(--input-height) w-full rounded-(--input-radius) border border-(--input-border) bg-(--input-bg) px-3 text-(length:--input-font-size) text-(--input-fg) aria-invalid:border-2 aria-invalid:border-(--input-border-invalid)"
            >
              <option value="">Choose a day</option>
              {DAYS.map((day) => (
                <option key={day} value={day}>
                  {day}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Button type="submit" loading={save.isPending} loadingLabel="Saving…" className="self-start">
          Save salary details
        </Button>
      </form>
    </Wrapper>
  );
}
