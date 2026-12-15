"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  type InternationalDocumentType,
  type KycCheck,
  type KycCountry,
  postInternationalIdentity,
  postNigeriaIdentity,
  reasonCopy,
} from "@/lib/api";
import { formatDate } from "@/features/dashboard/widget";
import { nigeriaIdSchema } from "./add-identity-dialog";
import { IdMethodRadios, RadioCards, type RadioOption } from "./id-method-radios";
import { ImageFileField, type PreparedImage, useRevokeOnChange } from "./image-file-field";
import { kycErrorMessage } from "./kyc-errors";
import { kycKeys } from "./queries";

interface StepProps {
  country: KycCountry;
  check: KycCheck;
  onDone: () => void;
}

/** Step 2 — region router: Nigeria uses BVN/NIN, everyone else uploads a passport or driver's licence. */
export function IdentityStep(props: StepProps) {
  return props.country.region === "nigeria" ? <NigeriaIdentity {...props} /> : <InternationalIdentity {...props} />;
}

const RETRY_TIME: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" };

/** Attempts left and the next retry time, both as the API gives them. */
export function Attempts({ check, what }: { check: KycCheck; what: string }) {
  const count = check.attemptsRemaining;
  const retryAt = formatDate(check.retryAt, RETRY_TIME);
  if (count !== null && count <= 0) {
    return (
      <Banner tone="attention" title="No attempts left right now">
        You&apos;ve used your {what} attempts. Try again {retryAt ? `after ${retryAt} (Lagos time)` : "tomorrow"}, or contact support if you need help sooner.
      </Banner>
    );
  }
  if (count === null) return retryAt ? <p className="text-sm text-fg-secondary">You can try again after {retryAt} (Lagos time).</p> : null;
  return (
    <p className="text-sm text-fg-secondary">
      {count === 1 ? "1 attempt left today." : `${count} attempts left today.`}
    </p>
  );
}

export const noAttemptsLeft = (count: number | null) => count !== null && count <= 0;

/**
 * Identity success bodies may carry a KYC status. A rejected status must not
 * move the Customer on to the selfie; a missing one is fine
 * because the selfie step re-checks the final status.
 */
function identityRejection(result: { status: string | null; reason: string | null }) {
  return result.status === "rejected" ? (reasonCopy(result.reason) ?? "Check that the details match your ID exactly, then try again.") : null;
}

function NigeriaIdentity({ check, onDone }: StepProps) {
  const id = useId();
  const queryClient = useQueryClient();
  const form = useForm<z.infer<typeof nigeriaIdSchema>>({
    resolver: zodResolver(nigeriaIdSchema),
    defaultValues: { method: "bvn", idNumber: "" },
  });
  const method = useWatch({ control: form.control, name: "method" });
  const [rejected, setRejected] = useState<string | null>(null);
  const submit = useMutation({
    mutationFn: postNigeriaIdentity,
    onMutate: () => setRejected(null),
    onSuccess: (result) => {
      const reason = identityRejection(result);
      if (reason) setRejected(reason);
      else onDone();
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: kycKeys.status }),
  });

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={form.handleSubmit((values) => {
        if (!noAttemptsLeft(check.attemptsRemaining)) submit.mutate({ method: values.method, idNumber: values.idNumber });
      })}
    >
      {(submit.isError || rejected) && (
        <Banner tone="danger" role="alert" title="We couldn't verify your ID">
          {rejected ?? kycErrorMessage(submit.error, "identity")}
        </Banner>
      )}
      <IdMethodRadios control={form.control} name="method" error={form.formState.errors.method?.message} />
      <Field
        id={`${id}-number`}
        label={method === "nin" ? "NIN" : "BVN"}
        hint="11 digits. The name on it must match your PaySplit account."
        error={form.formState.errors.idNumber?.message}
      >
        {(control) => (
          <Input {...control} {...form.register("idNumber")} inputMode="numeric" autoComplete="off" spellCheck={false} />
        )}
      </Field>
      <Attempts check={check} what="ID check" />
      <Button type="submit" loading={submit.isPending} loadingLabel="Checking your ID…" disabled={noAttemptsLeft(check.attemptsRemaining)} className="self-start">
        Verify ID
      </Button>
    </form>
  );
}

