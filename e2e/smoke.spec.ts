// Core flows in a real browser, on a production build. Every request is mocked (see fixtures.ts).
import { answer, expect, settled, test, type Call } from "./fixtures";

const RENT = "1bfbd459-e6ff-4907-aaf2-5472b99cbd9d";

test("private pages send a signed-out Customer to log in, and logging in and out works", async ({ page, api }) => {
  await page.goto("/transactions");
  await expect(page).toHaveURL(/\/login/);
  expect(api.calls.filter((call) => call.path !== "/health")).toEqual([]);

  api.routes["POST /auth/login"] = answer.bind(null, 401, { statusCode: 401, message: "raw backend text" });
  await page.getByLabel("Email").fill("ada@example.com");
  await page.getByLabel("Password", { exact: true }).fill("not-a-real-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Invalid email or password." })).toBeVisible();

  api.routes["POST /auth/login"] = { accessToken: "e2e-token" };
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByText("₦850,000.00").first()).toBeVisible();
  await expect(page.locator("h1:visible")).toBeFocused();
  // Remember me was off: the token stays in this tab only.
  expect(await page.evaluate(() => [localStorage.getItem("paysplit.accessToken"), sessionStorage.getItem("paysplit.accessToken")])).toEqual([null, "e2e-token"]);

  await page.getByRole("button", { name: /Account menu/ }).click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.locator("h1:visible")).toBeFocused();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("a rejected token (401) ends the session", async ({ page, api }) => {
  await api.signIn();
  for (const key of Object.keys(api.routes)) if (key.startsWith("GET ")) api.routes[key] = () => answer(401, { statusCode: 401 });
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
  expect(await page.evaluate(() => sessionStorage.getItem("paysplit.accessToken"))).toBeNull();
});

test("sign up keeps the setup token out of storage", async ({ page, api }) => {
  api.routes["POST /auth/signup"] = () => answer(201, { message: "sent", resendAvailableInSeconds: 60 });
  api.routes["POST /auth/email/verify"] = { setupToken: "setup-secret" };
  api.routes["POST /auth/password/set"] = { accessToken: "e2e-token" };
  await page.goto("/signup");
  await page.getByLabel("First name").fill("Ada");
  await page.getByLabel("Last name").fill("Obi");
  await page.getByLabel("Email").fill("ada@example.com");
  await page.locator("form button[type=submit]").click();
  await page.getByLabel("Verification code").fill("123456");
  await page.locator("form button[type=submit]").click();
  await expect(page.getByLabel("Confirm password")).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href]))).not.toContain("setup-secret");
  await page.getByLabel("Password", { exact: true }).fill("Example-Pass-1!");
  await page.getByLabel("Confirm password").fill("Example-Pass-1!");
  await page.locator("form button[type=submit]").click();
  await page.getByRole("link", { name: "Go to Dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
});

test("KYC: details, then the ID check", async ({ page, api }) => {
  await api.signIn();
  api.routes["GET /kyc/status"] = { status: "not_started" };
  api.routes["PUT /kyc/profile"] = { status: "in_progress", currentStep: "identity", countryCode: "NG" };
  api.routes["POST /kyc/identity/nigeria"] = { status: "in_progress" };
  await page.goto("/kyc");
  await page.getByLabel("Country").selectOption("NG");
  await page.getByLabel("Mobile number").fill("08012345678");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("textbox", { name: "BVN" }).fill("22212345678");
  await page.getByRole("button", { name: "Verify ID" }).click();
  await expect(page.getByRole("heading", { name: "Take a quick selfie" })).toBeFocused();
});

