import { apiRequest } from "./client";
import { adapter, get, isRecord, readDate, readMinor, readNumber, readString, readText, type Ctx } from "./normalize";

// ---- GET /kyc/status (also returned by PUT /kyc/profile) ------------------------

export const KYC_STEPS = ["profile", "identity", "liveness"] as const;
export type KycStep = (typeof KYC_STEPS)[number];

export interface KycStatus {
  /** not_started | in_progress | pending_review | action_required | approved | rejected | (unknown string) */
  status: string;
  /** Step to resume at; null once there is nothing left to do. */
  currentStep: KycStep | null;
  countryCode: string | null;
  phoneNumber: string | null;
  /** Why the last attempt failed: a code or the API's own text. Show it through `reasonCopy`, never as it is. */
  reason: string | null;
  identity: KycCheck;
  liveness: KycCheck;
}

/** What the API says about one check: `steps.identity` or `steps.liveness`. */
export interface KycCheck {
  reason: string | null;
  attemptsRemaining: number | null;
  /** When the Customer can try again. */
  retryAt: string | null;
}

const STEP_BY_NAME: Record<string, KycStep> = {
  profile: "profile",
  profilebasics: "profile",
  basics: "profile",
  country: "profile",
  identity: "identity",
  id: "identity",
  document: "identity",
  verification: "identity",
  liveness: "liveness",
  selfie: "liveness",
  biometric: "liveness",
};

function toStep(value: unknown): KycStep | null | undefined {
  if (typeof value === "number" && value >= 1 && value <= 3) return KYC_STEPS[value - 1];
  if (typeof value === "number") return null;
  if (typeof value === "string") {
    const key = value.replace(/[^a-z0-9]/gi, "").toLowerCase();
    if (/^[123]$/.test(key)) return KYC_STEPS[Number(key) - 1];
    if (["done", "complete", "completed", "approved", "review", "pendingreview"].includes(key)) return null;
    return STEP_BY_NAME[key];
  }
  return undefined;
}

export const KYC_STATUSES = ["not_started", "in_progress", "pending_review", "action_required", "approved", "rejected"] as const;
export const SALARY_ACCOUNT_STATUSES = ["not_issued", "pending", "active", "failed", "closed"] as const;

/**
 * The core status must be present and recognised. An empty 200, `{}` or an
 * unknown value fails the parse (INVALID_RESPONSE) rather than defaulting to
 * "not started", which would send a verified Customer back to step 1.
 */
function readStatus(source: unknown, paths: readonly string[], allowed: readonly string[], ctx: Ctx, label: string) {
  const status = readString(source, paths)?.toLowerCase() ?? null;
  if (status === null || !allowed.includes(status)) {
    ctx.addIssue({ code: "custom", message: `${label} is missing or not a recognised status` });
    return "unknown";
  }
  return status;
}

function checkFrom(source: unknown, step: "identity" | "liveness"): KycCheck {
  return {
    reason: readText(source, [`steps.${step}.failureReason`, `steps.${step}.reason`]),
    attemptsRemaining: readNumber(source, [`steps.${step}.attemptsRemaining`]),
    retryAt: readDate(source, [`steps.${step}.retryAvailableAt`]),
  };
}

function normalizeKycStatus(raw: unknown, ctx: Ctx): KycStatus {
  const source = isRecord(raw) && isRecord(raw.kyc) ? raw.kyc : raw;
  const status = readStatus(source, ["status", "kycStatus", "state"], KYC_STATUSES, ctx, "kyc.status");
  let currentStep = toStep(get(source, "currentStep") ?? get(source, "step"));
  if (currentStep === undefined) {
    // Derive from per-step statuses when currentStep is missing.
    const steps = get(source, "steps");
    currentStep = "profile";
    if (isRecord(steps)) {
      const done = (name: string) => {
        const value = get(steps, name);
        const text = isRecord(value) ? readString(value, ["status"]) : typeof value === "string" ? value : null;
        return value === true || (text !== null && ["completed", "complete", "done", "passed", "approved"].includes(text));
      };
      currentStep = !done("profile") ? "profile" : !done("identity") ? "identity" : !done("liveness") ? "liveness" : null;
    }
  }
  if (status === "approved" || status === "pending_review") currentStep = null;
  const identity = checkFrom(source, "identity");
  const liveness = checkFrom(source, "liveness");

  return {
    status,
    currentStep,
    countryCode: readString(source, [
      "countryCode",
      "country.code",
      "profile.countryCode",
      "steps.profile.countryCode",
      "country",
    ]),
    phoneNumber: readString(source, ["phoneNumber", "profile.phoneNumber", "steps.profile.phoneNumber"]),
    reason: readText(source, ["reason", "rejectionReason", "message"]) ?? liveness.reason ?? identity.reason,
    identity,
    liveness,
  };
}

