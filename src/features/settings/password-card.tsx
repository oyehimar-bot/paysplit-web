"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/input";
import { PASSWORD_HINT, passwordField } from "@/features/auth/schemas";
import { changePassword, getErrorMessage, isApiError, type ChangePasswordDto } from "@/lib/api";
import { useMe } from "@/lib/auth/queries";
import { beginRotation, cancelRotation, getAccessToken, rotateAccessToken } from "@/lib/auth/token-store";
import { SettingsCard } from "./settings-card";

const schema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: passwordField,
    confirmPassword: z.string().min(1, "Confirm your new password"),
  })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "Passwords don't match" })
  .refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "Your new password must be different from your current one.",
  });
const EMPTY: ChangePasswordDto = { currentPassword: "", newPassword: "", confirmPassword: "" };

type Result = { kind: "saved"; stillLoggedIn: boolean } | { kind: "unknown" } | { kind: "refused"; message: string };

/** True when the API clearly said no, so the old password still counts. */
const isRefusal = (error: unknown) => isApiError(error) && error.status >= 400 && error.status < 500 && error.status !== 408;

export function PasswordCard() {
  const id = useId();
  const client = useQueryClient();
  const me = useMe();
  const [result, setResult] = useState<Result | null>(null);
  const form = useForm<ChangePasswordDto>({ resolver: zodResolver(schema), defaultValues: EMPTY });
  const { errors } = form.formState;

  const change = useMutation({
    gcTime: 0,
    mutationFn: async (dto: ChangePasswordDto) => {
      const sentWith = getAccessToken();
      if (sentWith === null) return { stillLoggedIn: false };
      // The API may end the old token before it answers: from here on, a 401 for it waits.
      beginRotation(sentWith);
      try {
        await client.cancelQueries();
        const session = await changePassword(dto);
        // False when this tab logged out or switched login meanwhile: then the fresh token is dropped.
        return { stillLoggedIn: rotateAccessToken(sentWith, session.accessToken) };
      } catch (error) {
        cancelRotation(sentWith, { unconfirmed: !isRefusal(error) });
        throw error;
      }
    },
    onSuccess: ({ stillLoggedIn }) => {
      form.reset(EMPTY);
      setResult({ kind: "saved", stillLoggedIn });
    },
    onError: (error) => {
      const message = getErrorMessage(error);
      if (isApiError(error) && error.code === "INVALID_CURRENT_PASSWORD") {
        form.setError("currentPassword", { message }, { shouldFocus: true });
      } else if (isApiError(error) && error.code === "PASSWORD_UNCHANGED") {
        form.setError("newPassword", { message }, { shouldFocus: true });
      } else if (isRefusal(error)) {
        form.reset(EMPTY);
        setResult({ kind: "refused", message });
      } else {
        // Timeout, 5xx or an unreadable answer: the password may have changed.
        form.reset(EMPTY);
        setResult({ kind: "unknown" });
      }
    },
    // Reads cancelled above start again, now with the fresh token.
    onSettled: () => void client.invalidateQueries(),
  });

  return (
    <SettingsCard title="Security" description="Changing your password logs you out on your other devices.">
      <form
        noValidate
        className="flex flex-col gap-5"
        onSubmit={form.handleSubmit((values) => {
          if (change.isPending) return;
          setResult(null);
          // Reset afterwards so the passwords don't stay in the mutation's memory.
          change.mutate(values, { onSettled: () => change.reset() });
        })}
      >
        {result?.kind === "saved" && (
          <Banner tone="success" role="status" title="Password changed">
            {result.stillLoggedIn ? "You're still logged in here. Your other devices need the new password." : "Use your new password the next time you log in."}
          </Banner>
        )}
        {result?.kind === "unknown" && (
          <Banner tone="attention" role="alert" title="We couldn't confirm your new password">
            It may have changed. Log out and log in with your new password. If that doesn&apos;t work, use your old one.
          </Banner>
        )}
        {result?.kind === "refused" && (
          <Banner tone="danger" role="alert" title="We couldn't change your password">{result.message}</Banner>
        )}
        {/* Tells password managers which login this belongs to. */}
        <input type="text" name="username" autoComplete="username" value={me.data?.user.email ?? ""} readOnly hidden />
        <Field id={`${id}-current`} label="Current password" error={errors.currentPassword?.message}>
          {(control) => <PasswordInput {...control} autoComplete="current-password" {...form.register("currentPassword")} />}
        </Field>
        <Field id={`${id}-new`} label="New password" hint={PASSWORD_HINT} error={errors.newPassword?.message}>
          {(control) => <PasswordInput {...control} autoComplete="new-password" {...form.register("newPassword")} />}
        </Field>
        <Field id={`${id}-confirm`} label="Confirm new password" error={errors.confirmPassword?.message}>
          {(control) => <PasswordInput {...control} autoComplete="new-password" {...form.register("confirmPassword")} />}
        </Field>
        <Button type="submit" loading={change.isPending} loadingLabel="Changing…" className="self-start">Change password</Button>
      </form>
    </SettingsCard>
  );
}
