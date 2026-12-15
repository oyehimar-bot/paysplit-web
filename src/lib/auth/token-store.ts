/**
 * Access token store (ADR-0001).
 *
 * - Always held in memory.
 * - Mirrored to localStorage only when the Customer ticked "Remember me",
 *   otherwise to sessionStorage (gone when the tab closes).
 * - Cleared on logout or a 401 for the token this tab still holds.
 *
 * Each tab keeps its own identity: a tab signed in for this tab only
 * (sessionStorage) never switches to a token another tab remembered in
 * localStorage, and a tab that signed out stays signed out until a new login.
 *
 * The signup `setupToken` never comes here: it lives in React state only.
 */

export const ACCESS_TOKEN_KEY = "paysplit.accessToken";

type StorageKind = "localStorage" | "sessionStorage";

let memoryToken: string | null = null;
/** Where this tab's token lives; `null` when signed out. */
let scope: StorageKind | null = null;
/** A remembered token this tab signed out of while another Customer kept it. */
let ignoredSharedToken: string | null = null;
/** "rotated" = same Customer, fresh token (password change). "changed" = possibly someone else. */
export type TokenChange = "changed" | "rotated";
const listeners = new Set<(change: TokenChange) => void>();

/** The last password change ended without a clear answer, so either password may be the right one. */
let passwordUnconfirmed = false;

function storage(kind: StorageKind): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window[kind];
  } catch {
    return null; // storage can be blocked (privacy modes); memory still works
  }
}

