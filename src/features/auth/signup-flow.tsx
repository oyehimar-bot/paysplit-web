"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Banner } from "@/components/ui/banner";
import { Button, buttonVariants } from "@/components/ui/button";
import { CheckIcon } from "@/components/ui/icons";
import { Field } from "@/components/ui/field";
import { Input, PasswordInput } from "@/components/ui/input";
import {
  getErrorMessage,
  isApiError,
  resendEmailCode,
  setPassword,
  signup,
  verifyEmail,
} from "@/lib/api";
import { useStartSession } from "@/lib/auth/queries";
import { cn } from "@/lib/utils";
import { AuthActions, AuthHeader, CodeInput, ResendButton, StepFocusScope, StepHeading, StepIndicator } from "./auth-ui";
import { useAuthFlow } from "./flow-context";
import {
  PASSWORD_HINT,
  codeSchema,
  newPasswordSchema,
  signupDetailsSchema,
  type CodeValues,
  type NewPasswordValues,
  type SignupDetailsValues,
} from "./schemas";
import { useCountdown } from "./use-countdown";

type Step = "details" | "verify" | "password" | "welcome";
type Notice = "setup-incomplete" | "token-expired" | null;

const STEPS = ["Your details", "Verify your email", "Create a password"];
const STEP_INDEX: Record<Step, number> = { details: 0, verify: 1, password: 2, welcome: 2 };
/** Used when the API does not return resendAvailableInSeconds (assumption). */
export const DEFAULT_RESEND_SECONDS = 60;

export function SignupFlow() {
  const startSession = useStartSession();
  const { pendingVerification, setPendingVerification } = useAuthFlow();

  const [initialStep] = useState<Step>(pendingVerification ? "verify" : "details");
  const [step, setStep] = useState<Step>(initialStep);
  const [email, setEmail] = useState(pendingVerification?.email ?? "");
  const [firstName, setFirstName] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(
    pendingVerification?.reason === "setup-incomplete" ? "setup-incomplete" : null,
  );
  // ADR-0001: the setupToken lives in React memory only. Never persisted.
  const [setupToken, setSetupToken] = useState<string | null>(null);
  const countdown = useCountdown(
    pendingVerification ? (pendingVerification.resendAvailableInSeconds ?? DEFAULT_RESEND_SECONDS) : 0,
  );

  return (
    <StepFocusScope initialStep={initialStep} focusInitial={pendingVerification !== null}>
      <div className="flex flex-col gap-6">
        {step !== "welcome" && <StepIndicator steps={STEPS} current={STEP_INDEX[step]} />}

        {step === "details" && (
          <DetailsStep
            defaultEmail={email}
            onDone={(values, resendIn) => {
              setEmail(values.email);
              setFirstName(values.firstName);
              setNotice(null);
              countdown.start(resendIn ?? DEFAULT_RESEND_SECONDS);
              setStep("verify");
            }}
          />
        )}

        {step === "verify" && (
          <VerifyStep
            email={email}
            notice={notice}
            countdown={countdown}
            onVerified={(token) => {
              setSetupToken(token);
              setNotice(null);
              setStep("password");
            }}
            onChangeEmail={() => {
              setPendingVerification(null);
              setNotice(null);
              setStep("details");
            }}
          />
        )}

        {step === "password" && setupToken && (
          <PasswordStep
            setupToken={setupToken}
            onDone={(session) => {
              startSession(session, { rememberMe: pendingVerification?.rememberMe ?? false });
              setSetupToken(null);
              setPendingVerification(null);
              setFirstName(session.user?.firstName ?? firstName);
              setStep("welcome");
            }}
            onTokenExpired={() => {
              setSetupToken(null);
              setNotice("token-expired");
              setStep("verify");
            }}
          />
        )}

        {step === "welcome" && <WelcomeStep firstName={firstName} />}
      </div>
    </StepFocusScope>
  );
}

// ---- Step 1 -------------------------------------------------------------------

