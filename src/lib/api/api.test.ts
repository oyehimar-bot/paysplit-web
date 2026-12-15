import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { getKycStatus, getSalaryAccount } from "./kyc";
import { deleteWallet } from "./wallets";
import samples from "@/test/fixtures/api-samples.json";
import { mockApi } from "@/test/utils";
import { ACCESS_TOKEN_KEY, getAccessToken, saveAccessToken } from "@/lib/auth/token-store";
import { apiRequest } from "./client";
import { API_BASE_URL } from "./config";
import {
  getCategories,
  getHealth,
  getKycCountries,
  getMe,
  login,
  forgotPassword,
  setPassword,
  verifyEmail,
} from "./endpoints";
import { getErrorMessage } from "./error-copy";
import { ApiError, normalizeApiError } from "./errors";
import { codeSentSchema, healthSchema, meSchema, minorUnitsSchema, sessionSchema } from "./schemas";

const ok = (body: unknown) => ({ status: 200, body });

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error("expected the request to fail");
}

describe("Zod adapters against recorded sandbox samples (docs/api-samples.json)", () => {
  it("parses /health", async () => {
    mockApi({ "GET /health": ok(samples["/health"].sample) });
    await expect(getHealth()).resolves.toEqual({ status: "ok", uptimeSeconds: 40659 });
  });

  it("parses /kyc/countries", async () => {
    mockApi({ "GET /kyc/countries": ok(samples["/kyc/countries"].sample) });
    const countries = await getKycCountries();
    expect(countries).toHaveLength(5);
    expect(countries[0]).toEqual({
      code: "NG",
      name: "Nigeria",
      dialCode: "+234",
      currency: "NGN",
      region: "nigeria",
      methods: ["bvn", "nin"],
    });
    expect(countries.filter((c) => c.region === "international").map((c) => c.currency)).toEqual([
      "GHS",
      "KES",
      "ZAR",
      "GBP",
    ]);
  });

  it("parses /categories", async () => {
    mockApi({ "GET /categories": ok(samples["/categories"].sample) });
    const categories = await getCategories();
    expect(categories.map((c) => c.slug)).toEqual([
      "emergency",
      "savings",
      "vacation",
      "investment",
      "rent-housing",
    ]);
  });

  it("fails loudly on a drifted payload instead of passing it to the UI", async () => {
    mockApi({ "GET /kyc/countries": ok([{ code: "NG", name: "Nigeria", region: "mars" }]) });
    const error = await rejection(getKycCountries());
    expect(error.code).toBe("INVALID_RESPONSE");
    expect(error.issues.length).toBeGreaterThan(0);
  });

  it("rejects a health body without a status", () => {
    expect(healthSchema.safeParse({ uptimeSeconds: 3 }).success).toBe(false);
  });

  it("only accepts integer Minor Units", () => {
    expect(minorUnitsSchema.safeParse(85000055).success).toBe(true);
    expect(minorUnitsSchema.safeParse(850000.55).success).toBe(false);
    expect(minorUnitsSchema.safeParse(Number.MAX_SAFE_INTEGER + 2).success).toBe(false);
  });
});

