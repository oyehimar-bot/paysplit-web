"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useEffect, useId, useMemo, useRef, type RefObject } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { UsersIcon, WalletIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { VerifyIdentityLink } from "@/features/kyc/kyc-prompt";
import { getErrorMessage, isApiError, needsKyc, type Beneficiary, type SplitDestinationType, type SplitMethod, type SplitRule, type Wallet } from "@/lib/api";
import { basisPointsToPercentString, formatMinorUnits, labelWithCurrency, minorUnitsToDecimalString, percentOfMinorUnits, safeParsePercentToBasisPoints, safeParseToMinorUnits } from "@/lib/money";
import { returnFocus } from "@/lib/return-focus";
import { cn } from "@/lib/utils";
import { AllocationBar, allocationLabel, overText, useDebouncedValue } from "./allocation-bar";
import { apiValue, buildRuleUpdate, computeAllocation, nextPriority, type RuleFormPayload } from "./logic";
import { useCreateSplitRule, useUpdateSplitRule } from "./queries";

export const PERCENT_NOTE =
  "Percentages are checked against your monthly salary. On Payday, each percentage Split Rule is applied to the balance left at its turn in priority order, so the actual amounts can differ.";

type ParsedValue = { ok: true; value: number } | { ok: false; message: string };

function parseRuleValue(method: SplitMethod, raw: string): ParsedValue {
  if (method === "percentage") return safeParsePercentToBasisPoints(raw);
  if (!raw.trim()) return { ok: false, message: "Enter an amount." };
  const parsed = safeParseToMinorUnits(raw);
  if (!parsed.ok) return parsed;
  return parsed.value > 0 ? parsed : { ok: false, message: "Enter an amount greater than zero." };
}

const ruleFormSchema = z
  .object({
    name: z.string(),
    priority: z.string(),
    destinationType: z.enum(["wallet", "beneficiary"]),
    destinationId: z.string(),
    method: z.enum(["fixed", "percentage"]),
    value: z.string(),
  })
  .transform((values, ctx): RuleFormPayload => {
    const name = values.name.trim();
    if (!name) ctx.addIssue({ code: "custom", path: ["name"], message: "Enter a name for this Split Rule." });
    else if (name.length > 80) ctx.addIssue({ code: "custom", path: ["name"], message: "Use 80 characters or fewer." });
    const priority = /^\d{1,3}$/.test(values.priority.trim()) ? Number(values.priority.trim()) : NaN;
    if (!(priority >= 1 && priority <= 100)) ctx.addIssue({ code: "custom", path: ["priority"], message: "Enter a priority from 1 to 100." });
    if (!values.destinationId) {
      ctx.addIssue({ code: "custom", path: ["destinationId"], message: values.destinationType === "wallet" ? "Choose a Wallet." : "Choose a Beneficiary." });
    }
    const parsed = parseRuleValue(values.method, values.value);
    if (!parsed.ok) ctx.addIssue({ code: "custom", path: ["value"], message: parsed.message });
    return { name, priority, destinationType: values.destinationType, destinationId: values.destinationId, method: values.method, value: parsed.ok ? parsed.value : 0 };
  });

type RuleFormValues = z.input<typeof ruleFormSchema>;

export interface RulePreset {
  destinationType: SplitDestinationType;
  destinationId: string;
}

interface RuleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present when editing. */
  rule?: SplitRule;
  preset?: RulePreset;
  rules: SplitRule[];
  wallets: Wallet[];
  beneficiaries: Beneficiary[];
  baseline: number | null;
  currency: string;
  onEditRule: (rule: SplitRule) => void;
  returnFocusTo?: RefObject<HTMLElement | null>;
  /** Takes focus on close when the opener is gone. */
  headingId?: string;
}

const destinationIdOf = (rule: SplitRule) => (rule.destinationType === "wallet" ? rule.walletId : rule.beneficiaryId) ?? "";