test("create a Wallet, then its Split Rule, in exact Minor Units", async ({ page, api }) => {
  await api.signIn();
  const wallets = [...(api.routes["GET /wallets"] as object[])];
  api.routes["GET /wallets"] = () => answer(200, wallets);
  api.routes["POST /wallets"] = () => {
    const made = { id: "w-new", name: "School fees", balance: 0, accentColor: "blue" };
    wallets.push(made);
    return answer(201, made);
  };
  api.routes["POST /split-rules"] = () => answer(201, { rule: { id: "r-new", name: "School", priority: 4, destinationType: "wallet", walletId: "w-new", method: "fixed", value: 1999, status: "active" } });
  await page.goto("/destination");
  await settled(page);
  await page.getByRole("button", { name: /Create New Wallet|Create Wallet|New Wallet/ }).first().click();
  const wallet = page.getByRole("dialog");
  await wallet.getByLabel("Wallet name").fill("School fees");
  await wallet.getByLabel("Category").selectOption(RENT);
  await wallet.getByLabel("Goal amount (NGN)").fill("1200.50");
  await wallet.getByRole("button", { name: "Save and Create Split Rule" }).click();

  const rule = page.getByRole("dialog", { name: "Create Split Rule" });
  await expect(rule.getByLabel("Wallet", { exact: true })).toHaveValue("w-new");
  await rule.getByLabel("Split Rule name").fill("School");
  await rule.getByLabel("Amount each Payday (NGN)").fill("19.99");
  await rule.getByRole("button", { name: "Activate Split Rule" }).click();
  await expect(rule).toBeHidden();
  expect(api.calls.find((call) => call.method === "POST" && call.path === "/wallets")?.body).toMatchObject({ name: "School fees", targetAmount: 120050 });
  expect(api.calls.find((call) => call.method === "POST" && call.path === "/split-rules")?.body).toMatchObject({ walletId: "w-new", method: "fixed", value: 1999 });
});

test("Run Split Run now asks first when one ran recently, sends once, and shows the result", async ({ page, api }) => {
  await api.signIn();
  api.routes["POST /split-runs"] = () => answer(201, { ...(api.routes["GET /split-runs/run-1"] as object), id: "run-2" });
  api.routes["GET /split-runs"] = { data: [{ id: "run-1", status: "completed", createdAt: new Date(Date.now() - 60_000).toISOString() }], meta: { total: 1 } };
  await page.goto("/split-rules");
  await settled(page);
  await page.getByRole("button", { name: /Run Split Run now/ }).click();
  const dialog = page.getByRole("dialog");
  const run = dialog.getByRole("button", { name: "Run Split Run" });
  await expect(run).toBeVisible();
  expect(api.calls.some((call) => call.method === "POST")).toBe(false);
  await dialog.getByRole("checkbox").check();
  await run.dblclick();
  await expect(page.getByRole("dialog", { name: "Split Run finished" })).toBeVisible();
  expect(api.calls.filter((call) => call.method === "POST" && call.path === "/split-runs")).toHaveLength(1);
});

test("Transactions: a table on desktop, cards on mobile, filters in the address bar", async ({ page, api }) => {
  await api.signIn();
  await page.goto("/transactions");
  await settled(page);
  await expect(page.getByRole("table")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("table")).toBeHidden();
  await expect(page.getByRole("main").getByRole("link", { name: "December salary" })).toBeVisible();
  await page.getByLabel("Status").selectOption("failed");
  await expect(page).toHaveURL(/status=failed/);
  await page.getByRole("searchbox").fill("Musa 0123456789");
  await expect.poll(() => api.calls.some((call) => call.path.includes("search=Musa"))).toBe(true);
  await page.reload();
  await expect(page.getByLabel("Status")).toHaveValue("failed");
  // What was typed survives a reload, but never shows in the address bar.
  await expect(page.getByRole("searchbox")).toHaveValue("Musa 0123456789");
  expect(page.url()).not.toMatch(/search|Musa/);
  await expect.poll(() => api.calls.some((call) => call.path.includes("status=failed"))).toBe(true);
});

test("only the receipt prints", async ({ page, api }, info) => {
  await api.signIn();
  await page.goto("/transactions/t1");
  await settled(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-receipt]")).toBeVisible();
  for (const hidden of [page.locator("header[data-app-header]"), page.getByRole("navigation").first(), page.locator("button").first()]) await expect(hidden).toBeHidden();
  await page.screenshot({ path: info.outputPath("receipt-print.png"), fullPage: true });

  await page.emulateMedia({ media: "screen" });
  await page.goto("/transactions/t3"); // pending
  await settled(page);
  await expect(page.getByRole("button", { name: /Print/ })).toHaveCount(0);
});

test("Settings: saves a notification choice", async ({ page, api }) => {
  await api.signIn();
  api.routes["PUT /users/me/notification-preferences"] = { ok: true };
  await page.goto("/settings");
  await settled(page);
  const card = page.getByRole("region", { name: /Notification/ });
  await card.getByRole("checkbox").first().click();
  await card.getByRole("button", { name: /Save/ }).click();
  await expect.poll(() => api.calls.filter((call) => call.method === "PUT").length).toBe(1);
  expect(api.calls.find((call) => call.method === "PUT")?.body).toMatchObject({ email: { salaryReceived: false } });
});

