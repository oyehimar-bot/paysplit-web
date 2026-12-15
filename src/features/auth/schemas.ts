import { z } from "zod";

export const emailField = z
  .string()
  .trim()
  .min(1, "Enter your email address")
  .pipe(z.email("Enter a valid email address, like name@example.com"));

/** SetPasswordDto / ResetPasswordDto rule: 8+ chars with upper, lower, digit and symbol. */
export const passwordField = z
  .string()
  .min(8, "Use at least 8 characters")
  .regex(/[A-Z]/, "Add an uppercase letter")
  .regex(/[a-z]/, "Add a lowercase letter")
  .regex(/\d/, "Add a number")
  .regex(/[^A-Za-z0-9]/, "Add a symbol, like ! or @");

export const PASSWORD_HINT =
  "At least 8 characters, with an uppercase letter, a lowercase letter, a number and a symbol.";

/** Pasted codes may carry spaces or dashes ("123 456"): keep the digits only. */
export const codeField = z
  .string()
  .transform((value) => value.replace(/\D/g, ""))
  .pipe(z.string().regex(/^\d{6}$/, "Enter the 6-digit code from your email"));

export const nameField = (label: string) =>
  z.string().trim().min(1, `Enter your ${label}`).max(50, `Keep your ${label} under 50 characters`);

export const signupDetailsSchema = z.object({
  firstName: nameField("first name"),
  lastName: nameField("last name"),
  email: emailField,
});
export type SignupDetailsValues = z.infer<typeof signupDetailsSchema>;

export const codeSchema = z.object({ code: codeField });
export type CodeValues = z.infer<typeof codeSchema>;

export const newPasswordSchema = z
  .object({ password: passwordField, confirmPassword: z.string().min(1, "Confirm your password") })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords don't match",
  });
export type NewPasswordValues = z.infer<typeof newPasswordSchema>;

export const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password"),
  rememberMe: z.boolean(),
});
export type LoginValues = z.infer<typeof loginSchema>;

export const emailOnlySchema = z.object({ email: emailField });
export type EmailOnlyValues = z.infer<typeof emailOnlySchema>;
