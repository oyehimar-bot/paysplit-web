import { z } from "zod";

/** Integer Minor Units only: a float balance fails loudly (ADR-0002/0003). */
export const minorUnitsSchema = z.number().int().refine(Number.isSafeInteger, {
  message: "Minor Unit amount must be a safe integer",
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const ENVELOPE_KEYS = new Set(["data", "message", "success", "statusCode"]);

/**
 * Auth success bodies are undocumented in /docs-json. Accept both a bare
 * object and a `{ data: {...} }` envelope, and treat a truly empty body as
 * `{}`. Anything else that isn't JSON (an HTML captive portal, a proxy page)
 * fails as INVALID_RESPONSE.
 */
export function envelope<S extends z.ZodType>(schema: S) {
  return z.preprocess((value) => {
    if (value === null || value === undefined) return {};
    if (
      isRecord(value) &&
      isRecord(value.data) &&
      Object.keys(value).every((key) => ENVELOPE_KEYS.has(key))
    ) {
      return value.data;
    }
    return value;
  }, schema);
}

// ---- System -----------------------------------------------------------------

export const healthSchema = z.object({
  status: z.string(),
  uptimeSeconds: z.number().nonnegative().optional(),
});
export type Health = z.infer<typeof healthSchema>;

export const kycCountrySchema = z.object({
  code: z.string().length(2),
  name: z.string().min(1),
  dialCode: z.string().min(1),
  currency: z.string().length(3),
  region: z.enum(["nigeria", "international"]),
  methods: z.array(z.string()),
});
export type KycCountry = z.infer<typeof kycCountrySchema>;
export const kycCountriesSchema = z.array(kycCountrySchema);

export const categorySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  slug: z.string().min(1),
});
export type Category = z.infer<typeof categorySchema>;
export const categoriesSchema = z.array(categorySchema);

// ---- Auth -------------------------------------------------------------------
// Strict objects (unknown keys stripped): whatever else the API sends (BVN,
// NIN, hashes, tokens) never reaches the query cache. `onboarding` is
// dropped too: the UI reads onboarding from GET /setup/progress instead.

export const userSchema = z.object({
  id: z.string().min(1),
  email: z.string().min(1),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
});
export type User = z.infer<typeof userSchema>;

/** POST /auth/signup and POST /auth/email/resend. */
export const codeSentSchema = envelope(
  z
    .record(z.string(), z.unknown())
    .refine((value) => Object.keys(value).length > 0, { message: "Expected a non-empty response object" })
    .pipe(z.object({ resendAvailableInSeconds: z.number().int().nonnegative().optional() })),
).transform((value) => ({ resendAvailableInSeconds: value.resendAvailableInSeconds ?? null }));
export type CodeSent = z.infer<typeof codeSentSchema>;

/** POST /auth/email/verify -> short-lived setupToken. */
export const setupTokenSchema = envelope(
  z
    .object({ setupToken: z.string().min(1).optional(), token: z.string().min(1).optional() })
    .refine((value) => Boolean(value.setupToken ?? value.token), { message: "Missing setupToken" }),
).transform((value) => ({ setupToken: (value.setupToken ?? value.token) as string }));

/**
 * POST /auth/login and POST /auth/password/set. The `user` only seeds the
 * /auth/me cache, so an unexpected `user` shape is dropped (GET /auth/me then
 * loads it strictly) rather than failing the login.
 */
export const sessionSchema = envelope(
  z
    .object({
      accessToken: z.string().min(1).optional(),
      token: z.string().min(1).optional(),
      user: userSchema.nullish().catch(null),
    })
    .refine((value) => Boolean(value.accessToken ?? value.token), { message: "Missing accessToken" }),
).transform((value) => ({
  accessToken: (value.accessToken ?? value.token) as string,
  user: value.user ?? null,
}));
export type Session = z.infer<typeof sessionSchema>;

/** GET /auth/me: `{ user, ... }` or the user fields at the root. Needs `id` and `email`. */
export const meSchema = envelope(
  z.union([
    z.object({ user: userSchema }).transform(({ user }) => ({ user })),
    userSchema.transform((user) => ({ user })),
  ]),
);
export type Me = z.infer<typeof meSchema>;

/** Endpoints whose response contents are not used; never cache unknown PII. */
export const ackSchema = z.unknown().transform(() => undefined);
