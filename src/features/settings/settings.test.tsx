// Settings. Mocked fetch only.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { onlineManager, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { Providers } from "@/app/providers";

import { ACCESS_TOKEN_KEY, clearAccessToken, getAccessToken, saveAccessToken } from "@/lib/auth/token-store";
import { imageFile, stubImageEncoding } from "@/test/image-stub";
import { deferred, mockApi, storageContains, type MockResponse, type RecordedCall } from "@/test/utils";
import { LoginForm } from "@/features/auth/login-form";
import { getMe } from "@/lib/api";
import { AuthFlowProvider } from "@/features/auth/flow-context";
import { SettingsPage } from "./settings-page";

type Route = MockResponse | ((call: RecordedCall) => MockResponse | Promise<MockResponse>);
const ok = (body: unknown): MockResponse => ({ status: 200, body });
const fail = (status: number, code?: string): MockResponse => ({ status, body: { statusCode: status, code, message: "raw backend text" } });
const profile = {
  user: { firstName: "Ada", lastName: "Obi", email: "ada@example.com", phoneNumber: "+2348012345678", profileImageUrl: null as string | null },
  accountId: "PS-1029",
  memberSince: "2026-03-05T10:00:00Z",
  tier: "Tier 2",
};
const channel = (on: boolean) => ({ salaryReceived: on, splitCompleted: on, transferUpdates: on, accountUpdates: on });

function setup(routes: Record<string, Route> = {}, { kyc = "in_progress", rememberMe = false } = {}) {
  saveAccessToken("token-old", { rememberMe });
  const api = mockApi({
    "GET /auth/me": ok({ user: { id: "u1", email: "ada@example.com", firstName: "Ada" } }),
    "GET /users/me/profile": ok(profile),
    "GET /kyc/status": ok({ status: kyc }),
    "GET /setup/income": ok({ employerName: "Acme", monthlyAmount: 45_000_000, paydayDay: 25 }),
    "GET /users/me/notification-preferences": ok({ email: channel(true), sms: channel(false), push: { salaryReceived: true } }),
    ...routes,
  });
  let queryClient!: QueryClient;
  const Grab = () => { const client = useQueryClient(); useEffect(() => { queryClient = client; }, [client]); return null; };
  render(<Providers><Grab /><SettingsPage /></Providers>);
  return { ...api, queryClient, user: userEvent.setup(), sent: (method: string) => api.calls.filter((call) => call.method === method) };
}
const card = (name: string) => within(screen.getByRole("region", { name }));
const firstName = () => screen.findByLabelText("First name") as Promise<HTMLInputElement>;