function DetailsStep({
  defaultEmail,
  onDone,
}: {
  defaultEmail: string;
  onDone: (values: SignupDetailsValues, resendIn: number | null) => void;
}) {
  const form = useForm<SignupDetailsValues>({
    resolver: zodResolver(signupDetailsSchema),
    defaultValues: { firstName: "", lastName: "", email: defaultEmail },
  });
  const { errors } = form.formState;

  const mutation = useMutation({
    mutationFn: signup,
    onSuccess: (result, values) => onDone(values, result.resendAvailableInSeconds),
    onError: (error) => {
      if (isApiError(error) && error.status === 409) {
        form.setError("email", { message: "An account with this email already exists. Log in instead." });
      }
    },
  });
  const showBanner = mutation.isError && !(isApiError(mutation.error) && mutation.error.status === 409);

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((values) => !mutation.isPending && mutation.mutate(values))}
      className="flex flex-col gap-5"
    >
      <AuthHeader step="details" title="Create an account">
        Enter your details and we&apos;ll email you a 6-digit code.
      </AuthHeader>

      {showBanner && (
        <Banner tone="danger" role="alert" title="We couldn't create your account">
          {getErrorMessage(mutation.error, { 409: "An account with this email already exists. Log in instead." })}
        </Banner>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="firstName" label="First name" error={errors.firstName?.message}>
          {(control) => (
            <Input {...control} autoComplete="given-name" placeholder="Enter first name" {...form.register("firstName")} />
          )}
        </Field>
        <Field id="lastName" label="Last name" error={errors.lastName?.message}>
          {(control) => (
            <Input {...control} autoComplete="family-name" placeholder="Enter last name" {...form.register("lastName")} />
          )}
        </Field>
      </div>
      <Field id="email" label="Email" error={errors.email?.message}>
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
        <Button type="submit" block size="lg" loading={mutation.isPending} loadingLabel="Creating your account…">
          Continue
        </Button>
        <p className="text-center text-sm text-fg-secondary">
          Already have an account? <Link href="/login" className="font-semibold">Log in</Link>
        </p>
      </AuthActions>
    </form>
  );
}

// ---- Step 2 -------------------------------------------------------------------

function VerifyStep({
  email,
  notice,
  countdown,
  onVerified,
  onChangeEmail,
}: {
  email: string;
  notice: Notice;
  countdown: ReturnType<typeof useCountdown>;
  onVerified: (setupToken: string) => void;
  onChangeEmail: () => void;
}) {
  const form = useForm<CodeValues>({ resolver: zodResolver(codeSchema), defaultValues: { code: "" } });
  const { errors } = form.formState;
  const code = useWatch({ control: form.control, name: "code" });
  const [resentTo, setResentTo] = useState<string | null>(null);

  const verify = useMutation({
    // Hand the setupToken straight to React state; the mutation result holds
    // no secret, so it never sits in TanStack's mutation cache.
    mutationFn: async (values: CodeValues) => {
      const { setupToken } = await verifyEmail({ email, code: values.code });
      onVerified(setupToken);
    },
    onError: (error) => {
      if (isApiError(error) && error.status === 401) {
        form.setError("code", { message: "That code is wrong or has expired. Check your latest email or resend a code." });
      }
    },
  });

  const resend = useMutation({
    mutationFn: () => resendEmailCode(email),
    onSuccess: (result) => {
      // The button is disabled during the countdown, which would drop its focus.
      form.setFocus("code");
      countdown.start(result.resendAvailableInSeconds ?? DEFAULT_RESEND_SECONDS);
      setResentTo(email);
    },
  });

  const verifyBanner = verify.isError && !(isApiError(verify.error) && verify.error.status === 401);

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((values) => !verify.isPending && verify.mutate(values))}
      className="flex flex-col gap-5"
    >
      <AuthHeader step="verify" title="Check your email">
        We&apos;ve sent a code to <strong className="font-semibold text-fg">{email}</strong>
      </AuthHeader>

      {notice === "setup-incomplete" && (
        <Banner tone="attention" role="status" title="Finish setting up your account to log in.">
          We&apos;ve emailed you a new verification code.
        </Banner>
      )}
      {notice === "token-expired" && (
        <Banner tone="attention" role="alert" title="Your verification expired">
          Enter a new code to continue. You can resend one below.
        </Banner>
      )}
      {verifyBanner && (
        <Banner tone="danger" role="alert" title="We couldn't verify your code">
          {getErrorMessage(verify.error, { 401: "That code is wrong or has expired. Check it, or ask for a new one." })}
        </Banner>
      )}
      {resend.isError && (
        <Banner tone="danger" role="alert" title="We couldn't resend the code">
          {getErrorMessage(resend.error)}
        </Banner>
      )}

      <Field id="code" label="Verification code" error={errors.code?.message}>
        {(control) => <CodeInput {...control} value={code} {...form.register("code")} />}
      </Field>

      <ResendButton remaining={countdown.remaining} pending={resend.isPending} onResend={() => resend.mutate()} />

      <AuthActions>
        <Button type="submit" block size="lg" loading={verify.isPending} loadingLabel="Verifying…">
          Verify email
        </Button>
        <Button variant="ghost" size="sm" className="self-center" onClick={onChangeEmail}>
          Use a different email
        </Button>
      </AuthActions>
      <p role="status" className="sr-only">
        {resentTo ? `We sent a new code to ${resentTo}.` : ""}
      </p>
    </form>
  );
}

