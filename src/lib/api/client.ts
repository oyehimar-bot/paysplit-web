import type { z } from "zod";
import { getAccessToken, rejectAccessToken, tokenToRetryWith } from "@/lib/auth/token-store";
import { API_BASE_URL } from "./config";
import { ApiError, normalizeApiError } from "./errors";
import { ackSchema } from "./schemas";

/**
 * - "access": attach the stored access token if there is one (default).
 * - "none": send no Authorization header (login, signup, password reset).
 * - { bearer }: send this exact token (the in-memory signup setupToken).
 */
export type AuthMode = "access" | "none" | { bearer: string };

export interface RequestOptions<S extends z.ZodType> {
  schema: S;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  auth?: AuthMode;
  signal?: AbortSignal;
  /** Give up after this long (default 20 s, 60 s for uploads). */
  timeoutMs?: number;
  /** Only for routes documented to answer an empty or `null` body (e.g. GET /setup/income before it is set). */
  allowEmpty?: boolean;
  /**
   * The password change itself: its own 401 never signs the Customer out and never
   * waits for "the change in flight". The next read tells whether the token still works.
   */
  changesToken?: boolean;
}

const DEFAULT_TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 60_000;

/** Only recognized session-death responses sign this tab out. */
const SESSION_401_CODES = new Set(["UNAUTHORIZED", "HTTP_401", "INVALID_TOKEN", "TOKEN_EXPIRED"]);

function parseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

interface SendOptions extends Omit<RequestOptions<z.ZodType>, "schema" | "allowEmpty"> {
  accept: string;
}

/**
 * The only `fetch` in the app. Adds auth, the timeout and 401 handling, and
 * turns every network or HTTP failure into an ApiError.
 */
async function send(path: string, options: SendOptions): Promise<Answer> {
  const sent = (options.auth ?? "access") === "access" ? getAccessToken() : null;
  const isSessionError = (error: unknown) =>
    error instanceof ApiError && error.status === 401 && SESSION_401_CODES.has(error.code) && sent !== null && !options.changesToken;
  try {
    return await sendOnce(path, options, sent);
  } catch (error) {
    if (!isSessionError(error)) throw error;
    // A password change may have ended this token a moment before its answer brings
    // the new one. A 401 means nothing was done, so sending again is safe.
    const token = await tokenToRetryWith(sent!, options.signal);
    if (token === null) {
      // Only for the token we still hold: a late 401 must not wipe a newer login.
      rejectAccessToken(sent!);
      throw error;
    }
    try {
      return await sendOnce(path, options, token);
    } catch (again) {
      if (isSessionError(again)) rejectAccessToken(token);
      throw again;
    }
  }
}

interface Answer {
  status: number;
  contentType: string;
  text: string;
}

async function sendOnce(
  path: string,
  { accept, method = "GET", body, auth = "access", signal, timeoutMs }: SendOptions,
  accessToken: string | null,
): Promise<Answer> {
  const headers: Record<string, string> = { Accept: accept };
  const isMultipart = typeof FormData !== "undefined" && body instanceof FormData;
  // multipart: let fetch set the boundary header itself.
  if (body !== undefined && !isMultipart) headers["Content-Type"] = "application/json";

  if (accessToken !== null) headers.Authorization = `Bearer ${accessToken}`;
  else if (typeof auth === "object") {
    headers.Authorization = `Bearer ${auth.bearer}`;
  }

  // Abort on the caller's signal or after the timeout, whichever comes first.
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs ?? (isMultipart ? UPLOAD_TIMEOUT_MS : DEFAULT_TIMEOUT_MS));
  const forwardAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener("abort", forwardAbort, { once: true });

  let response: Response;
  let text: string;
  try {
    response = await fetch(`${API_BASE_URL}${path.startsWith("/") ? path : `/${path}`}`, {
      method,
      headers,
      body: body === undefined ? undefined : isMultipart ? (body as FormData) : JSON.stringify(body),
      signal: controller.signal,
    });
    text = await response.text();
  } catch (error) {
    if (signal?.aborted) throw error; // the caller cancelled (e.g. TanStack Query)
    throw new ApiError({
      status: 0,
      code: timedOut ? "TIMEOUT" : "NETWORK_ERROR",
      message: timedOut
        ? "PaySplit is taking too long to answer. Check your connection and try again."
        : "Could not reach PaySplit. Check your connection and try again.",
    });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }

  if (!response.ok) throw normalizeApiError(response.status, parseBody(text));
  return { status: response.status, contentType: response.headers.get("content-type")?.toLowerCase() ?? "", text };
}

/**
 * JSON routes. Every response is parsed by a Zod adapter before it reaches
 * React state (ADR-0002).
 */
export async function apiRequest<S extends z.ZodType>(
  path: string,
  { schema, allowEmpty = false, ...options }: RequestOptions<S>,
): Promise<z.output<S>> {
  const method = options.method ?? "GET";
  const { status, contentType, text } = await send(path, { ...options, accept: "application/json" });
  const payload = parseBody(text);

  // Successful API routes must return JSON with a usable body. A 204, or a
  // route whose body we never read (ackSchema), may be empty; anything else
  // that answers an empty 200 or a proxy HTML page is a broken deployment,
  // not "no data".
  const emptyAllowed = allowEmpty || status === 204 || (schema as z.ZodType) === ackSchema;
  if (
    status !== 204 &&
    (typeof payload === "string" || contentType.includes("text/html") || (payload === null && !emptyAllowed))
  ) {
    throw new ApiError({
      status,
      code: "INVALID_RESPONSE",
      message: `Expected a JSON response body from ${method} ${path}`,
      issues: [],
    });
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    // Never echo the payload: it may contain tokens or PII.
    throw new ApiError({
      status,
      code: "INVALID_RESPONSE",
      message: `Unexpected response shape from ${method} ${path}`,
      issues: parsed.error.issues,
    });
  }
  return parsed.data;
}

const EXPORT_TIMEOUT_MS = 60_000;

/** CSV routes: the text as sent. An HTML page, a JSON body or nothing at all is never saved as a statement. */
export async function apiCsv(path: string, { signal }: { signal?: AbortSignal } = {}): Promise<string> {
  const { status, contentType, text } = await send(path, { accept: "text/csv", signal, timeoutMs: EXPORT_TIMEOUT_MS });
  // A plain-text answer needs a header row, so "Internal server error" never becomes a statement.
  const firstLine = text.trimStart().split("\n", 1)[0] ?? "";
  const isCsv = /\bcsv\b/.test(contentType) || (!/html|json/.test(contentType) && /[,;\t].*[,;\t]/.test(firstLine) && /date|reference|amount/i.test(firstLine));
  if (!isCsv || text.trim() === "" || /^\s*[<{[]/.test(text)) {
    throw new ApiError({ status, code: "INVALID_RESPONSE", message: "Expected a CSV response body" });
  }
  return text;
}