describe("Settings: profile", () => {
  it("shows the account and sends only what changed", async () => {
    let stored = profile;
    const { user, sent } = setup({
      "GET /users/me/profile": () => ok(stored),
      "PATCH /users/me": (call) => { stored = { ...stored, user: { ...stored.user, ...(call.body as object) } }; return ok({}); },
    });
    const name = await firstName();
    expect(screen.getByText("PS-1029")).toBeInTheDocument();
    expect(screen.getByText("March 2026")).toBeInTheDocument();
    expect(screen.getByLabelText("Email address")).toHaveAttribute("readonly");
    await user.clear(name);
    await user.type(name, " Adaeze ");
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    expect(await screen.findByText("Profile saved")).toBeInTheDocument();
    expect(sent("PATCH").map((call) => call.body)).toEqual([{ firstName: "Adaeze" }]);
    await waitFor(() => expect(name).toHaveValue("Adaeze"));
  });

  it("a refetch never overwrites what is being typed", async () => {
    stubImageEncoding();
    let stored = profile;
    const { user, calls } = setup({
      "GET /users/me/profile": () => ok(stored),
      "PUT /users/me/profile-image": () => { stored = { ...stored, user: { ...stored.user, lastName: "Okafor", profileImageUrl: "https://x.test/1.jpg" } }; return ok({}); },
    });
    const name = await firstName();
    await user.type(name, "eze");
    await user.upload(screen.getByLabelText("Upload photo"), imageFile("me.jpg"));
    await waitFor(() => expect(screen.getByLabelText("Last name")).toHaveValue("Okafor"));
    expect(calls.filter((call) => call.path === "/users/me/profile").length).toBeGreaterThan(1);
    expect(name).toHaveValue("Adaeze");
  });

  it("checks the fields and doesn't send when nothing changed", async () => {
    const { user, sent } = setup();
    const name = await firstName();
    const save = screen.getByRole("button", { name: "Save profile" });
    await user.click(save);
    expect(await screen.findByText("Nothing to save yet")).toBeInTheDocument();
    await user.clear(name);
    await user.click(save);
    expect(await screen.findByText("Enter your first name")).toBeInTheDocument();
    expect(name).toHaveFocus();
    await user.type(name, "Ada");
    await user.clear(screen.getByLabelText("Phone number"));
    await user.click(save);
    expect(await screen.findByText(/change it, but not remove it/)).toBeInTheDocument();
    expect(sent("PATCH")).toHaveLength(0);
  });

  it("locks the names after KYC approval; the phone number can still change", async () => {
    const { user, sent } = setup({ "PATCH /users/me": ok({}) }, { kyc: "approved" });
    const name = await firstName();
    expect(name).toHaveAttribute("readonly");
    expect(name).toHaveAccessibleDescription("Your name is locked after KYC approval.");
    expect(screen.getByLabelText("Last name")).toHaveAttribute("readonly");
    await user.type(name, "x");
    expect(name).toHaveValue("Ada");
    const phone = screen.getByLabelText("Phone number");
    await user.clear(phone);
    await user.type(phone, "+2348099999999");
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(sent("PATCH").map((call) => call.body)).toEqual([{ phoneNumber: "+2348099999999" }]));
  });

  it("409 NAME_LOCKED locks the names, puts them back and keeps the typed phone number", async () => {
    let kyc = "in_progress";
    const { user, sent } = setup({
      "GET /kyc/status": () => ok({ status: kyc }),
      "PATCH /users/me": (call) => {
        kyc = "approved";
        return (call.body as { firstName?: string }).firstName ? fail(409, "NAME_LOCKED") : ok({});
      },
    });
    const name = await firstName();
    await user.type(name, "eze");
    const phone = screen.getByLabelText("Phone number");
    await user.clear(phone);
    await user.type(phone, "+2348011111111");
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    expect(await screen.findByText("Your name is locked after KYC approval")).toBeInTheDocument();
    expect(name).toHaveValue("Ada");
    expect(name).toHaveAttribute("readonly");
    expect(phone).toHaveValue("+2348011111111");
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    expect(await screen.findByText("Profile saved")).toBeInTheDocument();
    expect(sent("PATCH")[1].body).toEqual({ phoneNumber: "+2348011111111" });
    expect(screen.queryByText("raw backend text")).not.toBeInTheDocument();
  });

  it("422 INVALID_PHONE lands on the phone field", async () => {
    const { user } = setup({ "PATCH /users/me": fail(422, "INVALID_PHONE") });
    await firstName();
    const phone = screen.getByLabelText("Phone number");
    await user.type(phone, "1");
    await user.click(screen.getByRole("button", { name: "Save profile" }));
    await waitFor(() => expect(phone).toHaveAccessibleDescription("Enter a valid mobile number for your country."));
    expect(phone).toHaveFocus();
  });
});