function read(kind: StorageKind, key = ACCESS_TOKEN_KEY): string | null {
  try {
    return storage(kind)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function write(kind: StorageKind, value: string | null, key = ACCESS_TOKEN_KEY) {
  try {
    const store = storage(kind);
    if (value === null) store?.removeItem(key);
    else store?.setItem(key, value);
  } catch {
    // quota or privacy errors: fall back to memory only
  }
}

function notify(change: TokenChange = "changed") {
  listeners.forEach((listener) => listener(change));
}

export function getAccessToken(): string | null {
  if (memoryToken !== null) return memoryToken;
  // This tab's own session wins over a login remembered by any tab.
  const own = read("sessionStorage");
  if (own !== null) {
    memoryToken = own;
    scope = "sessionStorage";
    return own;
  }
  const shared = read("localStorage");
  if (shared !== null && shared !== ignoredSharedToken) {
    memoryToken = shared;
    scope = "localStorage";
    return shared;
  }
  scope = null;
  return null;
}

export function saveAccessToken(token: string, { rememberMe }: { rememberMe: boolean }) {
  memoryToken = token;
  scope = rememberMe ? "localStorage" : "sessionStorage";
  ignoredSharedToken = null;
  passwordUnconfirmed = false;
  if (rememberMe) {
    write("localStorage", token);
    write("sessionStorage", null);
  } else {
    write("sessionStorage", token);
    // Keep any remembered token for sibling tabs. This tab's sessionStorage
    // takes precedence, so it cannot silently switch back to that identity.
  }
  notify();
}

/**
 * Swap the token for the fresh one that a password change returns, in the same
 * storage ("Remember me" stays as it was). Does nothing and returns false when
 * this tab no longer holds `previous`: a late answer must never overwrite a
 * logout or a newer login.
 */
export function rotateAccessToken(previous: string, next: string): boolean {
  if (getAccessToken() !== previous || scope === null) return false;
  // Before the token itself: another tab that sees the new token must already know where it came from.
  writeRotation({ from: fingerprint(previous), to: fingerprint(next) });
  memoryToken = next;
  write(scope, next);
  notify("rotated");
  return true;
}

// ---- Password change in flight -----------------------------------------
//
// The API may end the old token before its answer brings the new one. Until then
// a 401 for the old token proves nothing, in this tab or in another tab with the
// same remembered login. Tabs share a marker with one-way fingerprints, never a token.

export const ROTATION_KEY = "paysplit.passwordChange";
/** Longer than the change request may take (20 s), so a closed tab can't hold the others for ever. */
export const ROTATION_MAX_MS = 25_000;
const ROTATION_POLL_MS = 100;

type Rotation = { from: string; until: number } | { from: string; to: string };
let ownRotation: Rotation | null = null;

/** cyrb53: 53 bits are enough to compare two long random tokens and far too few to rebuild one. */
function fingerprint(token: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < token.length; i += 1) {
    const code = token.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

function writeRotation(value: Rotation | null) {
  ownRotation = value;
  if (scope === "localStorage") write("localStorage", value && JSON.stringify(value), ROTATION_KEY);
}

function rotationFrom(token: string): Rotation | null {
  const from = fingerprint(token);
  if (ownRotation?.from === from) return ownRotation;
  if (scope !== "localStorage") return null;
  try {
    const shared = JSON.parse(read("localStorage", ROTATION_KEY) ?? "null") as Rotation | null;
    return shared?.from === from ? shared : null;
  } catch {
    return null;
  }
}

const isRotating = (token: string) => {
  const rotation = rotationFrom(token);
  return rotation !== null && "until" in rotation && rotation.until > Date.now();
};

/** Call before POST /auth/password/change; end with `rotateAccessToken` or `cancelRotation`. */
export function beginRotation(token: string) {
  writeRotation({ from: fingerprint(token), until: Date.now() + ROTATION_MAX_MS });
}

/** The change failed, or nobody knows (`unconfirmed`). Waiting requests ask once more with the old token. */
export function cancelRotation(token: string, { unconfirmed = false } = {}) {
  if (unconfirmed && getAccessToken() === token) passwordUnconfirmed = true;
  const rotation = rotationFrom(token);
  if (rotation && "until" in rotation) writeRotation(null);
}

/** The login page says which password to try. */
export const isPasswordUnconfirmed = () => passwordUnconfirmed;

/**
 * What a 401 for `sent` means. Waits while a password change is in flight, then
 * answers with the token to try again with: the new one after a success, `sent`
 * after a failure. Null when there is nothing to wait for or to retry with.
 */
export async function tokenToRetryWith(sent: string, signal?: AbortSignal): Promise<string | null> {
  let waited = false;
  while (isRotating(sent)) {
    waited = true;
    await new Promise((resolve) => setTimeout(resolve, ROTATION_POLL_MS));
    if (signal?.aborted) throw signal.reason;
  }
  // The storage event for another tab's new token may still be on its way.
  if (scope === "localStorage" && memoryToken === sent && ![null, sent].includes(read("localStorage"))) followSharedToken();
  const current = getAccessToken();
  if (current === null) return null;
  if (current === sent) return waited ? sent : null;
  const rotation = rotationFrom(sent);
  // Never repeat one Customer's request with another Customer's token.
  return rotation && "to" in rotation && rotation.to === fingerprint(current) ? current : null;
}

/** A 401 that stands: sign out, unless this tab moved on or a change started meanwhile. */
export function rejectAccessToken(sent: string) {
  if (getAccessToken() === sent && !isRotating(sent)) clearAccessToken();
}

/** Another tab changed the remembered login: read it again. */
function followSharedToken() {
  const rotation = memoryToken === null ? null : rotationFrom(memoryToken);
  const next = read("localStorage");
  memoryToken = null; // re-read lazily from storage
  notify(rotation && "to" in rotation && next !== null && rotation.to === fingerprint(next) ? "rotated" : "changed");
}

export function clearAccessToken() {
  const current = getAccessToken();
  const currentScope = scope;
  memoryToken = null;
  scope = null;
  write("sessionStorage", null);
  const shared = read("localStorage");
  ownRotation = null;
  if (currentScope === "localStorage" && shared === current) {
    write("localStorage", null);
    write("localStorage", null, ROTATION_KEY);
    ignoredSharedToken = null;
  } else {
    // Someone else's remembered login (or nothing): keep it, but don't adopt it.
    ignoredSharedToken = shared;
  }
  notify();
}

function onStorage(event: StorageEvent) {
  if (event.key !== ACCESS_TOKEN_KEY && event.key !== null) return;
  // sessionStorage never syncs across tabs, so only a remembered login can
  // change here. A tab with its own session ignores it.
  if (scope === "sessionStorage") return;
  followSharedToken();
}

export function subscribeToAccessToken(listener: (change: TokenChange) => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}