describe("auth adapters (response bodies undocumented: strict, unknown keys stripped)", () => {
  const ada = { id: "u1", email: "ada@example.com", firstName: "Ada" };

  it("normalizes a bare login body and drops fields the UI doesn't use", () => {
    expect(sessionSchema.parse({ accessToken: "a", user: ada, onboarding: { kyc: "pending" } })).toEqual({
      accessToken: "a",
      user: ada,
    });
  });

  it("unwraps a { data } envelope and a `token` alias", () => {
    expect(sessionSchema.parse({ success: true, data: { token: "t" } })).toEqual({ accessToken: "t", user: null });
  });

  it("refuses a session without a token", () => {
    expect(sessionSchema.safeParse({ user: ada }).success).toBe(false);
    expect(sessionSchema.safeParse(null).success).toBe(false);
  });

  it("logs in without seeding the cache when the login `user` is malformed", () => {
    expect(sessionSchema.parse({ accessToken: "a", user: { firstName: "Ada" } })).toEqual({ accessToken: "a", user: null });
  });

  it("extracts the setupToken", async () => {
    mockApi({ "POST /auth/email/verify": ok({ setupToken: "setup-1", expiresIn: 900 }) });
    await expect(verifyEmail({ email: "a@b.co", code: "123456" })).resolves.toEqual({ setupToken: "setup-1" });
  });

  it("reads /auth/me in either shape", async () => {
    mockApi({ "GET /auth/me": ok({ ...ada, onboarding: { step: 1 } }) });
    await expect(getMe()).resolves.toEqual({ user: ada });
    mockApi({ "GET /auth/me": ok({ data: { user: ada } }) });
    await expect(getMe()).resolves.toEqual({ user: ada });
  });

  it("rejects an HTML 200 (captive portal) as INVALID_RESPONSE", async () => {
    saveAccessToken("t", { rememberMe: false });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("<html>captive portal</html>", { status: 200, headers: { "content-type": "text/html" } })),
    );
    await expect(getMe()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    expect(codeSentSchema.safeParse("oops").success).toBe(false);
  });

  it("rejects empty 200 responses instead of treating them as successful auth replies", async () => {
    saveAccessToken("t", { rememberMe: false });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 200 })));
    await expect(getMe()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    expect(codeSentSchema.safeParse({}).success).toBe(false);
  });

  it("rejects an empty 200 on every route that expects a body, but not on acknowledgement routes", async () => {
    saveAccessToken("t", { rememberMe: false });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 200 })));
    await expect(getKycStatus()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(getSalaryAccount()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(getCategories()).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(apiRequest("/wallets", { schema: z.unknown() })).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
    await expect(deleteWallet("w-1")).resolves.toBeUndefined();
    await expect(forgotPassword("ada@example.com")).resolves.toBeUndefined();
  });

  it("discards acknowledgement payloads and accepts an empty 204", async () => {
    mockApi({ "POST /auth/password/forgot": ok({ accessToken: "SECRET", bvn: "12345678901" }) });
    await expect(forgotPassword("ada@example.com")).resolves.toBeUndefined();
    mockApi({ "POST /auth/password/forgot": { status: 204 } });
    await expect(forgotPassword("ada@example.com")).resolves.toBeUndefined();
  });

  it("rejects /auth/me without an id or email", () => {
    expect(meSchema.safeParse({}).success).toBe(false);
    expect(meSchema.safeParse({ user: { id: "u1" } }).success).toBe(false);
  });

  it("strips unknown keys (PII, hashes, tokens) before they reach the cache", () => {
    const parsed = meSchema.parse({ ...ada, passwordHash: "x", bvn: "22222222222", accessToken: "zzz" });
    expect(parsed).toEqual({ user: ada });
    const session = sessionSchema.parse({ accessToken: "a", user: { ...ada, nin: "12345678901" }, refresh: "r" });
    expect(JSON.stringify(session)).not.toMatch(/12345678901|"r"/);
  });
});

