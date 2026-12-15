"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useId, type RefObject } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { CannotRememberNotice, ConfirmAgain } from "@/features/money-attempts/confirm-again";
import { wasRefused } from "@/features/money-attempts/store";
import { useAttemptRecords, useMoneyAttempt } from "@/features/money-attempts/use-money-attempt";
import { getErrorMessage, moveWalletFunds, type Wallet } from "@/lib/api";
import { formatMinorUnits, labelWithCurrency, safeParseToMinorUnits } from "@/lib/money";
import { formatDate } from "@/features/dashboard/widget";
import { useDisplayCurrency } from "@/features/kyc/use-display-currency";
import { useInvalidateAfterMove } from "./queries";

const moveAmountSchema = z.object({
  amount: z.string().transform((value, ctx) => {
    const parsed = safeParseToMinorUnits(value);
    if (!parsed.ok) { ctx.addIssue({ code: "custom", message: parsed.message }); return 0; }
    if (parsed.value <= 0) ctx.addIssue({ code: "custom", message: "Enter an amount greater than zero." });
    return parsed.value;
  }),
});

const DATE_TIME: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" };

export function WalletMoveDialog({ open, wallet, onOpenChange, returnFocusTo }: {
  open: boolean;
  wallet: Wallet | null;
  onOpenChange: (open: boolean) => void;
  returnFocusTo?: RefObject<HTMLElement | null>;
}) {
  const formId = useId();
  const toast = useToast();
  const currency = useDisplayCurrency();
  // An unknown balance is not ₦0. Skip the client check and let the server decide.
  const available = wallet?.balance ?? null;
  const action = `wallet-move:${wallet?.id ?? ""}` as const;
  const records = useAttemptRecords(action);
  const attempt = useMoneyAttempt({
    action,
    records,
    // There is no list to compare, but a changed balance is news: it unticks the confirmation.
    evidence: { key: String(available), mustAsk: false, latestRunId: null },
    send: ({ id, amount }: { id: string; amount: number }) => moveWalletFunds(id, amount),
    onSettled: useInvalidateAfterMove(),
  });
  const sending = attempt.phase === "sending";
  const refusal = wasRefused(attempt.error) && !sending ? attempt.error : null;
  const attemptDate = attempt.unconfirmed?.at ? formatDate(new Date(attempt.unconfirmed.at).toISOString(), DATE_TIME) : null;
  const form = useForm<z.input<typeof moveAmountSchema>, unknown, z.output<typeof moveAmountSchema>>({
    resolver: zodResolver(moveAmountSchema),
    defaultValues: { amount: "" },
  });

  const submit = form.handleSubmit(async ({ amount }) => {
    if (!wallet) return;
    if (available !== null && amount > available) {
      form.setError("amount", { type: "validate", message: "That is more than the available balance." });
      return;
    }
    // Null: nothing was sent, or it failed. The dialog stays open and says why.
    if (!(await attempt.start({ id: wallet.id, amount }))) return;
    toast.show(`${formatMinorUnits(amount, currency)} moved to your Salary Account.`);
    onOpenChange(false);
    form.reset();
    attempt.reset();
  });
  const close = (next: boolean) => {
    if (sending) return;
    if (!next) { form.reset(); attempt.reset(); }
    onOpenChange(next);
  };

  return (
    <Dialog open={open && wallet !== null} onOpenChange={close}>
      <DialogContent
        title="Move to Salary Account"
        description={wallet ? `Move available money from ${wallet.name} back to your Salary Account.` : undefined}
        onCloseAutoFocus={(event) => {
          const target = returnFocusTo?.current;
          if (target?.isConnected) { event.preventDefault(); target.focus(); }
        }}
        footer={
          <>
            <DialogClose asChild><Button variant="secondary" disabled={sending}>Cancel</Button></DialogClose>
            <Button
              type="submit"
              form={formId}
              loading={sending || records.loading}
              loadingLabel={sending ? "Moving money…" : "Checking…"}
              disabled={attempt.needsConfirm && !attempt.confirmed && !sending}
            >
              Move money
            </Button>
          </>
        }
      >
        {wallet && (
          <form id={formId} noValidate className="flex flex-col gap-4" onSubmit={submit}>
            {refusal && <Banner tone="danger" role="alert" title="We couldn't move this money">{getErrorMessage(refusal)}</Banner>}
            {attempt.unconfirmed && (
              <Banner tone="attention" role="alert" title="We couldn't confirm whether this money moved">
                {attemptDate ? `Your request of ${attemptDate} may have gone through.` : "An earlier request may have gone through."} Check this Wallet&apos;s balance and your Salary Account before moving money again.
              </Banner>
            )}
            {attempt.unsaved && !sending && <CannotRememberNotice>Check both balances before you try again.</CannotRememberNotice>}
            <p className="rounded-(--radius-md) bg-sunken p-3 text-sm text-fg-secondary">
              {available === null ? "Balance not available right now. We'll check it when you move money." : (
                <>Available to move: <strong className="font-semibold text-fg tabular-nums">{formatMinorUnits(available, currency)}</strong></>
              )}
            </p>
            <Field id="move-amount" label={labelWithCurrency("Amount", currency)} hint={available === null ? "PaySplit checks your balance when you move money." : "This is checked against your available balance before sending."} error={form.formState.errors.amount?.message}>
              {(control) => <Input {...control} inputMode="decimal" autoComplete="off" placeholder="0.00" {...form.register("amount")} />}
            </Field>
            {attempt.needsConfirm && !sending && (
              <ConfirmAgain checked={attempt.confirmed} onChange={attempt.setConfirmed} asked={attempt.asked}>
                {attempt.unconfirmed ? "I've checked both balances and want to move money again." : "I understand and want to move this money."}
              </ConfirmAgain>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
