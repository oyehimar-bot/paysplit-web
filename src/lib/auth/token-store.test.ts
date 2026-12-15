import { describe, expect, it, vi } from "vitest";
import {
  ACCESS_TOKEN_KEY,
  clearAccessToken,
  getAccessToken,
  rotateAccessToken,
  saveAccessToken,
  subscribeToAccessToken,
} from "./token-store";

describe("access token storage rules (ADR-0001)", () => {
  it("rememberMe=true keeps the token in memory and localStorage only", () => {
    saveAccessToken("tok-remember", { rememberMe: true });
    expect(getAccessToken()).toBe("tok-remember");
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBe("tok-remember");
    expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
  });

  it("rememberMe=false keeps the token in memory and sessionStorage only", () => {
    saveAccessToken("tok-session", { rememberMe: false });
    expect(getAccessToken()).toBe("tok-session");
    expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBe("tok-session");
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
  });

  it("switching to session-only keeps a sibling tab's remembered token", () => {
    saveAccessToken("old", { rememberMe: true });
    saveAccessToken("new", { rememberMe: false });
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBe("old");
    expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBe("new");
    expect(getAccessToken()).toBe("new");
  });

  it("clearAccessToken wipes memory and both storages", () => {
    saveAccessToken("tok", { rememberMe: true });
    sessionStorage.setItem(ACCESS_TOKEN_KEY, "stale");
    clearAccessToken();
    expect(getAccessToken()).toBeNull();
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
    expect(sessionStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
  });

  it("restores a persisted token after a reload (memory empty)", () => {
    localStorage.setItem(ACCESS_TOKEN_KEY, "from-disk");
    expect(getAccessToken()).toBe("from-disk");
  });

  it("notifies subscribers on save and clear", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeToAccessToken(listener);
    saveAccessToken("tok", { rememberMe: false });
    clearAccessToken();
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    saveAccessToken("again", { rememberMe: false });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  // Two tabs never share a login by accident
  it("a tab signed in for this tab only ignores another tab's remembered login", () => {
    saveAccessToken("user-X-session", { rememberMe: false });
    const listener = vi.fn();
    const unsubscribe = subscribeToAccessToken(listener);
    localStorage.setItem(ACCESS_TOKEN_KEY, "user-Y-remembered");
    window.dispatchEvent(new StorageEvent("storage", { key: ACCESS_TOKEN_KEY, newValue: "user-Y-remembered" }));
    expect(getAccessToken()).toBe("user-X-session");
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });

  it("prefers this tab's own session over a remembered login after a reload", () => {
    localStorage.setItem(ACCESS_TOKEN_KEY, "user-Y-remembered");
    sessionStorage.setItem(ACCESS_TOKEN_KEY, "user-X-session");
    expect(getAccessToken()).toBe("user-X-session");
  });

  it("a login for this tab only keeps another tab's remembered login", () => {
    saveAccessToken("user-X-session", { rememberMe: false });
    localStorage.setItem(ACCESS_TOKEN_KEY, "user-Y-remembered"); // another tab
    saveAccessToken("user-X-session-2", { rememberMe: false });
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBe("user-Y-remembered");
  });

  it("signing out of this tab's session neither deletes nor adopts another Customer's remembered login", () => {
    saveAccessToken("user-X-session", { rememberMe: false });
    localStorage.setItem(ACCESS_TOKEN_KEY, "user-Y-remembered"); // another tab
    clearAccessToken();
    expect(getAccessToken()).toBeNull();
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBe("user-Y-remembered");
    // A new remembered login in another tab is picked up again.
    localStorage.setItem(ACCESS_TOKEN_KEY, "user-Z-remembered");
    window.dispatchEvent(new StorageEvent("storage", { key: ACCESS_TOKEN_KEY, newValue: "user-Z-remembered" }));
    expect(getAccessToken()).toBe("user-Z-remembered");
  });

  it("a remembered tab follows a re-login in another tab", () => {
    saveAccessToken("first", { rememberMe: true });
    const unsubscribe = subscribeToAccessToken(() => {});
    localStorage.setItem(ACCESS_TOKEN_KEY, "second");
    window.dispatchEvent(new StorageEvent("storage", { key: ACCESS_TOKEN_KEY, newValue: "second" }));
    expect(getAccessToken()).toBe("second");
    unsubscribe();
  });

  it("follows a logout in another tab", () => {
    saveAccessToken("shared", { rememberMe: true });
    const listener = vi.fn();
    const unsubscribe = subscribeToAccessToken(listener);
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    window.dispatchEvent(new StorageEvent("storage", { key: ACCESS_TOKEN_KEY, newValue: null }));
    expect(listener).toHaveBeenCalled();
    expect(getAccessToken()).toBeNull();
    unsubscribe();
  });
});

describe("rotateAccessToken (password change)", () => {
  it.each([[true, "localStorage"], [false, "sessionStorage"]] as const)("replaces the token in the same storage (Remember me: %s)", (rememberMe, kind) => {
    saveAccessToken("old", { rememberMe });
    expect(rotateAccessToken("old", "new")).toBe(true);
    expect(getAccessToken()).toBe("new");
    expect(window[kind].getItem(ACCESS_TOKEN_KEY)).toBe("new");
  });
  it("does nothing after a logout or a newer login", () => {
    expect(rotateAccessToken("old", "new")).toBe(false);
    saveAccessToken("newer", { rememberMe: false });
    expect(rotateAccessToken("old", "new")).toBe(false);
    expect(getAccessToken()).toBe("newer");
  });
});
