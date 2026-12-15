// A password change in one tab must not sign another tab out. Mocked fetch only.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi } from "@/test/utils";
import { ACCESS_TOKEN_KEY, beginRotation, cancelRotation, getAccessToken, rotateAccessToken, ROTATION_KEY, ROTATION_MAX_MS, saveAccessToken } from "./token-store";

/** A second copy of the modules: its own memory, the same localStorage, like a second tab. */
async function secondTab() {
  vi.resetModules();
  const store = await import("./token-store");
  const { getMe } = await import("@/lib/api");
  return { token: store.getAccessToken, read: () => getMe(), subscribe: store.subscribeToAccessToken };
}

let valid: string[];
const me = { user: { id: "u1", email: "a@example.com", firstName: "Ada" } };
function backend() {
  return mockApi({
    "GET /auth/me": ({ headers }) => valid.includes(headers.authorization?.slice("Bearer ".length) ?? "")
      ? { status: 200, body: me }
      : { status: 401, body: { statusCode: 401, code: "UNAUTHORIZED" } },
  });
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("a read in a second tab during a password change", () => {
  beforeEach(() => {
    valid = ["old-token"];
    saveAccessToken("old-token", { rememberMe: true });
  });
  afterEach(() => cancelRotation("old-token"));

  it("waits, then uses the new token; nobody is signed out", async () => {
    const { calls } = backend();
    const tab = await secondTab();
    expect(tab.token()).toBe("old-token");
    const changes: string[] = [];
    const stop = tab.subscribe((change) => changes.push(change));
    beginRotation("old-token");
    valid = ["new-token"]; // ended before the answer
    const read = tab.read();
    await pause(250);
    expect(calls).toHaveLength(1);
    expect(tab.token()).toBe("old-token");
    expect(rotateAccessToken("old-token", "new-token")).toBe(true);
    await expect(read).resolves.toMatchObject({ user: { firstName: "Ada" } });
    expect(calls.map((call) => call.headers.authorization)).toEqual(["Bearer old-token", "Bearer new-token"]);
    expect(tab.token()).toBe("new-token");
    expect(changes).toEqual(["rotated"]); // the same Customer: the second tab keeps its data
    expect(getAccessToken()).toBe("new-token");
    stop();
  });

  it("keeps the session when the change fails and the old token still works", async () => {
    const { calls } = backend();
    const tab = await secondTab();
    beginRotation("old-token");
    valid = [];
    const read = tab.read();
    await pause(50);
    valid = ["old-token"];
    cancelRotation("old-token");
    await expect(read).resolves.toBeTruthy();
    expect(calls).toHaveLength(2);
    expect(tab.token()).toBe("old-token");
  });

  it("signs out when the change fails and the old token is really rejected", async () => {
    backend();
    const tab = await secondTab();
    beginRotation("old-token");
    valid = [];
    const read = tab.read();
    cancelRotation("old-token");
    await expect(read).rejects.toMatchObject({ status: 401 });
    expect(tab.token()).toBeNull();
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull();
  });

  it("never repeats a request with another Customer's token", async () => {
    const { calls } = backend();
    const tab = await secondTab();
    tab.token();
    beginRotation("old-token");
    valid = ["someone-else"];
    const read = tab.read();
    await pause(50);
    saveAccessToken("someone-else", { rememberMe: true }); // a new login in the first tab
    cancelRotation("old-token");
    await expect(read).rejects.toMatchObject({ status: 401 });
    expect(calls).toHaveLength(1);
    expect(tab.token()).toBe("someone-else");
  });

  it("stops waiting for a tab that was closed in the middle", async () => {
    backend();
    const tab = await secondTab();
    beginRotation("old-token");
    const marker = JSON.parse(localStorage.getItem(ROTATION_KEY)!) as { from: string; until: number };
    expect(marker.until - Date.now()).toBeLessThanOrEqual(ROTATION_MAX_MS);
    localStorage.setItem(ROTATION_KEY, JSON.stringify({ ...marker, until: Date.now() - 1 }));
    valid = [];
    await expect(tab.read()).rejects.toMatchObject({ status: 401 });
    expect(tab.token()).toBeNull();
  });

  it("shares no token in the marker", () => {
    beginRotation("old-token");
    expect(localStorage.getItem(ROTATION_KEY)).not.toContain("old-token");
    rotateAccessToken("old-token", "new-token");
    expect(localStorage.getItem(ROTATION_KEY)).not.toMatch(/old-token|new-token/);
  });
});