// ---- Step 3 -------------------------------------------------------------------

function PasswordStep({
  setupToken,
  onDone,
  onTokenExpired,
}: {
  setupToken: string;
  onDone: (session: Awaited<ReturnType<typeof setPassword>>) => void;
  onTokenExpired: () => void;
}) {
  const form = useForm<NewPasswordValues>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });
  const { errors } = form.formState;

  const mutation = useMutation({
    mutationFn: async (values: NewPasswordValues) => onDone(await setPassword(values, setupToken)),
    onError: (error) => {
      if (isApiError(error) && error.status === 401) onTokenExpired();
    },
  });
  const alreadySet = isApiError(mutation.error) && mutation.error.status === 409;

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((values) => !mutation.isPending && mutation.mutate(values))}
      className="flex flex-col gap-5"
    >
      <AuthHeader step="password" title="Create your password">
        You&apos;ll use it with your email to log in.
      </AuthHeader>

      {mutation.isError && (
        <Banner
          tone="danger"
          role="alert"
          title={alreadySet ? "Your password is already set" : "We couldn't save your password"}
          action={alreadySet ? <Link href="/login">Log in instead</Link> : undefined}
        >
          {alreadySet ? "This account is ready to use." : getErrorMessage(mutation.error, { 401: "Your sign-up link has expired. Start sign-up again." })}
        </Banner>
      )}

      <Field id="password" label="Password" hint={PASSWORD_HINT} error={errors.password?.message}>
        {(control) => <PasswordInput {...control} autoComplete="new-password" {...form.register("password")} />}
      </Field>
      <Field id="confirmPassword" label="Confirm password" error={errors.confirmPassword?.message}>
        {(control) => (
          <PasswordInput {...control} autoComplete="new-password" {...form.register("confirmPassword")} />
        )}
      </Field>

      <AuthActions>
        <Button type="submit" block size="lg" loading={mutation.isPending} loadingLabel="Saving your password…">
          Create password
        </Button>
      </AuthActions>
    </form>
  );
}

// ---- Done ---------------------------------------------------------------------

const NEXT_STEPS = [
  { label: "Step 1", title: "Profile & Identity Verification", detail: "Biometric liveness" },
  { label: "Step 2", title: "Setup Checklist", detail: "Income, wallets & rules" },
];

/** Figma "Welcome to PaySplit" modal: "Go to Dashboard" (secondary) and "Continue to KYC" (primary). */
function WelcomeStep({ firstName }: { firstName: string | null }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="mb-2 flex size-28 items-center justify-center rounded-(--radius-full) bg-[linear-gradient(to_bottom,var(--hero-bg),var(--color-action-primary))] text-fg-inverse">
          <CheckIcon width={56} height={56} strokeWidth={3} />
        </span>
        <StepHeading step="welcome">{firstName ? `Welcome to PaySplit, ${firstName}` : "Welcome to PaySplit"}</StepHeading>
        <p className="max-w-md text-sm text-fg-secondary">
          Your account and security credentials are confirmed. Next, verify your identity and set up your
          salary partitions in under 3 minutes.
        </p>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2">
        {NEXT_STEPS.map((item) => (
          <li key={item.title} className="flex flex-col gap-1 rounded-(--radius-lg) border border-line p-4">
            <span className="mb-1 w-fit rounded-(--radius-full) bg-sunken px-2 py-0.5 text-xs font-medium text-fg-secondary">
              {item.label}
            </span>
            <span className="font-semibold text-fg">{item.title}</span>
            <span className="text-sm text-fg-secondary">{item.detail}</span>
          </li>
        ))}
      </ol>
      <AuthActions>
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <Link href="/dashboard" className={cn(buttonVariants({ variant: "secondary", size: "lg", block: true }), "no-underline")}>
            Go to Dashboard
          </Link>
          <Link href="/kyc" className={cn(buttonVariants({ size: "lg", block: true }), "no-underline hover:text-on-brand")}>
            Continue to KYC
          </Link>
        </div>
      </AuthActions>
    </div>
  );
}
