"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { returnFocus } from "@/lib/return-focus";
import { VerifyIdentityLink } from "@/features/kyc/kyc-prompt";
import { getErrorMessage, isApiError, needsKyc, type Beneficiary } from "@/lib/api";
import { useBanks, useCategories, useCreateBeneficiary, useResolveBeneficiaryAccount, useUpdateBeneficiary } from "./queries";

type LookupResult = { key: string; status: "success" | "error"; name?: string; message?: string; retryable?: boolean; kyc?: boolean };

function lookupKeyFor(beneficiary: Beneficiary | undefined, bankCode: string | undefined, accountNumber: string | undefined): string {
  return !beneficiary && bankCode && /^\d{10}$/.test(accountNumber ?? "") ? `${bankCode}:${accountNumber}` : "";
}

/** "Check the number" for 422s; "the lookup is down, try again" for 5xx and network errors. */
function lookupErrorCopy(error: unknown): { message: string; retryable: boolean } {
  const retryable = isApiError(error) && (error.status === 0 || error.status >= 500 || error.code === "BANK_LOOKUP_UNAVAILABLE");
  if (retryable) {
    return {
      retryable,
      message: isApiError(error) && error.status === 0
        ? "We couldn't reach PaySplit. Check your connection, then try again."
        : "The bank account lookup isn't working right now. Try again in a minute.",
    };
  }
  return { retryable, message: getErrorMessage(error, { 422: "Check the bank and the 10-digit number." }) };
}

const beneficiaryFormSchema = z.object({
  bankCode: z.string().min(1, "Choose a bank."),
  accountNumber: z.string().regex(/^\d{10}$/, "Enter the 10-digit account number."),
  categoryId: z.string().min(1, "Choose a category."),
  narration: z.string().trim().max(100, "Use 100 characters or fewer."),
});
type FormValues = z.infer<typeof beneficiaryFormSchema>;

