import type { core } from "zod";

export interface ApiErrorInit {
  status: number;
  code: string;
  message: string;
  details?: string[];
  issues?: core.$ZodIssue[];
}

/** One normalized error shape for every API failure: `{ status, code, message }`. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: string[];
  readonly issues: core.$ZodIssue[];

  constructor({ status, code, message, details = [], issues = [] }: ApiErrorInit) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.issues = issues;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toCode(text: string): string {
  return text
    .trim()
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .toUpperCase();
}

function messagesFrom(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return [];
}

/**
 * Normalizes the hosted API's error bodies. Observed live shape (NestJS):
 * `{ message: string | string[], error: "Unauthorized", statusCode: 401, code?: "ACCOUNT_SETUP_INCOMPLETE" }`.
 * Also tolerates `{ error: { code, message } }`.
 */
export function normalizeApiError(status: number, payload: unknown): ApiError {
  const body = isRecord(payload) ? payload : {};
  const nested = isRecord(body.error) ? body.error : {};

  const details = [...messagesFrom(body.message), ...messagesFrom(nested.message)];
  const code =
    (typeof body.code === "string" && body.code) ||
    (typeof nested.code === "string" && nested.code) ||
    (typeof body.error === "string" && toCode(body.error)) ||
    `HTTP_${status}`;

  return new ApiError({
    status,
    code,
    message: details[0] || `Request failed (${status})`,
    details,
  });
}
