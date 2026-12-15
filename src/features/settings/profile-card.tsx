"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useId, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { CircleAlertIcon, LockIcon } from "@/components/ui/icons";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { nameField } from "@/features/auth/schemas";
import { formatDate } from "@/features/dashboard/widget";
import { toPreparedImage, useRevokeOnChange, type PreparedImage } from "@/features/kyc/image-file-field";
import { ImageError, prepareProfileImage, PROFILE_IMAGE_TYPES } from "@/features/kyc/image-utils";
import { useKycStatus } from "@/features/kyc/queries";
import { getErrorMessage, isApiError, type Profile, type UpdateProfileDto } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useProfile, useRemoveProfileImage, useSaveProfile, useSaveProfileImage } from "./queries";
import { SettingsCard, SettingsSkeleton } from "./settings-card";

export function ProfileCard() {
  const profile = useProfile();
  const kyc = useKycStatus();

  return (
    <SettingsCard title="Profile">
      {profile.isPending || kyc.isPending ? (
        <SettingsSkeleton label="Loading your profile…" />
      ) : profile.isLoadingError ? (
        <ErrorState title="We couldn't load your profile" error={profile.error} onRetry={() => void profile.refetch()} retrying={profile.isRefetching} />
      ) : profile.data ? (
        <>
          <Photo profile={profile.data} />
          <AccountFacts profile={profile.data} />
          {/* If the KYC status can't be read, the API still answers 409 NAME_LOCKED. */}
          <DetailsForm profile={profile.data} approved={profile.data.nameLocked || kyc.data?.status === "approved"} />
        </>
      ) : null}
    </SettingsCard>
  );
}