function defaults(rule: SplitRule | undefined, preset: RulePreset | undefined, rules: SplitRule[]): RuleFormValues {
  if (rule) {
    return {
      name: rule.name,
      priority: rule.priorityKnown ? String(rule.priority) : "",
      destinationType: rule.destinationType,
      destinationId: destinationIdOf(rule),
      method: rule.method,
      // An unreadable API value starts empty so the Customer types a fresh one.
      value: !rule.valueValid ? "" : rule.method === "percentage" ? basisPointsToPercentString(rule.value) : minorUnitsToDecimalString(rule.value),
    };
  }
  return {
    name: "",
    priority: String(nextPriority(rules)),
    destinationType: preset?.destinationType ?? "wallet",
    destinationId: preset?.destinationId ?? "",
    method: "fixed",
    value: "",
  };
}

export function RuleDialog({ open, onOpenChange, rule, preset, rules, wallets, beneficiaries, baseline, currency, onEditRule, returnFocusTo, headingId }: RuleDialogProps) {
  const formId = useId();
  const toast = useToast();
  const create = useCreateSplitRule();
  const update = useUpdateSplitRule();
  const mutation = rule ? update : create;
  const busy = mutation.isPending;
  const resetCreate = create.reset;
  const resetUpdate = update.reset;

  const form = useForm<RuleFormValues, unknown, RuleFormPayload>({ resolver: zodResolver(ruleFormSchema), defaultValues: defaults(rule, preset, rules) });
  const { setValue, reset } = form;

  // Re-seed only when the dialog opens or switches Split Rule, so live list refetches don't wipe typing.
  const seedKey = `${open}:${rule?.id ?? "new"}:${preset?.destinationId ?? ""}`;
  useEffect(() => {
    if (!open) return;
    reset(defaults(rule, preset, rules));
    resetCreate();
    resetUpdate();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seeded by seedKey on purpose
  }, [seedKey]);

  const [destinationType, destinationId, method, rawValue, name] = useWatch({ control: form.control, name: ["destinationType", "destinationId", "method", "value", "name"] });

  const draftValue = useMemo(() => {
    const parsed = parseRuleValue(method, rawValue ?? "");
    return parsed.ok ? parsed.value : null;
  }, [method, rawValue]);

  const accentOf = (id: string) => wallets.find((wallet) => wallet.id === id)?.accentColor ?? null;
  const others = rules.filter((item) => item.id !== rule?.id);
  const allocation = computeAllocation(
    draftValue === null
      ? others
      : [
          ...others,
          {
            id: rule?.id ?? "draft",
            name: name || "This Split Rule",
            priority: Number(form.getValues("priority")) || 100,
            destinationType,
            accentColor: destinationType === "wallet" ? accentOf(destinationId) : null,
            method,
            value: draftValue,
            // An unknown status may be taking money already, so it counts.
            status: rule?.status === "paused" ? "paused" : "active",
          },
        ],
    baseline,
  );
  const before = computeAllocation(rules.map((item) => (item.id === rule?.id && item.status === "unknown" ? { ...item, status: "active" as const } : item)), baseline).known;
  const over = allocation.overBy > 0;
  // While already over, still allow edits that don't add to the allocation (rename, pause, reduce).
  const overAndRaising = over && allocation.known > before;
  const liveLabel = useDebouncedValue(baseline ? allocationLabel(allocation, baseline, currency) : "");

  const conflict = destinationId
    ? others.find((item) => item.destinationType === destinationType && destinationIdOf(item) === destinationId)
    : undefined;
  const serverConflict = isApiError(mutation.error) && mutation.error.code === "DESTINATION_HAS_RULE";
  const destinationName = (destinationType === "wallet"
    ? wallets.find((wallet) => wallet.id === destinationId)?.name
    : beneficiaries.find((item) => item.id === destinationId)?.accountName) ?? "This Destination";

  const ruledIds = new Set(others.map(destinationIdOf));

  // A synchronous guard, because isPending only flips on the next render.
  const inFlight = useRef(false);
  const save = async (values: RuleFormPayload) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      if (rule) {
        const dto = buildRuleUpdate(rule, values);
        if (Object.keys(dto).length > 0) {
          await update.mutateAsync({ id: rule.id, dto });
          toast.show("Split Rule saved.");
        }
        // Nothing changed, so nothing was sent and nothing is claimed.
      } else {
        await create.mutateAsync({
          name: values.name,
          priority: values.priority,
          destinationType: values.destinationType,
          ...(values.destinationType === "wallet" ? { walletId: values.destinationId } : { beneficiaryId: values.destinationId }),
          method: values.method,
          value: apiValue(values.method, values.value),
          status: "active",
        });
        toast.show("Split Rule created.");
      }
      onOpenChange(false);
    } catch {
      // The error stays in the dialog and the input is kept.
    } finally {
      inFlight.current = false;
    }
  };
  const submit = () => void form.handleSubmit(save)();
  const errors = form.formState.errors;
  const blocked = overAndRaising || Boolean(conflict);

  const percentHint =
    method === "percentage" && draftValue !== null && baseline
      ? `About ${formatMinorUnits(percentOfMinorUnits(baseline, draftValue), currency)} of your ${formatMinorUnits(baseline, currency)} monthly salary.`
      : "Up to 2 decimal places, for example 12.5.";

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent
        size="md"
        centered
        title={rule ? "Edit Split Rule" : "Create Split Rule"}
        description="Choose where part of each Payday goes and how much. Split Rules run in priority order, 1 first."
        onCloseAutoFocus={(event) => returnFocus(event, returnFocusTo?.current, headingId)}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={busy}>Cancel</Button>
            </DialogClose>
            <Button type="submit" form={formId} loading={busy} loadingLabel="Saving Split Rule…" disabled={blocked}>
              {rule ? "Save changes" : "Activate Split Rule"}
            </Button>
          </>
        }
      >
        <form id={formId} noValidate className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          {mutation.error && !serverConflict && (
            <Banner tone="danger" role="alert" title={rule ? "We couldn't save this Split Rule" : "We couldn't create this Split Rule"} action={needsKyc(mutation.error) ? <VerifyIdentityLink /> : undefined}>
              {getErrorMessage(mutation.error)}
            </Banner>
          )}
          {(conflict || serverConflict) && (
            <Banner
              tone="attention"
              role="alert"
              title={`${destinationName} already has a Split Rule`}
              action={conflict ? <Button size="sm" variant="secondary" onClick={() => onEditRule(conflict)}>Edit that Split Rule</Button> : undefined}
            >
              Each Destination can have one Split Rule. Edit the existing one instead, or choose another Destination.
            </Banner>
          )}

          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <Field id="rule-name" label="Split Rule name" error={errors.name?.message}>
              {(control) => <Input {...control} maxLength={80} autoComplete="off" placeholder="e.g. Rent" {...form.register("name")} />}
            </Field>
            <Field id="rule-priority" label="Priority" hint="1 runs first." error={errors.priority?.message}>
              {(control) => <Input {...control} inputMode="numeric" autoComplete="off" {...form.register("priority")} />}
            </Field>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium text-fg">Destination type</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {([
                ["wallet", "Move to Wallet", "A budget or savings pot inside PaySplit.", WalletIcon],
                ["beneficiary", "Send to Beneficiary", "A Nigerian bank account outside PaySplit.", UsersIcon],
              ] as const).map(([value, title, description, Icon]) => (
                <label key={value} className={cn("flex cursor-pointer gap-3 rounded-(--radius-lg) border p-4 has-focus-visible:ring-2 has-focus-visible:ring-(--color-focus-ring)", destinationType === value ? "border-2 border-(--color-action-primary) bg-(--color-bg-selected)" : "border-line")}>
                  <input
                    type="radio"
                    name="destinationType"
                    className="mt-1 size-4 accent-(--color-action-primary)"
                    value={value}
                    checked={destinationType === value}
                    onChange={() => {
                      setValue("destinationType", value);
                      setValue("destinationId", preset?.destinationType === value ? preset.destinationId : "");
                    }}
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <Icon width={22} height={22} className="mb-1 text-fg-secondary" />
                    <span className="font-semibold text-fg">{title}</span>
                    <span className="text-sm text-fg-secondary">{description}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <Field
            id="rule-destination"
            label={destinationType === "wallet" ? "Wallet" : "Beneficiary"}
            error={errors.destinationId?.message}
            hint={(destinationType === "wallet" ? wallets : beneficiaries).length === 0 ? (
              <>You have no {destinationType === "wallet" ? "Wallets" : "Beneficiaries"} yet. <Link className="font-semibold text-link underline" href="/destination">Add one in Destinations</Link>.</>
            ) : undefined}
          >
            {(control) => (
              <select {...control} {...form.register("destinationId")} className="h-(--input-height) rounded-(--input-radius) border border-(--input-border) bg-(--input-bg) px-3 text-sm text-(--input-fg)">
                <option value="">{destinationType === "wallet" ? "Choose a Wallet" : "Choose a Beneficiary"}</option>
                {destinationType === "wallet"
                  ? wallets.map((wallet) => (
                      <option key={wallet.id} value={wallet.id}>
                        {wallet.name}{wallet.balance !== null ? ` (balance ${formatMinorUnits(wallet.balance, currency)})` : ""}{ruledIds.has(wallet.id) ? " · has a Split Rule" : ""}
                      </option>
                    ))
                  : beneficiaries.map((beneficiary) => (
                      <option key={beneficiary.id} value={beneficiary.id}>
                        {beneficiary.accountName}{beneficiary.bankName ? ` · ${beneficiary.bankName}` : ""} · ending {beneficiary.maskedAccountNumber.slice(-4)}{beneficiary.status === "paused" ? " · paused" : ""}{ruledIds.has(beneficiary.id) ? " · has a Split Rule" : ""}
                      </option>
                    ))}
              </select>
            )}
          </Field>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium text-fg">Allocation method</legend>
            <div className="flex w-fit items-center gap-1 rounded-(--segmented-radius) bg-(--segmented-bg) p-(--segmented-padding)">
              {([["fixed", labelWithCurrency("Fixed amount", currency)], ["percentage", "Percentage (%)"]] as const).map(([value, label]) => (
                <label key={value} className={cn("cursor-pointer rounded-(--radius-md) px-4 py-2 text-sm font-medium text-(--segmented-item-fg) has-focus-visible:ring-2 has-focus-visible:ring-(--color-focus-ring)", method === value && "bg-(--segmented-item-bg-active) text-(--segmented-item-fg-active) shadow-(--segmented-item-shadow-active) focus-visible:shadow-(--focus-ring)")}>
                  <input
                    type="radio"
                    name="method"
                    className="sr-only"
                    value={value}
                    checked={method === value}
                    onChange={() => {
                      setValue("method", value);
                      setValue("value", "");
                    }}
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <Field
            id="rule-value"
            label={method === "fixed" ? labelWithCurrency("Amount each Payday", currency) : "Percentage of salary"}
            hint={method === "fixed" ? "This much moves every Payday." : percentHint}
            error={errors.value?.message}
          >
            {(control) => <Input {...control} inputMode="decimal" autoComplete="off" placeholder={method === "fixed" ? "e.g. 30,000" : "e.g. 10"} {...form.register("value")} />}
          </Field>

          {baseline ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium text-fg">Preview against your {formatMinorUnits(baseline, currency)} monthly salary</p>
              <AllocationBar allocation={allocation} baseline={baseline} currency={currency} compact />
              <p aria-live="polite" className="text-sm text-fg-secondary">{liveLabel}</p>
            </div>
          ) : (
            <Banner tone="info" title="Add your monthly salary to check Split Rules">
              We check Split Rules against your monthly salary. <Link className="font-semibold underline" href="/setup/income">Add your monthly salary</Link>.
            </Banner>
          )}
          {baseline && allocation.total === null ? (
            <Banner tone="attention" title="This preview may be incomplete">
              We can&apos;t read the status or amount of at least one Split Rule, so it isn&apos;t counted here.
            </Banner>
          ) : null}
          {/* No role=alert; the debounced live region above announces the total once typing pauses. */}
          {over && (
            overAndRaising ? (
              <Banner tone="danger" title={`${overText(allocation, currency)}. Reduce a Split Rule to continue.`}>
                Your active Split Rules can&apos;t add up to more than your monthly salary.
              </Banner>
            ) : (
              <Banner tone="attention" title={`Still ${overText(allocation, currency).toLowerCase()}`}>
                This change doesn&apos;t add to your allocation, so you can save it. Reduce a Split Rule before your next Payday.
              </Banner>
            )
          )}
          {method === "percentage" && <Banner tone="info">{PERCENT_NOTE}</Banner>}
        </form>
      </DialogContent>
    </Dialog>
  );
}
