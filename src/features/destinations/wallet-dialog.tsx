"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useEffect, useId, type RefObject } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { returnFocus } from "@/lib/return-focus";
import { useDisplayCurrency } from "@/features/kyc/use-display-currency";
import { getErrorMessage, isApiError, WALLET_ACCENT_COLORS, type Wallet, type WalletAccentColor } from "@/lib/api";
import { labelWithCurrency, minorUnitsToDecimalString, safeParseToMinorUnits } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useCategories, useCreateWallet, useUpdateWallet, useWalletAccentColors } from "./queries";

const walletFormSchema = z.object({
  name: z.string().trim().min(1, "Enter a name for this Wallet.").max(60, "Use 60 characters or fewer."),
  categoryId: z.string().min(1, "Choose a category."),
  accentColor: z.enum(WALLET_ACCENT_COLORS),
  targetAmount: z.string().transform((raw, ctx) => {
    if (!raw.trim()) return null;
    const parsed = safeParseToMinorUnits(raw);
    if (!parsed.ok) {
      ctx.addIssue({ code: "custom", message: parsed.message });
      return null;
    }
    if (parsed.value <= 0) {
      ctx.addIssue({ code: "custom", message: "Enter a goal greater than zero." });
      return null;
    }
    return parsed.value;
  }),
});
type WalletFormValues = z.input<typeof walletFormSchema>;
type WalletPayload = z.output<typeof walletFormSchema>;

const SWATCH_CLASSES: Record<WalletAccentColor, { solid: string; subtle: string; text: string }> = {
  green: { solid: "bg-(--color-wallet-green-solid)", subtle: "bg-(--color-wallet-green-subtle)", text: "text-(--color-wallet-green-text)" },
  orange: { solid: "bg-(--color-wallet-orange-solid)", subtle: "bg-(--color-wallet-orange-subtle)", text: "text-(--color-wallet-orange-text)" },
  purple: { solid: "bg-(--color-wallet-purple-solid)", subtle: "bg-(--color-wallet-purple-subtle)", text: "text-(--color-wallet-purple-text)" },
  blue: { solid: "bg-(--color-wallet-blue-solid)", subtle: "bg-(--color-wallet-blue-subtle)", text: "text-(--color-wallet-blue-text)" },
  red: { solid: "bg-(--color-wallet-red-solid)", subtle: "bg-(--color-wallet-red-subtle)", text: "text-(--color-wallet-red-text)" },
  yellow: { solid: "bg-(--color-wallet-yellow-solid)", subtle: "bg-(--color-wallet-yellow-subtle)", text: "text-(--color-wallet-yellow-text)" },
  teal: { solid: "bg-(--color-wallet-teal-solid)", subtle: "bg-(--color-wallet-teal-subtle)", text: "text-(--color-wallet-teal-text)" },
  pink: { solid: "bg-(--color-wallet-pink-solid)", subtle: "bg-(--color-wallet-pink-subtle)", text: "text-(--color-wallet-pink-text)" },
};

export function WalletAccentSwatches({ value, onChange, name, inputName }: { value: WalletAccentColor; onChange: (value: WalletAccentColor) => void; name: string; inputName: string }) {
  const options = useWalletAccentColors();
  const colors = options.data?.length ? options.data : [...WALLET_ACCENT_COLORS];
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium text-fg">Accent colour</legend>
      <div className="flex flex-wrap gap-2">
        {colors.map((color) => (
          <label key={color} className="relative flex size-11 cursor-pointer items-center justify-center">
            <input className="peer sr-only" type="radio" name={inputName} value={color} checked={value === color} onChange={() => onChange(color)} />
            <span aria-hidden="true" className={cn("size-10 rounded-(--radius-full) border-4 border-transparent peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 peer-focus-visible:ring-(--color-focus-ring)", SWATCH_CLASSES[color].solid, value === color && "border-(--color-text-primary)")} />
            <span className="sr-only">{color[0].toUpperCase() + color.slice(1)}</span>
          </label>
        ))}
      </div>
      <p className="text-xs text-fg-muted">{name || "Your Wallet"} is always labelled with its name and category.</p>
    </fieldset>
  );
}