describe("Settings: profile photo", () => {
  const photo = (bytes?: number) => imageFile("my-passport.jpg", bytes);
  beforeEach(() => stubImageEncoding());

  it("uploads without the Customer's file name, then removes", async () => {
    const { user, sent } = setup({ "PUT /users/me/profile-image": ok({ profileImageUrl: "https://x.test/1.jpg" }), "DELETE /users/me/profile-image": ok({}) });
    await user.upload(await screen.findByLabelText("Upload photo"), photo());
    expect(await screen.findByRole("img", { name: "Your profile photo" })).toBeInTheDocument();
    const file = (sent("PUT")[0].body as FormData).get("image") as File;
    expect([file.name, file.type]).toEqual(["profile.jpg", "image/jpeg"]);
    await user.click(screen.getByRole("button", { name: "Remove photo" }));
    await waitFor(() => expect(screen.queryByRole("img", { name: "Your profile photo" })).not.toBeInTheDocument());
    expect(sent("DELETE")).toHaveLength(1);
    expect(screen.getByText("AO")).toBeInTheDocument();
    expect(screen.getByLabelText("Upload photo")).toHaveFocus();
  });

  it("refuses more than 5 MB and files that aren't photos, before sending anything", async () => {
    const { user, sent } = setup();
    const input = await screen.findByLabelText("Upload photo");
    await user.upload(input, photo(5 * 1024 * 1024 + 1));
    expect(await screen.findByRole("alert")).toHaveTextContent("Choose one up to 5 MB.");
    await user.upload(input, new File(["%PDF-1.7 hello"], "id.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Use a JPG, PNG or WebP photo."));
    expect(sent("PUT")).toHaveLength(0);
  });

  it("explains a 413, and shows initials when the stored photo doesn't load", async () => {
    const { user } = setup({
      "GET /users/me/profile": ok({ ...profile, user: { ...profile.user, profileImageUrl: "https://x.test/gone.jpg" } }),
      "PUT /users/me/profile-image": fail(413),
    });
    fireEvent.error(await screen.findByRole("img", { name: "Your profile photo" }));
    expect(screen.getByText("AO")).toBeInTheDocument();
    await user.upload(screen.getByLabelText("Change photo"), photo());
    expect(await screen.findByRole("alert")).toHaveTextContent("This photo is too large. Choose one up to 5 MB.");
  });

  it("never loads a photo from an insecure address", async () => {
    setup({ "GET /users/me/profile": ok({ ...profile, user: { ...profile.user, profileImageUrl: "http://x.test/a.jpg" } }) });
    await firstName();
    expect(screen.queryByRole("img", { name: "Your profile photo" })).not.toBeInTheDocument();
  });
});

