"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Banner } from "@/components/ui/banner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, PasswordInput } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { forgotPassword, getErrorMessage, isApiError, resetPassword, verifyResetCode } from "@/lib/api";
import { AuthActions, AuthHeader, CodeInput, ResendButton, StepFocusScope } from "./auth-ui";
import {
  PASSWORD_HINT,
  codeSchema,
  emailOnlySchema,
  newPasswordSchema,
  type CodeValues,
  type EmailOnlyValues,
  type NewPasswordValues,
} from "./schemas";
import { DEFAULT_RESEND_SECONDS } from "./signup-flow";
import { useCountdown } from "./use-countdown";

type Step = "email" | "code" | "password" | "done";

export function ForgotPasswordFlow() {
  const initialStep: Step = "email";
  const [step, setStep] = useState<Step>(initialStep);
  const [email, setEmail] = useState("");
  const [codeExpired, setCodeExpired] = useState(false);
  const countdown = useCountdown(0);

  return (
    <StepFocusScope initialStep={initialStep}>
      <div className="flex flex-col gap-6">
        {step === "email" && (
          <EmailStep
            defaultEmail={email}
            onSent={(value) => {
              setEmail(value);
              countdown.start(DEFAULT_RESEND_SECONDS);
              setStep("code");
            }}
          />
        )}
        {step === "code" && (
          <CodeStep
            email={email}
            countdown={countdown}
            expired={codeExpired}
            onVerified={() => {
              setCodeExpired(false);
              setStep("password");
            }}
            onChangeEmail={() => setStep("email")}
          />
        )}
        {step === "password" && (
          <NewPasswordStep
            email={email}
            onDone={() => setStep("done")}
            onNotVerified={() => {
              setCodeExpired(true);
              setStep("code");
            }}
          />
        )}
        {step === "done" && (
          <div className="flex flex-col gap-5">
            <AuthHeader step="done" title="Password reset" />
            <Banner tone="success" role="status" title="Your password has been reset">
              Log in with your new password.
            </Banner>
            <AuthActions>
              <Link href="/login" className={cn(buttonVariants({ size: "lg", block: true }), "no-underline hover:text-on-brand")}>
                Go to log in
              </Link>
            </AuthActions>
          </div>
        )}
      </div>
    </StepFocusScope>
  );
}

function EmailStep({ defaultEmail, onSent }: { defaultEmail: string; onSent: (email: string) => void }) {
  const form = useForm<EmailOnlyValues>({
    resolver: zodResolver(emailOnlySchema),
    defaultValues: { email: defaultEmail },
  });
  const mutation = useMutation({
    mutationFn: (values: EmailOnlyValues) => forgotPassword(values.email),
    onSuccess: (_, values) => onSent(values.email),
  });

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((values) => !mutation.isPending && mutation.mutate(values))}
      className="flex flex-col gap-5"
    >
      <AuthHeader step="email" title="Reset your password">
        Enter your email and we&apos;ll send you a 6-digit reset code.
      </AuthHeader>
      {mutation.isError && (
        <Banner tone="danger" role="alert" title="We couldn't send a reset code">
          {getErrorMessage(mutation.error)}
        </Banner>
      )}
      <Field id="email" label="Email" error={form.formState.errors.email?.message}>
        {(control) => (
          <Input
            {...control}
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="Enter your email"
            {...form.register("email")}
          />
        )}
      </Field>
      <AuthActions>
        <Button type="submit" block size="lg" loading={mutation.isPending} loadingLabel="Sending code…">
          Send reset code
        </Button>
        <p className="text-center text-sm text-fg-secondary">
          Remembered it? <Link href="/login" className="font-semibold">Back to log in</Link>
        </p>
      </AuthActions>
    </form>
  );
}

