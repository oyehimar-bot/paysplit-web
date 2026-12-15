"use client";

/**
 * "Dismiss setup checklist", per Customer and per browser. Logout removes it,
 * so on a shared device nobody inherits someone else's choice.
 */
const PREFIX = "paysplit.setupChecklist.dismissed";
const listeners = new Set<() => void>();
const keyFor = (customerId: string) => `${PREFIX}.${encodeURIComponent(customerId)}`;

export function subscribeToSetupDismissal(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readSetupDismissed(customerId: string): boolean {
  try {
    return window.localStorage.getItem(keyFor(customerId)) === "1";
  } catch {
    return false;
  }
}

export function setSetupDismissed(customerId: string, value: boolean) {
  try {
    if (value) window.localStorage.setItem(keyFor(customerId), "1");
    else window.localStorage.removeItem(keyFor(customerId));
  } catch {
    // Storage blocked: the checklist just stays visible.
  }
  listeners.forEach((listener) => listener());
}

export function clearSetupDismissals() {
  try {
    Object.keys(window.localStorage).filter((key) => key.startsWith(PREFIX)).forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Nothing was stored.
  }
}