describe("Settings: notification preferences", () => {
  it("sends only the changed choices and marks unknown ones", async () => {
    let body: unknown = { email: channel(true), sms: channel(false), push: { salaryReceived: true } };
    const { user, sent } = setup({
      "GET /users/me/notification-preferences": () => ok(body),
      "PUT /users/me/notification-preferences": () => { body = { email: { ...channel(true), splitCompleted: false }, sms: channel(false), push: { salaryReceived: true } }; return ok({}); },
    });
    const email = within(await screen.findByRole("group", { name: "Email" }));
    const push = within(screen.getByRole("group", { name: "Push" }));
    expect(push.getByLabelText("Split Run completed (Not set)")).not.toBeChecked();
    expect(screen.getByRole("group", { name: "SMS" })).toHaveAccessibleDescription(/don't send SMS yet/);
    const save = screen.getByRole("button", { name: "Save preferences" });
    await user.click(save);
    expect(screen.getByText("Nothing to save yet")).toBeInTheDocument();
    await user.click(email.getByLabelText("Split Run completed"));
    await user.click(save);
    expect(await screen.findByText("Notification preferences saved")).toBeInTheDocument();
    expect(sent("PUT").map((call) => call.body)).toEqual([{ email: { splitCompleted: false } }]);
    expect(email.getByLabelText("Split Run completed")).not.toBeChecked();
  });

  it("keeps the choices on screen when saving fails", async () => {
    const { user } = setup({ "PUT /users/me/notification-preferences": fail(500) });
    const email = within(await screen.findByRole("group", { name: "Email" }));
    await user.click(email.getByLabelText("Salary received"));
    await user.click(screen.getByRole("button", { name: "Save preferences" }));
    expect(await screen.findByText("We couldn't save your notification preferences")).toBeInTheDocument();
    expect(email.getByLabelText("Salary received")).not.toBeChecked();
  });
});

describe("Settings: salary and password", () => {
  it("edits salary details in place, as integer Minor Units", async () => {
    const { user, sent } = setup({ "PUT /setup/income": ok({ employerName: "Acme", monthlyAmount: 50_000_050, paydayDay: 25 }) });
    const amount = await screen.findByLabelText("Monthly salary");
    await user.clear(amount);
    await user.type(amount, "500,000.50");
    await user.click(screen.getByRole("button", { name: "Save salary details" }));
    expect(await screen.findByText("Salary details saved")).toBeInTheDocument();
    expect(sent("PUT")[0].body).toEqual({ employerName: "Acme", monthlyAmount: 50_000_050, paydayDay: 25 });
    expect(screen.queryByRole("link", { name: "Back to Dashboard" })).not.toBeInTheDocument();
  });

  it("saving only Payday sends the newest salary, not the one the form opened with", async () => {
    let income = { employerName: "Acme", monthlyAmount: 45_000_000, paydayDay: 25 };
    const { user, sent, queryClient } = setup({
      "GET /setup/income": () => ok(income),
      "PUT /setup/income": (call) => { income = call.body as typeof income; return ok(income); },
    });
    const amount = await screen.findByLabelText("Monthly salary");
    await user.selectOptions(screen.getByLabelText("Payday"), "28");
    income = { ...income, monthlyAmount: 60_000_000 }; // a raise, saved on another device
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(amount).toHaveValue("600000.00"));
    expect(screen.getByLabelText("Payday")).toHaveValue("28");
    await user.click(screen.getByRole("button", { name: "Save salary details" }));
    expect(await screen.findByText("Salary details saved")).toBeInTheDocument();
    expect(sent("PUT")[0].body).toEqual({ employerName: "Acme", monthlyAmount: 60_000_000, paydayDay: 28 });
  });

  const CHANGE = "POST /auth/password/change";
  async function fill(user: ReturnType<typeof userEvent.setup>, current = "Old-pass1", next = "New-pass2", confirm = next) {
    await firstName();
    await user.type(screen.getByLabelText("Current password"), current);
    await user.type(screen.getByLabelText("New password"), next);
    await user.type(screen.getByLabelText("Confirm new password"), confirm);
    await user.click(screen.getByRole("button", { name: "Change password" }));
  }

  it.each([[true, "localStorage"], [false, "sessionStorage"]] as const)("swaps the token and stays logged in (Remember me: %s)", async (rememberMe, kind) => {
    const { user, calls, sent } = setup({ [CHANGE]: ok({ accessToken: "token-new" }) }, { rememberMe });
    await fill(user);
    expect(await screen.findByText("Password changed")).toBeInTheDocument();
    expect(sent("POST")[0].body).toEqual({ currentPassword: "Old-pass1", newPassword: "New-pass2", confirmPassword: "New-pass2" });
    expect(getAccessToken()).toBe("token-new");
    expect(window[kind].getItem(ACCESS_TOKEN_KEY)).toBe("token-new");
    expect(storageContains("token-old")).toBe(false);
    expect(storageContains("New-pass2")).toBe(false);
    expect(screen.getByLabelText("New password")).toHaveValue("");
    // Everything read afterwards uses the fresh token, and the page didn't blank out.
    await waitFor(() => expect(calls.slice(calls.findIndex((call) => call.method === "POST") + 1).length).toBeGreaterThan(0));
    for (const call of calls.slice(calls.findIndex((call) => call.method === "POST") + 1)) expect(call.headers.authorization).toBe("Bearer token-new");
    expect(screen.getByLabelText("First name")).toHaveValue("Ada");
  });

  it("a wrong current password is a field error, not a logout", async () => {
    const { user } = setup({ [CHANGE]: fail(401, "INVALID_CURRENT_PASSWORD") });
    await fill(user);
    const current = screen.getByLabelText("Current password");
    await waitFor(() => expect(current).toHaveAccessibleDescription("Your current password is wrong. Check it and try again."));
    expect(current).toHaveFocus();
    expect(getAccessToken()).toBe("token-old");
  });

  it("409 PASSWORD_UNCHANGED and local checks land on the new password", async () => {
    const { user, sent } = setup({ [CHANGE]: fail(409, "PASSWORD_UNCHANGED") });
    await fill(user, "Same-pass1", "Same-pass1");
    expect(await screen.findByText("Your new password must be different from your current one.")).toBeInTheDocument();
    expect(sent("POST")).toHaveLength(0);
    await user.type(screen.getByLabelText("Current password"), "x");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    await waitFor(() => expect(screen.getByLabelText("New password")).toHaveFocus());
    expect(screen.getByLabelText("New password")).toBeInvalid();
  });

  it.each([["504", { status: 504, body: {} }], ["a 200 without a token", ok({ success: true })], ["408", { status: 408, body: {} }]] as [string, MockResponse][])(
    "%s says the password may have changed", async (_name, response) => {
      const { user } = setup({ [CHANGE]: response });
      await fill(user);
      expect(await screen.findByText("We couldn't confirm your new password")).toBeInTheDocument();
      expect(screen.queryByText("Password changed")).not.toBeInTheDocument();
      expect(getAccessToken()).toBe("token-old");
    });

  /** Ends the old token the moment it accepts the change, long before the answer arrives. */
  function earlyBackend(finish: (end: (next: string | null) => void) => Promise<MockResponse>) {
    let valid: string | null = "token-old";
    return {
      [CHANGE]: () => finish((next) => { valid = next; }),
      "GET /auth/me": (call: RecordedCall) => call.headers.authorization === `Bearer ${valid}` ? ok({ user: { id: "u1", email: "ada@example.com", firstName: "Ada" } }) : fail(401, "UNAUTHORIZED"),
    };
  }

  it.each([true, false])("a read that starts during the change waits for the new token (Remember me: %s)", async (rememberMe) => {
    const answer = deferred<MockResponse>();
    const { user, sent, calls } = setup(earlyBackend((end) => { end("token-new"); return answer.promise; }), { rememberMe });
    await fill(user);
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    const read = getMe();
    await waitFor(() => expect(calls.at(-1)!.path).toBe("/auth/me"));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 250)));
    expect(getAccessToken()).toBe("token-old");
    await act(async () => answer.resolve(ok({ accessToken: "token-new" })));
    await expect(read).resolves.toMatchObject({ user: { firstName: "Ada" } });
    expect(await screen.findByText("Password changed")).toBeInTheDocument();
    expect(getAccessToken()).toBe("token-new");
  });

  it("an unconfirmed change signs out only when the old token is really dead, and the login page says which password to try", async () => {
    const { user } = setup(earlyBackend((end) => { end(null); return Promise.resolve({ status: 504, body: {} }); }));
    await fill(user);
    await waitFor(() => expect(getAccessToken()).toBeNull());
    cleanup();
    render(<Providers><AuthFlowProvider><LoginForm /></AuthFlowProvider></Providers>);
    expect(screen.getByText("We couldn't confirm your new password")).toBeInTheDocument();
  });

  it("a plain 401 from the change itself doesn't sign out while the token still works", async () => {
    const { user, calls } = setup({ [CHANGE]: fail(401, "UNAUTHORIZED") });
    await fill(user);
    expect(await screen.findByText("We couldn't change your password")).toBeInTheDocument();
    await waitFor(() => expect(calls.at(-1)!.method).toBe("GET"));
    expect(getAccessToken()).toBe("token-old");
  });

  it("offline, a change fails at once and never sends itself later", async () => {
    const { user, queryClient, fetchMock, sent } = setup();
    await firstName();
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    onlineManager.setOnline(false);
    try {
      await fill(user);
      expect(await screen.findByText("We couldn't confirm your new password")).toBeInTheDocument();
      expect(screen.getByLabelText("New password")).toHaveValue("");
      await waitFor(() => expect(JSON.stringify(queryClient.getMutationCache().getAll().map((m) => m.state))).not.toContain("New-pass2"));
      fetchMock.mockImplementation(answer);
    } finally {
      onlineManager.setOnline(true);
    }
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
    expect(sent("POST")).toHaveLength(0);
  });

  it("a late answer never signs a logged-out tab back in", async () => {
    const answer = deferred<MockResponse>();
    const { user, sent } = setup({ [CHANGE]: () => answer.promise });
    await fill(user);
    await waitFor(() => expect(sent("POST")).toHaveLength(1));
    act(() => clearAccessToken());
    await act(async () => answer.resolve(ok({ accessToken: "token-new" })));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
    expect(getAccessToken()).toBeNull();
    expect(storageContains("token-new")).toBe(false);
  });
});

describe("Settings: loading problems stay inside their card", () => {
  it("one broken card leaves the others usable", async () => {
    setup({ "GET /users/me/profile": ok({}), "GET /users/me/notification-preferences": ok([]) });
    expect(await screen.findByText("We couldn't load your profile")).toBeInTheDocument();
    expect(await screen.findByText("We couldn't load your notification preferences")).toBeInTheDocument();
    expect(await screen.findByLabelText("Employer name")).toHaveValue("Acme");
    expect(card("Security").getByRole("button", { name: "Change password" })).toBeEnabled();
  });
});
