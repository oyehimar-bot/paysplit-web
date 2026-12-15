"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useId } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { isApiError, postSalaryAccountIdentity } from "@/lib/api";
import { kycErrorMessage } from "./kyc-errors";
import { kycKeys } from "./queries";
import { IdMethodRadios } from "./id-method-radios";

export const nigeriaIdSchema = z.object({
  method: z.enum(["bvn", "nin"], { error: "Choose BVN or NIN." }),
  // Spaces and dashes from a paste are dropped before the 11-digit check.
  idNumber: z
    .string()
    .transform((value) => value.replace(/[\s-]/g, ""))
    .pipe(z.string().regex(/^\d{11}$/, "Enter the 11 digits of your number.")),
});
type Values = z.infer<typeof nigeriaIdSchema>;

/**
 * Recovery for salaryAccount.actionRequired = "add_bvn_or_nin" (POST /salary-account/identity).
 * The ID number lives only in the form state and the request body; it is never logged or stored.
 */
export function AddIdentityDialog({
  open,
  onOpenChange,
  returnFocusTo,
  fallbackFocusTo,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The dialog is opened from state, not a Radix trigger, so name where focus goes back to. */
  returnFocusTo?: RefObject<HTMLElement | null>;
  /** Used when the trigger is gone, e.g. its banner disappears after success. */
  fallbackFocusTo?: RefObject<HTMLElement | null>;
  onAdded?: () => void;
}) {
  const queryClient = useQueryClient();
  const formId = useId();
  const form = useForm<Values>({
    resolver: zodResolver(nigeriaIdSchema),
    defaultValues: { method: "bvn", idNumber: "" },
  });
  // The ID number is read from the form at call time, never passed as mutation
  // variables, so it is not kept in the TanStack mutation cache.
  const submit = useMutation({
    mutationFn: async () => {
      const values = nigeriaIdSchema.parse(form.getValues());
      return postSalaryAccountIdentity({ method: values.method, idNumber: values.idNumber });
    },
    onSuccess: (account) => {
      queryClient.setQueryData(kycKeys.salaryAccount, account);
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["setup", "progress"] });
      form.reset();
      submit.reset();
      onAdded?.();
      onOpenChange(false);
    },
    onError: (error) => {
      // Already fixed or being set up: refresh so the panel stops asking.
      if (isApiError(error) && error.code === "SALARY_ACCOUNT_IDENTITY_NOT_NEEDED") {
        void queryClient.invalidateQueries({ queryKey: kycKeys.salaryAccount });
      }
    },
  });

  const close = (next: boolean) => {
    if (submit.isPending) return;
    if (!next) {
      form.reset();
      submit.reset();
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        size="md"
        onCloseAutoFocus={(event) => {
          const target = [returnFocusTo?.current, fallbackFocusTo?.current].find((el) => el?.isConnected);
          if (target) {
            event.preventDefault();
            target.focus();
          }
        }}
        title="Add your BVN or NIN"
        description="We need one Nigerian ID number to finish opening your Salary Account. It must be in the same name as your PaySplit account."
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={submit.isPending}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" form={formId} loading={submit.isPending} loadingLabel="Checking your ID…">
              Submit
            </Button>
          </>
        }
      >
        <form
          id={formId}
          noValidate
          className="flex flex-col gap-4"
          onSubmit={form.handleSubmit(() => submit.mutate())}
        >
          {submit.isError && (
            <Banner tone="danger" role="alert" title="We couldn't add your ID">
              {kycErrorMessage(submit.error, "identity")}
            </Banner>
          )}
          <IdMethodRadios control={form.control} name="method" error={form.formState.errors.method?.message} />
          <Field
            id={`${formId}-number`}
            label="ID number"
            hint="11 digits."
            error={form.formState.errors.idNumber?.message}
          >
            {(control) => (
              <Input
                {...control}
                {...form.register("idNumber")}
                inputMode="numeric"
                autoComplete="off"
                spellCheck={false}
              />
            )}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