describe("request seam", () => {
  it("targets the configured base URL", async () => {
    const { fetchMock } = mockApi({ "GET /health": ok({ status: "ok" }) });
    await getHealth();
    expect(String(fetchMock.mock.calls[0][0])).toBe(`${API_BASE_URL}/health`);
    expect(API_BASE_URL).toMatch(/\/api\/v1$/);
  });

  it("attaches the stored access token as a Bearer header", async () => {
    saveAccessToken("access-123", { rememberMe: false });
    const { calls } = mockApi({ "GET /categories": ok([]) });
    await getCategories();
    expect(calls[0].headers.authorization).toBe("Bearer access-123");
  });

  it("sends no Authorization header when signed out or for public auth calls", async () => {
    saveAccessToken("access-123", { rememberMe: false });
    const { calls } = mockApi({ "POST /auth/login": ok({ accessToken: "new" }) });
    await login({ email: "a@b.co", password: "x", rememberMe: false });
    expect(calls[0].headers.authorization).toBeUndefined();
    expect(calls[0].body).toEqual({ email: "a@b.co", password: "x", rememberMe: false });
  });

  it("sends the in-memory setupToken (not the access token) to /auth/password/set", async () => {
    saveAccessToken("access-123", { rememberMe: false });
    const { calls } = mockApi({ "POST /auth/password/set": ok({ accessToken: "fresh" }) });
    await setPassword({ password: "P@ssw0rd!", confirmPassword: "P@ssw0rd!" }, "setup-xyz");
    expect(calls[0].headers.authorization).toBe("Bearer setup-xyz");
  });

  it("clears the session on a 401 from an authenticated call", async () => {
    saveAccessToken("expired", { rememberMe: true });
    mockApi({
      "GET /auth/me": { status: 401, body: { message: "Missing or invalid Authorization header", error: "Unauthorized", statusCode: 401 } },
    });
    const error = await rejection(getMe());
    expect(error).toMatchObject({ status: 401, code: "UNAUTHORIZED" });
    expect(getAccessToken()).toBeNull();
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
  });

  it("keeps the session when a 401 is a business error", async () => {
    saveAccessToken("good", { rememberMe: false });
    mockApi({
      "POST /auth/password/change": { status: 401, body: { code: "INVALID_CURRENT_PASSWORD", message: "Wrong password", statusCode: 401 } },
    });
    await rejection(apiRequest("/auth/password/change", { method: "POST", body: {}, schema: sessionSchema }));
    expect(getAccessToken()).toBe("good");
  });

  it("maps a network failure to NETWORK_ERROR", async () => {
    mockApi({});
    (globalThis.fetch as unknown as { mockRejectedValueOnce: (e: unknown) => void }).mockRejectedValueOnce(
      new TypeError("Failed to fetch"),
    );
    const error = await rejection(getHealth());
    expect(error).toMatchObject({ status: 0, code: "NETWORK_ERROR" });
    expect(getErrorMessage(error)).toBe("We couldn't load this. Check your connection and try again.");
  });

  // A late 401 for an old token
  it("keeps a newer token when a late 401 arrives for an older one", async () => {
    saveAccessToken("old", { rememberMe: true });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await gate;
        return new Response(JSON.stringify({ message: "Unauthorized", statusCode: 401 }), { status: 401 });
      }),
    );
    const pending = getMe().catch(() => undefined);
    saveAccessToken("fresh-after-relogin", { rememberMe: true });
    release();
    await pending;
    expect(getAccessToken()).toBe("fresh-after-relogin");
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBe("fresh-after-relogin");
  });

  // No request hangs forever
  it("gives up after the timeout with a TIMEOUT error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) =>
            init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))),
          ),
      ),
    );
    const error = await rejection(apiRequest("/health", { schema: healthSchema, timeoutMs: 20 }));
    expect(error).toMatchObject({ status: 0, code: "TIMEOUT" });
  });

  it("passes a caller's cancel through as an AbortError", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) =>
            init.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))),
          ),
      ),
    );
    const controller = new AbortController();
    const request = apiRequest("/health", { schema: healthSchema, signal: controller.signal });
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: "AbortError" });
  });
});

describe("normalizeApiError", () => {
  it("prefers an explicit code (ACCOUNT_SETUP_INCOMPLETE)", () => {
    const error = normalizeApiError(401, {
      statusCode: 401,
      code: "ACCOUNT_SETUP_INCOMPLETE",
      message: "Account setup incomplete",
      error: "Unauthorized",
    });
    expect(error).toMatchObject({ status: 401, code: "ACCOUNT_SETUP_INCOMPLETE", message: "Account setup incomplete" });
    expect(getErrorMessage(error)).toBe("Finish setting up your account to log in.");
  });

  it("keeps every NestJS validation message", () => {
    const error = normalizeApiError(400, {
      message: ["email must be an email", "password should not be empty"],
      error: "Bad Request",
      statusCode: 400,
    });
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.message).toBe("email must be an email");
    expect(error.details).toHaveLength(2);
  });

  it("handles a nested { error: { code, message } } and empty bodies", () => {
    expect(normalizeApiError(409, { error: { code: "WALLET_NOT_EMPTY", message: "Not empty" } })).toMatchObject({
      code: "WALLET_NOT_EMPTY",
      message: "Not empty",
    });
    expect(normalizeApiError(503, null)).toMatchObject({ code: "HTTP_503", message: "Request failed (503)" });
  });
});