export function BeneficiaryDialog({
  open,
  onOpenChange,
  beneficiary,
  returnFocusTo,
  headingId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  beneficiary?: Beneficiary;
  returnFocusTo?: RefObject<HTMLElement | null>;
  /** Takes focus on close when the opener is gone. */
  headingId?: string;
}) {
  const router = useRouter();
  const formId = useId();
  const toast = useToast();
  const banks = useBanks();
  const categories = useCategories();
  const create = useCreateBeneficiary();
  const update = useUpdateBeneficiary();
  const lookup = useResolveBeneficiaryAccount();
  const startedLookupRef = useRef("");
  const busy = (beneficiary ? update : create).isPending;

  const form = useForm<FormValues>({
    resolver: zodResolver(beneficiaryFormSchema),
    defaultValues: { bankCode: "", accountNumber: "", categoryId: "", narration: "" },
  });
  const bankCode = useWatch({ control: form.control, name: "bankCode" });
  const accountNumber = useWatch({ control: form.control, name: "accountNumber" });
  const activeLookupKey = lookupKeyFor(beneficiary, bankCode, accountNumber);
  const [lookupResult, setLookupResult] = useState<LookupResult | null>(null);
  const resolveMutate = lookup.mutate;
  const resetCreate = create.reset;
  const resetUpdate = update.reset;
  const resetLookup = lookup.reset;

  useEffect(() => {
    if (!open) return;
    form.reset({
      bankCode: beneficiary?.bankCode ?? "",
      accountNumber: "",
      categoryId: beneficiary?.categoryId ?? "",
      narration: beneficiary?.narration ?? "",
    });
    resetCreate();
    resetUpdate();
    resetLookup();
    startedLookupRef.current = "";
  }, [open, beneficiary, form, resetCreate, resetUpdate, resetLookup]);

  /** Lookups start from change events (not an effect) so the old result is cleared the moment a new one starts. */
  const startLookup = (force = false) => {
    const values = form.getValues();
    const key = lookupKeyFor(beneficiary, values.bankCode, values.accountNumber);
    if (!key) {
      startedLookupRef.current = "";
      setLookupResult(null);
      return;
    }
    if (!force && startedLookupRef.current === key) return;
    startedLookupRef.current = key;
    setLookupResult(null);
    const isCurrent = () => {
      const now = form.getValues();
      return lookupKeyFor(beneficiary, now.bankCode, now.accountNumber) === key && startedLookupRef.current === key;
    };
    resolveMutate({ bankCode: values.bankCode, accountNumber: values.accountNumber }, {
      onSuccess: (result) => {
        if (!isCurrent()) return;
        setLookupResult({ key, status: "success", name: result.accountName });
      },
      onError: (error) => {
        if (!isCurrent()) return;
        setLookupResult({ key, status: "error", ...lookupErrorCopy(error), kyc: needsKyc(error) });
      },
    });
  };

  const resolvedEntry = lookupResult?.key === activeLookupKey ? lookupResult : null;
  const lookupState = !activeLookupKey ? "idle" : resolvedEntry?.status ?? "loading";
  const resolvedName = resolvedEntry?.name ?? null;

  /** Clears every in-memory copy of the NUBAN: form, mutation variables and lookup state. */
  const clearAll = () => {
    form.reset();
    resetCreate();
    resetUpdate();
    resetLookup();
    startedLookupRef.current = "";
    setLookupResult(null);
  };

  const save = async (values: FormValues, createRule: boolean) => {
    try {
      if (beneficiary) {
        await update.mutateAsync({ id: beneficiary.id, categoryId: values.categoryId, narration: values.narration || null });
        toast.show(`${beneficiary.accountName} saved.`);
        onOpenChange(false);
        return;
      }
      if (lookupState !== "success" || !resolvedName || activeLookupKey !== `${values.bankCode}:${values.accountNumber}`) {
        // Never fail silently while the name check is pending or failed.
        form.setError(
          "accountNumber",
          { message: lookupState === "loading" ? "Wait while we confirm the account name." : "We couldn't confirm this account. Check the bank and number." },
          { shouldFocus: true },
        );
        return;
      }
      const made = await create.mutateAsync({
        bankCode: values.bankCode,
        accountNumber: values.accountNumber,
        categoryId: values.categoryId,
        ...(values.narration ? { narration: values.narration } : {}),
      });
      toast.show(`${resolvedName} added.`);
      clearAll();
      onOpenChange(false);
      if (createRule) router.push(`/split-rules?destinationId=${encodeURIComponent(made.id)}`);
    } catch {
      // Mutation error is presented below; no rejected event promise escapes.
    }
  };
  const submit = (createRule = false) => {
    void form.handleSubmit((values) => save(values, createRule))();
  };

  const mutationError = (beneficiary ? update : create).error;
  const close = (next: boolean) => {
    if (busy) return;
    if (!next) clearAll();
    onOpenChange(next);
  };
  const submitWithRule = () => submit(true);
  const submitNormally = () => submit();

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        size="md"
        title={beneficiary ? "Edit Beneficiary" : "Add Beneficiary"}
        description={beneficiary ? "Update the category or payment narration." : "Add a Nigerian bank account. We'll confirm its name before saving."}
        onCloseAutoFocus={(event) => returnFocus(event, returnFocusTo?.current, headingId)}
        footer={
          <>
            <DialogClose asChild><Button variant="secondary" disabled={busy}>Cancel</Button></DialogClose>
            {beneficiary ? (
              <Button type="submit" form={formId} loading={busy} loadingLabel="Saving Beneficiary…">Save</Button>
            ) : (
              <>
                <Button type="submit" form={formId} loading={busy} loadingLabel="Saving Beneficiary…">Save</Button>
                <Button type="button" loading={busy} loadingLabel="Saving Beneficiary…" onClick={submitWithRule}>Save and Create Split Rule</Button>
              </>
            )}
          </>
        }
      >
        <form id={formId} noValidate className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); submitNormally(); }}>
          {mutationError && <Banner tone="danger" role="alert" title="We couldn't save this Beneficiary" action={needsKyc(mutationError) ? <VerifyIdentityLink /> : undefined}>{getErrorMessage(mutationError)}</Banner>}
          {(banks.isError || categories.isError) && (
            <Banner tone="danger" role="alert" title="We couldn't load the form options">
              {getErrorMessage(banks.error ?? categories.error)}{" "}
              <button type="button" className="underline" onClick={() => { void banks.refetch(); void categories.refetch(); }}>Retry</button>
            </Banner>
          )}
          {!beneficiary && (
            <>
              <Field id="beneficiary-bank" label="Bank" error={form.formState.errors.bankCode?.message}>
                {(control) => (
                  <select {...control} {...form.register("bankCode", { onChange: () => startLookup() })} disabled={banks.isPending || banks.isError} className="h-(--input-height) rounded-(--input-radius) border border-(--input-border) bg-(--input-bg) px-3 text-sm text-(--input-fg) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-focus-ring)">
                    <option value="">Choose a bank</option>
                    {banks.data?.map((bank) => <option key={bank.code} value={bank.code}>{bank.name}</option>)}
                  </select>
                )}
              </Field>
              <Field id="beneficiary-account" label="10-digit account number" hint="PaySplit checks the account name when you enter the last digit." error={form.formState.errors.accountNumber?.message}>
                {(control) => (
                  <Controller control={form.control} name="accountNumber" render={({ field }) => (
                    <Input {...control} ref={field.ref} name={field.name} value={field.value} onBlur={field.onBlur} onChange={(event) => { field.onChange(event.target.value.replace(/\D/g, "").slice(0, 10)); startLookup(); }} inputMode="numeric" autoComplete="off" />
                  )} />
                )}
              </Field>
              {/* One live region stays mounted; only its content changes. */}
              <div aria-live="polite" aria-atomic="true">
                {lookupState === "loading" && <p className="text-sm text-fg-secondary">Checking account details…</p>}
                {lookupState === "success" && resolvedName && (
                  <Banner tone="success" title="Account name confirmed">{resolvedName}</Banner>
                )}
                {lookupState === "error" && (
                  <Banner
                    tone="danger"
                    title={resolvedEntry?.kyc ? "Verify your identity to add a Beneficiary" : "We couldn't confirm this account"}
                    action={resolvedEntry?.kyc ? <VerifyIdentityLink /> : resolvedEntry?.retryable ? (
                      <Button type="button" variant="secondary" size="sm" onClick={() => startLookup(true)}>Try again</Button>
                    ) : undefined}
                  >
                    {resolvedEntry?.message}
                  </Banner>
                )}
              </div>
            </>
          )}
          <Field id="beneficiary-category" label="Category" error={form.formState.errors.categoryId?.message}>
            {(control) => (
              <select {...control} {...form.register("categoryId")} disabled={categories.isPending || categories.isError} className="h-(--input-height) rounded-(--input-radius) border border-(--input-border) bg-(--input-bg) px-3 text-sm text-(--input-fg) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-focus-ring)">
                <option value="">Choose a category</option>
                {categories.data?.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            )}
          </Field>
          <Field id="beneficiary-narration" label="Payment narration" hint="Optional note, up to 100 characters." error={form.formState.errors.narration?.message}>
            {(control) => <Input {...control} maxLength={100} autoComplete="off" placeholder="e.g. Monthly rent" {...form.register("narration")} />}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