function CodeStep({
  email,
  countdown,
  expired,
  onVerified,
  onChangeEmail,
}: {
  email: string;
  countdown: ReturnType<typeof useCountdown>;
  expired: boolean;
  onVerified: () => void;
  onChangeEmail: () => void;
}) {
  const form = useForm<CodeValues>({ resolver: zodResolver(codeSchema), defaultValues: { code: "" } });
  const code = useWatch({ control: form.control, name: "code" });
  const [resent, setResent] = useState(false);

  const verify = useMutation({
    mutationFn: (values: CodeValues) => verifyResetCode({ email, code: values.code }),
    onSuccess: onVerified,
    onError: (error) => {
      if (isApiError(error) && error.status === 401) {
        form.setError("code", { message: "That code is wrong or has expired. Check your latest email or resend a code." });
      }
    },
  });
  const resend = useMutation({
    mutationFn: () => forgotPassword(email),
    onSuccess: () => {
      form.setFocus("code");
      countdown.start(DEFAULT_RESEND_SECONDS);
      setResent(true);
    },
  });
  const verifyBanner = verify.isError && !(isApiError(verify.error) && verify.error.status === 401);

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((values) => !verify.isPending && verify.mutate(values))}
      className="flex flex-col gap-5"
    >
      <AuthHeader step="code" title="Enter your reset code">
        If an account exists for <strong className="font-semibold text-fg">{email}</strong>, we&apos;ve sent a
        6-digit code to it.
      </AuthHeader>
      {expired && (
        <Banner tone="attention" role="alert" title="Verify your code again">
          Your reset session expired. Enter the latest code to continue.
        </Banner>
      )}
      {verifyBanner && (
        <Banner tone="danger" role="alert" title="We couldn't check your code">
          {getErrorMessage(verify.error, { 401: "That code is wrong or has expired. Check it, or ask for a new one." })}
        </Banner>
      )}
      {resend.isError && (
        <Banner tone="danger" role="alert" title="We couldn't resend the code">
          {getErrorMessage(resend.error)}
        </Banner>
      )}
      <Field id="code" label="Reset code" error={form.formState.errors.code?.message}>
        {(control) => <CodeInput {...control} value={code} {...form.register("code")} />}
      </Field>
      <ResendButton remaining={countdown.remaining} pending={resend.isPending} onResend={() => resend.mutate()} />
      <AuthActions>
        <Button type="submit" block size="lg" loading={verify.isPending} loadingLabel="Checking code…">
          Continue
        </Button>
        <Button variant="ghost" size="sm" className="self-center" onClick={onChangeEmail}>
          Use a different email
        </Button>
      </AuthActions>
      <p role="status" className="sr-only">
        {resent ? `We sent a new code to ${email}.` : ""}
      </p>
    </form>
  );
}

function NewPasswordStep({
  email,
  onDone,
  onNotVerified,
}: {
  email: string;
  onDone: () => void;
  onNotVerified: () => void;
}) {
  const form = useForm<NewPasswordValues>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });
  const { errors } = form.formState;
  const mutation = useMutation({
    mutationFn: (values: NewPasswordValues) => resetPassword({ email, newPassword: values.password }),
    onSuccess: onDone,
    onError: (error) => {
      if (isApiError(error) && error.status === 401) onNotVerified();
    },
  });

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((values) => !mutation.isPending && mutation.mutate(values))}
      className="flex flex-col gap-5"
    >
      <AuthHeader step="password" title="Choose a new password">
        For {email}.
      </AuthHeader>
      {mutation.isError && (
        <Banner tone="danger" role="alert" title="We couldn't reset your password">
          {getErrorMessage(mutation.error, { 401: "Your reset code wasn't verified or has expired. Start again from the reset code step." })}
        </Banner>
      )}
      <Field id="password" label="New password" hint={PASSWORD_HINT} error={errors.password?.message}>
        {(control) => <PasswordInput {...control} autoComplete="new-password" {...form.register("password")} />}
      </Field>
      <Field id="confirmPassword" label="Confirm new password" error={errors.confirmPassword?.message}>
        {(control) => (
          <PasswordInput {...control} autoComplete="new-password" {...form.register("confirmPassword")} />
        )}
      </Field>
      <AuthActions>
        <Button type="submit" block size="lg" loading={mutation.isPending} loadingLabel="Resetting password…">
          Reset password
        </Button>
      </AuthActions>
    </form>
  );
}