const DOCUMENT_OPTIONS: Record<InternationalDocumentType, RadioOption> = {
  passport: { value: "passport", label: "Passport", hint: "Photo page only" },
  drivers_license: { value: "drivers_license", label: "Driver's licence", hint: "Front and back" },
};

const internationalSchema = z.object({ documentType: z.enum(["passport", "drivers_license"]) });

function InternationalIdentity({ country, check, onDone }: StepProps) {
  const queryClient = useQueryClient();
  const allowed = (["passport", "drivers_license"] as const).filter((t) => country.methods.length === 0 || country.methods.includes(t));
  const form = useForm<z.infer<typeof internationalSchema>>({
    resolver: zodResolver(internationalSchema),
    defaultValues: { documentType: allowed[0] ?? "passport" },
  });
  const documentType = useWatch({ control: form.control, name: "documentType" });
  const [front, setFront] = useState<PreparedImage | null>(null);
  const [back, setBack] = useState<PreparedImage | null>(null);
  useRevokeOnChange(front);
  useRevokeOnChange(back);
  const [fileErrors, setFileErrors] = useState<{ front?: string; back?: string }>({});
  const [rejected, setRejected] = useState<string | null>(null);
  // Photos belong to one document type: switching clears them so a licence
  // photo is never sent as a passport.
  const [photosFor, setPhotosFor] = useState(documentType);
  const [switchNote, setSwitchNote] = useState("");
  if (photosFor !== documentType) {
    setPhotosFor(documentType);
    if (front || back) {
      setSwitchNote(
        documentType === "passport" ? "Photos cleared. Upload your passport photo page." : "Photos cleared. Upload the front and back of your licence.",
      );
    }
    setFront(null);
    setBack(null);
    setFileErrors({});
  }
  const submit = useMutation({
    mutationFn: (input: { documentType: InternationalDocumentType; front: Blob; back: Blob | null }) =>
      postInternationalIdentity(input.documentType, input.front, input.back),
    onMutate: () => setRejected(null),
    onSuccess: (result) => {
      const reason = identityRejection(result);
      if (reason) setRejected(reason);
      else onDone();
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: kycKeys.status }),
  });
  const needsBack = documentType === "drivers_license";

  return (
    <form
      noValidate
      className="flex flex-col gap-5"
      onSubmit={form.handleSubmit((values) => {
        const missing = {
          front: front ? undefined : "Add a photo of the front.",
          back: needsBack && !back ? "Add a photo of the back of your licence." : undefined,
        };
        setFileErrors(missing);
        if (!front || missing.back || noAttemptsLeft(check.attemptsRemaining)) return;
        submit.mutate({ documentType: values.documentType, front: front.blob, back: needsBack ? (back?.blob ?? null) : null });
      })}
    >
      {(submit.isError || rejected) && (
        <Banner tone="danger" role="alert" title="We couldn't accept this document">
          {rejected ?? kycErrorMessage(submit.error, "identity")}
        </Banner>
      )}
      <RadioCards control={form.control} name="documentType" legend="Document type" options={allowed.map((t) => DOCUMENT_OPTIONS[t])} />
      <p role="status" className="text-sm text-fg-secondary empty:hidden">
        {switchNote}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <ImageFileField
          label={needsBack ? "Front of licence" : "Passport photo page"}
          hint="JPG or PNG. Larger photos are shrunk to 2 MB."
          value={front}
          onChange={(image) => {
            setFront(image);
            setSwitchNote("");
            setFileErrors((e) => ({ ...e, front: undefined }));
          }}
          error={fileErrors.front}
          capture="environment"
        />
        {needsBack && (
          <ImageFileField
            label="Back of licence"
            hint="JPG or PNG. Larger photos are shrunk to 2 MB."
            value={back}
            onChange={(image) => {
              setBack(image);
              setFileErrors((e) => ({ ...e, back: undefined }));
            }}
            error={fileErrors.back}
            capture="environment"
          />
        )}
      </div>
      <p className="text-sm text-fg-secondary">Make sure all four corners are visible, with no glare over your name or photo.</p>
      <Attempts check={check} what="ID check" />
      <Button type="submit" loading={submit.isPending} loadingLabel="Uploading…" disabled={noAttemptsLeft(check.attemptsRemaining)} className="self-start">
        Upload document
      </Button>
    </form>
  );
}
