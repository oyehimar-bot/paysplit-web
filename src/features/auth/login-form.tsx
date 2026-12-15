"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { Banner } from "@/components/ui/banner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, Label } from "@/components/ui/field";
import { Input, PasswordInput } from "@/components/ui/input";
import { getErrorMessage, isApiError, login } from "@/lib/api";
import { useStartSession } from "@/lib/auth/queries";
import { isPasswordUnconfirmed } from "@/lib/auth/token-store";
import { AuthActions, AuthHeader } from "./auth-ui";
import { useAuthFlow } from "./flow-context";
import { loginSchema, type LoginValues } from "./schemas";

export function LoginForm() {
  const router = useRouter();
  const startSession = useStartSession();
  const { setPendingVerification } = useAuthFlow();

  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "", rememberMe: false },
  });
  const { errors } = form.formState;

  const mutation = useMutation({
    // Store the token inside mutationFn so no token sits in the mutation cache.
    mutationFn: async (values: LoginValues) => {
      startSession(await login(values), { rememberMe: values.rememberMe });
    },
    onSuccess: () => router.replace("/dashboard"),
    onError: (error, values) => {
      // The API has emailed a fresh code: continue signup at email verification.
      if (isApiError(error) && error.code === "ACCOUNT_SETUP_INCOMPLETE") {
        setPendingVerification({
          email: values.email,
          reason: "setup-incomplete",
          resendAvailableInSeconds: null,
          rememberMe: values.rememberMe,
        });
        router.push("/signup");
      }
    },
  });

  const setupIncomplete = isApiError(mutation.error) && mutation.error.code === "ACCOUNT_SETUP_INCOMPLETE";

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit((values) => !mutation.isPending && mutation.mutate(values))}
      className="flex flex-col gap-5"
    >
      <AuthHeader title="Welcome back!">Please enter your details to log in to your account.</AuthHeader>

      {!mutation.isError && isPasswordUnconfirmed() && (
        <Banner tone="attention" role="status" title="We couldn't confirm your new password">
          Log in with your new password. If that doesn&apos;t work, use your old one.
        </Banner>
      )}
      {mutation.isError && !setupIncomplete && (
        <Banner tone="danger" role="alert" title="We couldn't log you in">
          {getErrorMessage(mutation.error, { 401: "Invalid email or password." })}
        </Banner>
      )}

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
      <Field id="password" label="Password" error={errors.password?.message}>
        {(control) => <PasswordInput {...control} autoComplete="current-password" {...form.register("password")} />}
      </Field>

      <div className="flex min-h-(--target-touch) flex-wrap items-center gap-3">
        <Controller
          control={form.control}
          name="rememberMe"
          render={({ field }) => (
            <Checkbox
              id="rememberMe"
              name={field.name}
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
              onBlur={field.onBlur}
              ref={field.ref}
              aria-describedby="rememberMe-hint"
            />
          )}
        />
        <div className="flex flex-col">
          <Label htmlFor="rememberMe">Remember me for 30 days</Label>
          <span id="rememberMe-hint" className="text-xs text-fg-muted">
            Only on a device you trust.
          </span>
        </div>
        <Link href="/forgot-password" className="ml-auto text-sm font-medium no-underline hover:underline">
          Forgot password
        </Link>
      </div>

      <AuthActions>
        <Button type="submit" block size="lg" loading={mutation.isPending} loadingLabel="Logging in…">
          Log in
        </Button>
        <p className="text-center text-sm text-fg-secondary">
          Don&apos;t have an account? <Link href="/signup" className="font-semibold">Sign up</Link>
        </p>
      </AuthActions>
    </form>
  );
}
