import { apiRequest } from "./client";
import { API_BASE_URL } from "./config";
import { adapter, get, isRecord, pick, readBoolean, readDate, readString, type Ctx } from "./normalize";
import { ackSchema, sessionSchema } from "./schemas";

// ---- GET /users/me/profile ------------------------------------------------------

/** Only what Settings shows. Anything else the API sends (BVN, NIN, balances) is dropped here. */
export interface Profile {
  firstName: string;
  lastName: string;
  email: string | null;
  phoneNumber: string | null;
  accountId: string | null;
  memberSince: string | null;
  tier: string | null;
  profileImageUrl: string | null;
  /** True when the profile itself says the name is locked or KYC is approved. */
  nameLocked: boolean;
}

/** Only http(s) image addresses on a secure origin; relative paths resolve against the API. */
export function safeImageUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, API_BASE_URL);
    return url.protocol === "https:" || url.origin === new URL(API_BASE_URL).origin ? url.href : null;
  } catch {
    return null;
  }
}

function normalizeProfile(raw: unknown, ctx: Ctx): Profile {
  const read = (fields: string[]) =>
    readString(raw, fields.flatMap((field) => [`user.${field}`, `profile.${field}`, field]));
  const email = read(["email"]);
  const firstName = read(["firstName"]);
  const lastName = read(["lastName"]);
  // A body with no identity at all is a broken response, not a nameless Customer.
  if (!email && !firstName && !lastName) ctx.addIssue({ code: "custom", message: "profile has no user fields" });
  const kycStatus = readString(raw, ["kyc.status", "kycStatus", "user.kycStatus", "user.kyc.status"])?.toLowerCase();
  return {
    firstName: firstName ?? "",
    lastName: lastName ?? "",
    email,
    phoneNumber: read(["phoneNumber", "phone"]),
    accountId: readString(raw, ["accountId", "user.accountId", "profile.accountId"]),
    memberSince: readDate(raw, ["memberSince", "user.memberSince", "user.createdAt", "createdAt"]),
    tier: readString(raw, ["tier.name", "tier", "user.tier", "accountTier"]),
    profileImageUrl: safeImageUrl(read(["profileImageUrl"])),
    nameLocked: readBoolean(raw, ["nameLocked", "user.nameLocked"]) === true || kycStatus === "approved",
  };
}

export const profileSchema = adapter(normalizeProfile);

// ---- Notification preferences ------------------------------------------------------

export const PREFERENCE_CHANNELS = ["email", "sms", "push"] as const;
export type PreferenceChannel = (typeof PREFERENCE_CHANNELS)[number];
export const PREFERENCE_EVENTS = ["salaryReceived", "splitCompleted", "transferUpdates", "accountUpdates"] as const;
export type PreferenceEvent = (typeof PREFERENCE_EVENTS)[number];

/** null = the API didn't say. The UI shows "Not set" rather than guessing on or off. */
export type NotificationPreferences = Record<PreferenceChannel, Record<PreferenceEvent, boolean | null>>;
export type UpdateNotificationPreferencesDto = Partial<Record<PreferenceChannel, Partial<Record<PreferenceEvent, boolean>>>>;

function normalizePreferences(raw: unknown, ctx: Ctx): NotificationPreferences {
  const source = pick(raw, ["notificationPreferences", "preferences"]) ?? raw;
  if (!PREFERENCE_CHANNELS.some((channel) => isRecord(get(source, channel)))) {
    ctx.addIssue({ code: "custom", message: "notification preferences have no channels" });
  }
  const channel = (name: PreferenceChannel) =>
    Object.fromEntries(
      PREFERENCE_EVENTS.map((event) => {
        const value = get(source, `${name}.${event}`);
        return [event, typeof value === "boolean" ? value : null];
      }),
    ) as Record<PreferenceEvent, boolean | null>;
  return { email: channel("email"), sms: channel("sms"), push: channel("push") };
}

export const notificationPreferencesSchema = adapter(normalizePreferences);

// ---- Endpoints -------------------------------------------------------------------

export interface UpdateProfileDto {
  firstName?: string;
  lastName?: string;
  phoneNumber?: string;
}

export interface ChangePasswordDto {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export const getProfile = (signal?: AbortSignal) => apiRequest("/users/me/profile", { schema: profileSchema, signal });

/** The body is not documented, so it is ignored and the profile is loaded again. */
export const patchMe = (dto: UpdateProfileDto) => apiRequest("/users/me", { method: "PATCH", body: dto, schema: ackSchema });

export function putProfileImage(image: Blob) {
  const form = new FormData();
  // A fixed name: the Customer's own file name is never sent.
  form.append("image", image, "profile.jpg");
  return apiRequest("/users/me/profile-image", { method: "PUT", body: form, schema: ackSchema });
}

export const deleteProfileImage = () => apiRequest("/users/me/profile-image", { method: "DELETE", schema: ackSchema });

export const getNotificationPreferences = (signal?: AbortSignal) =>
  apiRequest("/users/me/notification-preferences", { schema: notificationPreferencesSchema, signal });

export const putNotificationPreferences = (dto: UpdateNotificationPreferencesDto) =>
  apiRequest("/users/me/notification-preferences", { method: "PUT", body: dto, schema: ackSchema });

/** Answers with a fresh access token; the old one stops working. */
export const changePassword = (dto: ChangePasswordDto) =>
  apiRequest("/auth/password/change", { method: "POST", body: dto, schema: sessionSchema, changesToken: true });
