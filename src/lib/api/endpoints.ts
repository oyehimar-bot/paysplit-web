import { apiRequest } from "./client";
import {
  ackSchema,
  categoriesSchema,
  codeSentSchema,
  healthSchema,
  kycCountriesSchema,
  meSchema,
  sessionSchema,
  setupTokenSchema,
} from "./schemas";

// ---- System -----------------------------------------------------------------

export const getHealth = (signal?: AbortSignal) =>
  apiRequest("/health", { schema: healthSchema, auth: "none", signal });

export const getKycCountries = (signal?: AbortSignal) =>
  apiRequest("/kyc/countries", { schema: kycCountriesSchema, signal });

export const getCategories = (signal?: AbortSignal) =>
  apiRequest("/categories", { schema: categoriesSchema, signal });

// ---- Auth (request DTOs mirror docs/openapi.json) ----------------------------

export interface SignupDto {
  firstName: string;
  lastName: string;
  email: string;
}
export interface VerifyCodeDto {
  email: string;
  code: string;
}
export interface SetPasswordDto {
  password: string;
  confirmPassword: string;
}
export interface LoginDto {
  email: string;
  password: string;
  rememberMe: boolean;
}
export interface ResetPasswordDto {
  email: string;
  newPassword: string;
}

export const signup = (dto: SignupDto) =>
  apiRequest("/auth/signup", { method: "POST", body: dto, auth: "none", schema: codeSentSchema });

export const verifyEmail = (dto: VerifyCodeDto) =>
  apiRequest("/auth/email/verify", { method: "POST", body: dto, auth: "none", schema: setupTokenSchema });

export const resendEmailCode = (email: string) =>
  apiRequest("/auth/email/resend", { method: "POST", body: { email }, auth: "none", schema: codeSentSchema });

/** The setupToken is passed in from React state; it is never read from storage. */
export const setPassword = (dto: SetPasswordDto, setupToken: string) =>
  apiRequest("/auth/password/set", {
    method: "POST",
    body: dto,
    auth: { bearer: setupToken },
    schema: sessionSchema,
  });

export const login = (dto: LoginDto) =>
  apiRequest("/auth/login", { method: "POST", body: dto, auth: "none", schema: sessionSchema });

export const getMe = (signal?: AbortSignal) => apiRequest("/auth/me", { schema: meSchema, signal });

/** Revokes `token` (captured before the local sign-out cleared it). */
export const logout = (token: string, timeoutMs?: number) =>
  apiRequest("/auth/logout", { method: "POST", schema: ackSchema, auth: { bearer: token }, timeoutMs });

export const forgotPassword = (email: string) =>
  apiRequest("/auth/password/forgot", { method: "POST", body: { email }, auth: "none", schema: ackSchema });

export const verifyResetCode = (dto: VerifyCodeDto) =>
  apiRequest("/auth/password/verify-code", { method: "POST", body: dto, auth: "none", schema: ackSchema });

export const resetPassword = (dto: ResetPasswordDto) =>
  apiRequest("/auth/password/reset", { method: "POST", body: dto, auth: "none", schema: ackSchema });