test("a password change keeps both tabs logged in, even when the old token ends at once", async ({ page, api }) => {
  let valid = "old-token";
  let finish = () => {};
  const held = new Promise<void>((resolve) => { finish = resolve; });
  // Every private read checks the token, as the real API does.
  for (const [key, body] of Object.entries(api.routes)) {
    if (key.startsWith("GET ") && key !== "GET /health") api.routes[key] = (call: Call) => (call.token === valid ? answer(200, body) : answer(401, { statusCode: 401 }));
  }
  api.routes["POST /auth/password/change"] = async () => {
    valid = "new-token";
    await held;
    return answer(200, { accessToken: "new-token" });
  };
  await page.goto("/login");
  await page.evaluate(() => localStorage.setItem("paysplit.accessToken", "old-token")); // Remember me
  await page.goto("/settings");
  await settled(page);
  const other = await page.context().newPage();
  await other.goto("/dashboard");
  await settled(other);

  const card = page.getByRole("region", { name: "Security" });
  await card.getByLabel("Current password").fill("Example-Pass-1!");
  await card.getByLabel("New password", { exact: true }).fill("Example-Pass-2!");
  await card.getByLabel(/Confirm/).fill("Example-Pass-2!");
  await card.locator("button[type=submit]").click();
  await expect.poll(() => api.calls.some((call) => call.path === "/auth/password/change")).toBe(true);

  // Reads that start in both tabs while the change is being sent are refused, and wait.
  const refused = () => api.calls.filter((call) => call.method === "GET" && call.token === "old-token" && call.path.startsWith("/transactions?")).length;
  const before = refused();
  await other.getByRole("link", { name: "Transactions" }).first().click();
  await expect.poll(refused).toBeGreaterThan(before);
  await page.getByRole("link", { name: "Transactions" }).first().click();
  await expect.poll(refused).toBeGreaterThan(before + 1);
  finish();

  for (const tab of [page, other]) {
    await expect(tab.getByRole("main").getByRole("link", { name: "December salary" }).first()).toBeVisible();
    await expect(tab).toHaveURL(/\/transactions/);
  }
  const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }));
  expect(stored).toContain("new-token");
  expect(stored).not.toContain("old-token");
  expect(stored).not.toContain("Example-Pass");
});

test("focus never falls back to the top of the page after a delete or a resend", async ({ page, api }) => {
  await api.signIn();
  const rules = (api.routes["GET /split-rules"] as { data: { id: string }[] }).data;
  api.routes["DELETE /split-rules/r-mum"] = () => {
    api.routes["GET /split-rules"] = { data: rules.filter((rule) => rule.id !== "r-mum") };
    return answer(200, {});
  };
  await page.goto("/split-rules");
  await settled(page);
  await page.getByRole("button", { name: "Delete Mum" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Delete/ }).click();
  await expect(page.getByRole("button", { name: "Delete Mum" })).toHaveCount(0);
  await expect(page.locator("#split-rule-list-title")).toBeFocused();

  api.routes["DELETE /beneficiaries/b-mum"] = () => answer(200, {});
  await page.goto("/beneficiaries/b-mum");
  await settled(page);
  await page.getByRole("button", { name: /^Delete/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Delete/ }).click();
  await expect(page).toHaveURL(/\/destination/);
  await expect(page.locator("h1:visible")).toBeFocused();
});

test("an unknown address shows PaySplit's own page with a way home", async ({ page }) => {
  expect((await page.goto("/no-such-page"))?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "We can't find that page" })).toBeVisible();
  await page.getByRole("link", { name: "Go to the home page" }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
});

test("Enter saves a Wallet", async ({ page, api }) => {
  await api.signIn();
  api.routes["PATCH /wallets/w-save"] = { id: "w-save", name: "Holidays", balance: 1_250_050, accentColor: "purple" };
  api.routes["GET /categories"] = [{ id: "c1", name: "Savings", slug: "savings" }];
  await page.goto("/destination");
  await settled(page);
  await page.getByRole("button", { name: /^Edit Holiday/ }).click();
  const name = page.getByRole("dialog").getByLabel("Wallet name");
  await expect(page.getByRole("dialog").getByLabel("Category")).toHaveValue("c1");
  await name.fill("Holidays");
  await name.press("Enter");
  await expect(page.getByRole("dialog")).toBeHidden();
  expect(api.calls.find((call) => call.method === "PATCH")?.body).toMatchObject({ name: "Holidays" });
  await expect(page.getByRole("list", { name: "Notifications", exact: true }).getByText("Holidays saved.")).toBeVisible();
});