function AccountFacts({ profile }: { profile: Profile }) {
  const facts: [string, string][] = [
    ["Account ID", profile.accountId ?? "Not available"],
    ["Member since", formatDate(profile.memberSince, { month: "long", year: "numeric" }) ?? "Not available"],
    ["Tier", profile.tier ?? "Not available"],
  ];
  return (
    <dl className="grid gap-4 text-sm sm:grid-cols-3">
      {facts.map(([term, value]) => (
        <div key={term} className="min-w-0">
          <dt className="text-fg-secondary">{term}</dt>
          <dd className="font-medium break-words text-fg">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---- Photo ------------------------------------------------------------------------

const initialsOf = ({ firstName, lastName, email }: Profile) =>
  (firstName.charAt(0) + lastName.charAt(0) || email?.charAt(0) || "?").toUpperCase();

function Photo({ profile }: { profile: Profile }) {
  const id = useId();
  const upload = useSaveProfileImage();
  const remove = useRemoveProfileImage();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What was just uploaded, until the page is left: the stored photo may take a moment to appear. */
  const [preview, setPreview] = useState<PreparedImage | null>(null);
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  useRevokeOnChange(preview);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const busy = preparing || upload.isPending || remove.isPending;
  const url = preview?.url ?? profile.profileImageUrl;
  const hasPhoto = url !== null;

  const pick = async (file: File) => {
    setError(null);
    setPreparing(true);
    try {
      const blob = await prepareProfileImage(file);
      if (!mounted.current) return;
      await upload.mutateAsync(blob);
      toast.show("Profile photo saved.");
      if (mounted.current) setPreview(toPreparedImage(blob, "profile.jpg"));
    } catch (caught) {
      setError(
        caught instanceof ImageError
          ? caught.message
          : getErrorMessage(caught, { 413: "This photo is too large. Choose one up to 5 MB.", 422: "Use a JPG, PNG or WebP photo." }),
      );
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-4">
      <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded-(--radius-full) bg-brand-subtle text-2xl font-semibold text-fg-brand">
        {hasPhoto && url !== brokenUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a blob preview or the API's own address
          <img src={url} alt="Your profile photo" className="size-full object-cover" onError={() => setBrokenUrl(url)} />
        ) : (
          <span aria-hidden="true">{initialsOf(profile)}</span>
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          <label
            htmlFor={id}
            className={cn(
              "inline-flex min-h-(--target-touch) cursor-pointer items-center rounded-(--button-radius) border border-line-default bg-surface px-4 text-sm font-semibold text-fg hover:bg-hover has-focus-visible:shadow-(--focus-ring)",
              busy && "cursor-progress opacity-60",
            )}
          >
            {preparing || upload.isPending ? "Saving photo…" : hasPhoto ? "Change photo" : "Upload photo"}
            <input
              ref={inputRef}
              id={id}
              type="file"
              className="sr-only"
              accept={PROFILE_IMAGE_TYPES.join(",")}
              aria-describedby={error ? `${id}-error ${id}-hint` : `${id}-hint`}
              aria-invalid={error ? true : undefined}
              onClick={(event) => busy && event.preventDefault()}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file && !busy) void pick(file);
              }}
            />
          </label>
          {hasPhoto && (
            <Button
              variant="ghost"
              loading={remove.isPending}
              loadingLabel="Removing…"
              disabled={busy && !remove.isPending}
              onClick={() => {
                setError(null);
                remove.mutate(undefined, {
                  onSuccess: () => {
                    setPreview(null);
                    toast.show("Profile photo removed.");
                    inputRef.current?.focus(); // this button goes away
                  },
                  onError: (caught) => setError(getErrorMessage(caught)),
                });
              }}
            >
              Remove photo
            </Button>
          )}
        </div>
        {error && (
          <p id={`${id}-error`} role="alert" className="flex items-start gap-1.5 text-sm text-danger">
            <CircleAlertIcon className="mt-0.5 shrink-0" />
            {error}
          </p>
        )}
        <p id={`${id}-hint`} className="text-sm text-fg-muted">JPG, PNG or WebP, up to 5 MB.</p>
      </div>
    </div>
  );
}

// ---- Names and phone --------------------------------------------------------------

const PHONE = /^\+?[\d\s()-]{6,20}$/;
const phoneField = z.string().trim().refine((value) => value === "" || PHONE.test(value), "Enter a valid phone number, like +234 801 234 5678.");
const editableSchema = z.object({ firstName: nameField("first name"), lastName: nameField("last name"), phoneNumber: phoneField });
/** Locked names are never sent, so whatever the API stored is fine. */
const lockedSchema = z.object({ firstName: z.string(), lastName: z.string(), phoneNumber: phoneField });
type Values = z.infer<typeof editableSchema>;
const FIELDS = ["firstName", "lastName", "phoneNumber"] as const;

const toValues = (profile: Profile): Values => ({
  firstName: profile.firstName,
  lastName: profile.lastName,
  phoneNumber: profile.phoneNumber ?? "",
});

function DetailsForm({ profile, approved }: { profile: Profile; approved: boolean }) {
  const id = useId();
  const save = useSaveProfile();
  const [refused, setRefused] = useState(false);
  const [notice, setNotice] = useState<"saved" | "unchanged" | null>(null);
  const locked = approved || refused;
  const stored = toValues(profile);
  const form = useForm<Values>({
    resolver: zodResolver(locked ? lockedSchema : editableSchema),
    defaultValues: stored,
    // Follow the server, but never overwrite what the Customer is typing.
    values: stored,
    resetOptions: { keepDirtyValues: true, keepErrors: true },
  });
  const { errors, dirtyFields } = form.formState;
  void dirtyFields; // subscribed: keepDirtyValues needs them tracked

  useEffect(() => {
    // Approved while typing: a locked field must show the stored name.
    if (approved) for (const field of ["firstName", "lastName"] as const) form.resetField(field);
  }, [approved, form]);

  const submit = form.handleSubmit((values) => {
    setNotice(null);
    save.reset();
    const dto: UpdateProfileDto = {};
    for (const field of FIELDS) {
      if (values[field] !== stored[field] && !(locked && field !== "phoneNumber")) dto[field] = values[field];
    }
    if (dto.phoneNumber === "") {
      form.setError("phoneNumber", { message: "Enter your phone number. You can change it, but not remove it." }, { shouldFocus: true });
      return;
    }
    if (Object.keys(dto).length === 0) return setNotice("unchanged");
    save.mutate(dto, {
      onSuccess: () => {
        // Saved: nothing is unsaved any more, so this form follows the server again.
        form.reset(values, { keepDirtyValues: false });
        setNotice("saved");
      },
      onError: (error) => {
        if (!isApiError(error)) return;
        if (error.code === "NAME_LOCKED") {
          setRefused(true);
          form.resetField("firstName", { defaultValue: stored.firstName });
          form.resetField("lastName", { defaultValue: stored.lastName });
        } else if (error.code === "INVALID_PHONE") {
          form.setError("phoneNumber", { message: getErrorMessage(error) }, { shouldFocus: true });
        }
      },
    });
  });

  const code = isApiError(save.error) ? save.error.code : null;
  const lockedHint = (
    <span className="inline-flex items-start gap-1.5">
      <LockIcon width={16} height={16} aria-hidden="true" className="mt-0.5 shrink-0" />
      Your name is locked after KYC approval.
    </span>
  );
  const nameProps = locked ? { readOnly: true, className: "bg-sunken" } : {};

  return (
    <form noValidate className="flex flex-col gap-5" onSubmit={submit}>
      {notice === "saved" && <Banner tone="success" role="status" title="Profile saved" />}
      {notice === "unchanged" && <Banner tone="info" role="status" title="Nothing to save yet">Change a detail first.</Banner>}
      {save.isError && code === "NAME_LOCKED" && (
        <Banner tone="attention" role="alert" title="Your name is locked after KYC approval">
          Nothing was saved. You can still change your phone number and save again.
        </Banner>
      )}
      {save.isError && code !== "NAME_LOCKED" && code !== "INVALID_PHONE" && (
        <Banner tone="danger" role="alert" title="We couldn't save your profile">{getErrorMessage(save.error)}</Banner>
      )}
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={`${id}-first`} label="First name" hint={locked ? lockedHint : undefined} error={errors.firstName?.message}>
          {(control) => <Input {...control} {...form.register("firstName")} {...nameProps} autoComplete="given-name" />}
        </Field>
        <Field id={`${id}-last`} label="Last name" hint={locked ? lockedHint : undefined} error={errors.lastName?.message}>
          {(control) => <Input {...control} {...form.register("lastName")} {...nameProps} autoComplete="family-name" />}
        </Field>
      </div>
      <Field id={`${id}-email`} label="Email address" hint="You can't change your email address here.">
        {(control) => <Input {...control} type="email" readOnly className="bg-sunken" value={profile.email ?? "Not available"} autoComplete="email" />}
      </Field>
      <Field id={`${id}-phone`} label="Phone number" error={errors.phoneNumber?.message}>
        {(control) => <Input {...control} {...form.register("phoneNumber")} type="tel" inputMode="tel" autoComplete="tel" />}
      </Field>
      <Button type="submit" loading={save.isPending} loadingLabel="Saving…" className="self-start">Save profile</Button>
    </form>
  );
}