export const kycStatusSchema = adapter(normalizeKycStatus);

// ---- GET /salary-account ---------------------------------------------------------

export interface SalaryAccount {
  /** not_issued | pending | active | failed | closed | (unknown string) */
  status: string;
  balance: number | null;
  currency: string | null;
  accountNumber: string | null;
  bankName: string | null;
  accountName: string | null;
  actionRequired: string | null;
  reason: string | null;
}

const ACCOUNT_PATHS = ["", "accounts.0.", "fundingAccounts.0.", "virtualAccount.", "account."] as const;
const fromAccounts = (field: string) => ACCOUNT_PATHS.map((prefix) => `${prefix}${field}`);

function normalizeSalaryAccount(raw: unknown, ctx: Ctx): SalaryAccount {
  const source = isRecord(raw) && isRecord(raw.salaryAccount) ? raw.salaryAccount : raw;
  return {
    status: readStatus(source, ["status"], SALARY_ACCOUNT_STATUSES, ctx, "salaryAccount.status"),
    balance: readMinor(source, ["balance", "availableBalance"], ctx, "salaryAccount.balance"),
    currency: readString(source, ["currency", ...fromAccounts("currency")]),
    accountNumber: readString(source, fromAccounts("accountNumber")),
    bankName: readString(source, fromAccounts("bankName")),
    accountName: readText(source, fromAccounts("accountName")),
    actionRequired: readString(source, ["actionRequired"]),
    reason: readText(source, ["failureReason", "reason"]),
  };
}

export const salaryAccountSchema = adapter(normalizeSalaryAccount);

/**
 * Liveness may answer with the KYC status and/or the Salary Account. A missing
 * status is `null` (unknown), never "approved": the UI then re-reads
 * GET /kyc/status before telling the Customer anything.
 */
export const livenessResultSchema = adapter((raw) => ({
  status: readString(raw, ["status", "kyc.status", "kycStatus"])?.toLowerCase() ?? null,
  reason: readText(raw, ["failureReason", "reason", "rejectionReason", "kyc.reason"]),
  approvedAt: readDate(raw, ["approvedAt", "kyc.approvedAt"]),
}));

/** Identity steps: we don't read the body beyond the optional KYC status. */
export const identityResultSchema = adapter((raw) => ({
  status: readString(raw, ["status", "kyc.status"])?.toLowerCase() ?? null,
  reason: readText(raw, ["failureReason", "reason", "rejectionReason", "kyc.reason"]),
}));

// ---- Request DTOs + endpoints ------------------------------------------------------

export interface UpdateKycProfileDto {
  countryCode: string;
  phoneNumber: string;
}
export type NigeriaIdentityMethod = "bvn" | "nin";
export interface NigeriaIdentityDto {
  method: NigeriaIdentityMethod;
  idNumber: string;
}
export type InternationalDocumentType = "passport" | "drivers_license";

export const getKycStatus = (signal?: AbortSignal) => apiRequest("/kyc/status", { schema: kycStatusSchema, signal });

export const putKycProfile = (dto: UpdateKycProfileDto) =>
  apiRequest("/kyc/profile", { method: "PUT", body: dto, schema: kycStatusSchema });

export const postNigeriaIdentity = (dto: NigeriaIdentityDto) =>
  apiRequest("/kyc/identity/nigeria", { method: "POST", body: dto, schema: identityResultSchema });

export function postInternationalIdentity(documentType: InternationalDocumentType, front: Blob, back?: Blob | null) {
  const form = new FormData();
  form.append("documentType", documentType);
  form.append("front", front, fileName(front, "front"));
  if (back) form.append("back", back, fileName(back, "back"));
  return apiRequest("/kyc/identity/international", { method: "POST", body: form, schema: identityResultSchema });
}

export function postLiveness(selfie: Blob) {
  const form = new FormData();
  form.append("selfie", selfie, fileName(selfie, "selfie"));
  return apiRequest("/kyc/liveness", { method: "POST", body: form, schema: livenessResultSchema });
}

export const getSalaryAccount = (signal?: AbortSignal) =>
  apiRequest("/salary-account", { schema: salaryAccountSchema, signal });

export const postSalaryAccountIdentity = (dto: NigeriaIdentityDto) =>
  apiRequest("/salary-account/identity", { method: "POST", body: dto, schema: salaryAccountSchema });

/** A fixed name: the Customer's own file name can carry PII. */
function fileName(blob: Blob, base: string) {
  return `${base}.${blob.type === "image/png" ? "png" : "jpg"}`;
}