export function WalletDialog({
  open,
  onOpenChange,
  wallet,
  returnFocusTo,
  headingId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  wallet?: Wallet;
  returnFocusTo?: RefObject<HTMLElement | null>;
  /** Takes focus on close when the opener is gone. */
  headingId?: string;
}) {
  const router = useRouter();
  const formId = useId();
  const toast = useToast();
  const categories = useCategories();
  const create = useCreateWallet();
  const update = useUpdateWallet();
  const resetCreate = create.reset;
  const resetUpdate = update.reset;
  const mutation = wallet ? update : create;
  const busy = mutation.isPending;
  const currency = useDisplayCurrency();
  const form = useForm<WalletFormValues, unknown, WalletPayload>({
    resolver: zodResolver(walletFormSchema),
    defaultValues: { name: wallet?.name ?? "", categoryId: wallet?.categoryId ?? "", accentColor: wallet?.accentColor ?? "blue", targetAmount: wallet?.targetAmount === null || wallet?.targetAmount === undefined ? "" : minorUnitsToDecimalString(wallet.targetAmount) },
  });
  const walletName = useWatch({ control: form.control, name: "name" });

  useEffect(() => {
    if (open) {
      form.reset({ name: wallet?.name ?? "", categoryId: wallet?.categoryId ?? "", accentColor: wallet?.accentColor ?? "blue", targetAmount: wallet?.targetAmount === null || wallet?.targetAmount === undefined ? "" : minorUnitsToDecimalString(wallet.targetAmount) });
      resetCreate();
      resetUpdate();
    }
  }, [open, wallet, form, resetCreate, resetUpdate]);

  const save = async (values: WalletPayload, createRule: boolean) => {
    try {
      if (wallet) {
        await update.mutateAsync({ id: wallet.id, ...values });
        toast.show(`${values.name} saved.`);
        onOpenChange(false);
        return;
      }
      const made = await create.mutateAsync(values);
      toast.show(`${values.name} created.`);
      onOpenChange(false);
      if (createRule) router.push(`/split-rules?destinationId=${encodeURIComponent(made.id)}`);
    } catch {
      // The mutation exposes its error in the dialog; keep the event promise handled.
    }
  };
  const submit = (createRule = false) => {
    void form.handleSubmit((values) => save(values, createRule))();
  };
  const lastError = mutation.error;
  const knownNameConflict = isApiError(lastError) && lastError.code === "WALLET_NAME_TAKEN";

  const submitWithRule = () => submit(true);
  const submitNormally = () => submit();

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent
        size="md"
        title={wallet ? "Edit Wallet" : "Create New Wallet"}
        description={wallet ? "Update the name, category or goal for this Wallet." : "Give your money a clear purpose and set a goal if you like."}
        onCloseAutoFocus={(event) => returnFocus(event, returnFocusTo?.current, headingId)}
        footer={
          <>
            <DialogClose asChild><Button variant="secondary" disabled={busy}>Cancel</Button></DialogClose>
            {wallet ? (
              <Button type="submit" form={formId} loading={busy} loadingLabel="Saving Wallet…">Save</Button>
            ) : (
              <>
                <Button type="submit" form={formId} loading={busy} loadingLabel="Saving Wallet…">Save</Button>
                <Button type="button" loading={busy} loadingLabel="Saving Wallet…" onClick={submitWithRule}>Save and Create Split Rule</Button>
              </>
            )}
          </>
        }
      >
        <form id={formId} noValidate className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); submitNormally(); }}>
          {knownNameConflict && <Banner tone="attention" role="alert" title="That Wallet name is already in use">Choose another name and try again.</Banner>}
          {lastError && !knownNameConflict && <Banner tone="danger" role="alert" title="We couldn't save this Wallet">{getErrorMessage(lastError)}</Banner>}
          {categories.isError && <Banner tone="danger" role="alert" title="We couldn't load categories">{getErrorMessage(categories.error)} <button type="button" className="ml-2 underline" onClick={() => void categories.refetch()}>Retry</button></Banner>}
          <Field id="wallet-name" label="Wallet name" error={form.formState.errors.name?.message}>
            {(control) => <Input {...control} maxLength={60} autoComplete="off" placeholder="e.g. Rent and bills" {...form.register("name")} />}
          </Field>
          <Field id="wallet-category" label="Category" error={form.formState.errors.categoryId?.message}>
            {(control) => (
              <select {...control} {...form.register("categoryId")} className="h-(--input-height) rounded-(--input-radius) border border-(--input-border) bg-(--input-bg) px-3 text-sm text-(--input-fg) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--color-focus-ring)" disabled={categories.isPending || categories.isError}>
                <option value="">Choose a category</option>
                {categories.data?.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              </select>
            )}
          </Field>
          <Controller control={form.control} name="accentColor" render={({ field }) => <WalletAccentSwatches inputName={field.name} name={walletName} value={field.value} onChange={field.onChange} />} />
          <Field id="wallet-target" label={labelWithCurrency("Goal amount", currency)} hint="Optional. How much you want to save in this Wallet." error={form.formState.errors.targetAmount?.message}>
            {(control) => <Input {...control} inputMode="decimal" placeholder="No goal" {...form.register("targetAmount")} />}
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
