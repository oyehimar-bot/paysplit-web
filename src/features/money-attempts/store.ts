import { isApiError } from "@/lib/api";

/**
 * ADR-0004: remembers money requests whose outcome we don't know, so Cancel,
 * reload, navigation or a second tab can't send a second one unasked.
 *
 * Only a time and an opaque Split Run id are stored, under the opaque Customer
 * id. Never names, amounts, account numbers or tokens. Logout keeps them.
 */

export type MoneyAction = "split-run" | `wallet-move:${string}`;

export interface AttemptRecord {
  /** Device time, only ever compared with the same device. */
  at: number;
  runId: string | null;
  /** The stored text, so two attempts can be told apart. */
  raw: string;
}

const ATTEMPT = "paysplit.attempt.";
const LAST = "paysplit.lastConfirmed.";
/** Used while GET /auth/me can't tell us who is signed in. */
const UNKNOWN_CUSTOMER = "unknown";

const listeners = new Set<() => void>();
/** Only filled when storage is blocked or full: protects this tab until it reloads. */
const memory = new Map<string, string>();

const keyFor = (prefix: string, customerId: string | null, action: MoneyAction) =>
  `${prefix}${encodeURIComponent(customerId ?? UNKNOWN_CUSTOMER)}:${action}`;

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key) ?? memory.get(key) ?? null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string | null) {
  memory.delete(key);
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    if (value !== null) memory.set(key, value);
  }
  listeners.forEach((listener) => listener());
}

/** Can a marker be saved right now? If not, a reload would forget the attempt, so the Customer must hear it first. */
export function canRemember(): boolean {
  const probe = "paysplit.probe";
  try {
    window.localStorage.setItem(probe, create("00000000-0000-0000-0000-000000000000"));
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

function parse(raw: string | null): AttemptRecord | null {
  if (raw === null) return null;
  // Damaged text still counts as a record: when in doubt, ask.
  try {
    const value = JSON.parse(raw) as { at?: unknown; runId?: unknown } | null;
    return {
      at: typeof value?.at === "number" ? value.at : 0,
      runId: typeof value?.runId === "string" ? value.runId : null,
      raw,
    };
  } catch {
    return { at: 0, runId: null, raw };
  }
}

const create = (runId: string | null) => JSON.stringify({ at: Date.now(), runId });

function storedKeys(): string[] {
  const keys = [...memory.keys()];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key) keys.push(key);
    }
  } catch {
    // storage blocked: memory is all there is
  }
  return keys;
}

/**
 * The unconfirmed attempt this Customer must be asked about, if any. One saved
 * while the Customer was unknown counts for everyone, and while the Customer is
 * unknown every Customer's counts: an extra question is safer than a repeat.
 */
export function readAttempt(customerId: string | null, action: MoneyAction): AttemptRecord | null {
  if (typeof window === "undefined") return null;
  const own = read(keyFor(ATTEMPT, customerId, action)) ?? read(keyFor(ATTEMPT, null, action));
  if (own !== null || customerId !== null) return parse(own);
  const other = storedKeys().find((key) => key.startsWith(ATTEMPT) && key.slice(key.indexOf(":") + 1) === action);
  return other ? parse(read(other)) : null;
}

/** The last Split Run this browser saw succeed. Lets us compare run ids instead of trusting the clock. */
export function readLastConfirmed(customerId: string | null, action: MoneyAction): AttemptRecord | null {
  return typeof window === "undefined" ? null : parse(read(keyFor(LAST, customerId, action)));
}

/** A changing string for useSyncExternalStore. */
export const snapshot = (customerId: string | null, action: MoneyAction) =>
  `${readAttempt(customerId, action)?.raw ?? ""}|${readLastConfirmed(customerId, action)?.raw ?? ""}`;

export function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The statuses documented as refusals for these calls: bad token, conflict, business rule. */
const REFUSED = new Set([401, 409, 422]);

/** True only when the API clearly said no. 408, 5xx, timeouts, network errors and unreadable 2xx are all unconfirmed. */
export const wasRefused = (error: unknown) => isApiError(error) && REFUSED.has(error.status);

/**
 * Sends one money request. The marker is saved before the request leaves. A
 * readable success removes it. A documented refusal says nothing about earlier
 * attempts, so it puts back the marker that was there before.
 */
export async function sendTracked<T>(
  { customerId, action, latestRunId }: { customerId: string | null; action: MoneyAction; latestRunId: string | null },
  send: () => Promise<T>,
  runIdOf?: (result: T) => string,
): Promise<T> {
  const key = keyFor(ATTEMPT, customerId, action);
  const sharedKey = keyFor(ATTEMPT, null, action);
  const mine = create(latestRunId);
  const earlier = read(key);
  const earlierShared = customerId === null ? null : read(sharedKey);
  // The Customer has just confirmed every earlier attempt they were shown.
  if (earlierShared !== null) write(sharedKey, null);
  write(key, mine);
  // Another tab may have saved a newer attempt meanwhile: never remove that one.
  const replaceMine = (value: string | null) => { if (read(key) === mine) write(key, value); };
  try {
    const result = await send();
    if (runIdOf) write(keyFor(LAST, customerId, action), create(runIdOf(result)));
    replaceMine(null);
    return result;
  } catch (error) {
    if (wasRefused(error)) {
      replaceMine(earlier);
      if (earlierShared !== null && read(sharedKey) === null) write(sharedKey, earlierShared);
    } else if (read(key) === null) write(key, mine); // another tab's success says nothing about this one
    throw error;
  }
}
