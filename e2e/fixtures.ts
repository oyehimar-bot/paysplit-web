import { test as base, type Page } from "@playwright/test";

export interface Call { method: string; path: string; body: unknown; token: string | null }
interface Answer { status: number; body: unknown }
type Route = unknown | ((call: Call) => Answer | Promise<Answer>);
export const answer = (status: number, body: unknown): Answer => ({ status, body });

export const API = "https://api.paysplit.invalid";
const APP = `http://localhost:${process.env.E2E_PORT ?? "3461"}`;
const TOKEN_KEY = "paysplit.accessToken";

const WALLETS = [
  { id: "w-rent", name: "Rent and bills", balance: 20_000_000, targetAmount: 60_000_000, accentColor: "teal", category: { id: "c1", name: "Savings" }, createdAt: "2026-10-01T09:00:00Z" },
  { id: "w-save", name: "Holiday savings with a long name", balance: 1_250_050, accentColor: "purple", category: { id: "c1", name: "Savings" }, createdAt: "2026-10-02T09:00:00Z" },
];
const BENEFICIARIES = [
  { id: "b-mum", accountName: "Ngozi Obi", bankName: "GTBank", accountNumber: "******6789", status: "active", category: { id: "c2", name: "Family" } },
  { id: "b-land", accountName: "Oluwaseun Adebayo-Williams Properties", bankName: "Access Bank", accountNumber: "******1122", status: "paused" },
];
const RULES = [
  { id: "r-rent", name: "Rent", priority: 1, destinationType: "wallet", walletId: "w-rent", method: "fixed", value: 30_000_000, status: "active" },
  { id: "r-mum", name: "Mum", priority: 2, destinationType: "beneficiary", beneficiaryId: "b-mum", method: "percentage", value: 12.5, status: "active" },
  { id: "r-save", name: "Holiday", priority: 3, destinationType: "wallet", walletId: "w-save", method: "fixed", value: 5_000_000, status: "paused" },
];
const tx = (id: string, over: object = {}) => ({
  id, reference: `PS-REF-${id}`, description: "Rent", type: "beneficiary_transfer", direction: "out", amount: 1_250_050, currency: "NGN", status: "success",
  createdAt: "2026-12-05T10:30:00Z", source: "Salary Account", destination: { name: "Musa Bello", bankName: "GTBank", accountNumber: "******6789" }, ...over,
});
const TRANSACTIONS = [
  tx("t1"),
  tx("t2", { description: "December salary", type: "salary_credit", direction: "in", amount: 85_000_000, source: "Example Employer", destination: "Salary Account" }),
  tx("t3", { description: "Holiday savings", type: "wallet_allocation", status: "pending" }),
  tx("t4", { description: "Data plan", status: "failed" }),
  tx("t5", { description: "School fees", status: "reversed" }),
];
const RUN = {
  id: "run-1", status: "completed", trigger: "manual", createdAt: "2026-12-05T10:30:00Z", totalAllocated: 31_250_050,
  transactions: [{ id: "t1", splitRuleName: "Rent", destinationName: "Rent and bills", amount: 30_000_000, status: "success" }, { id: "t9", splitRuleName: "Mum", destinationName: "Ngozi Obi", amount: 1_250_050, status: "success" }],
  skipped: [{ id: "s1", splitRuleName: "Holiday", reason: "INSUFFICIENT_BALANCE" }],
};
const NOTES = [
  { id: "n1", title: "Salary received", body: "Your December salary arrived.", read: false, createdAt: "2026-12-05T10:30:00Z" },
  { id: "n2", title: "Split Run completed", body: "Two transfers went through.", read: true, createdAt: "2026-12-05T10:31:00Z" },
];
/** The shape the real API sends. */
const onboarding = (kycCompleted: boolean, setupChecklist: object) => ({
  onboarding: { setupChecklist, progress: { signupCompleted: true, kycCompleted, setupCompleted: false, percent: kycCompleted ? 67 : 33 }, nextStep: kycCompleted ? "setup" : "kyc" },
});
const check = (status: string) => ({ status, failureReason: null, attemptsRemaining: 3, retryAvailableAt: null });
const channel = (on: boolean) => ({ salaryReceived: on, splitCompleted: on, transferUpdates: on, accountUpdates: on });

/** A verified Customer with some of everything. Keys match with the query string first, then without it. */
export const customer = (): Record<string, Route> => ({
  "GET /health": { status: "ok" },
  "GET /auth/me": { user: { id: "u1", email: "ada@example.com", firstName: "Ada", lastName: "Obi" } },
  "POST /auth/logout": { success: true },
  "GET /dashboard/summary": {
    currency: "NGN",
    salaryAccount: { balance: 25_000_000, accountNumber: "******2345", accountName: "Ada Obi", status: "active" },
    salaryReceived: { amount: 85_000_000, period: "December" },
    allocated: { amount: 61_250_000, activeRules: 2, percentOfSalary: 72 },
    wallets: { total: 21_250_050, count: 2, withTargetCount: 1 },
    nextSplitRun: { date: "2026-12-25", fundStatus: "unavailable" },
    nextPayday: "2026-12-25",
    partition: { remaining: 23_750_000, wallets: 40_000_000, beneficiaries: 21_250_000 },
  },
  "GET /dashboard/cash-flow": {
    currency: "NGN",
    monthOverMonth: 18,
    buckets: [14, 18, 12, 22, 26, 19, 24, 20, 30].map((wallets, index) => ({ month: `2026-0${index + 3}`.replace(/-0(\d\d)$/, "-$1"), wallets: wallets * 1_000_000, beneficiaries: (34 - wallets) * 500_000 })),
  },
  "GET /setup/progress": onboarding(true, { salaryDateSet: true, hasWallet: true, hasBeneficiary: true, hasSplitRule: false, completed: false }),
  "GET /setup/income": { employerName: "Example Employer", monthlyAmount: 85_000_000, paydayDay: 25 },
  "GET /kyc/status": { status: "approved", countryCode: "NG", steps: { identity: check("approved"), liveness: check("approved") } },
  "GET /kyc/countries": [
    { code: "NG", name: "Nigeria", dialCode: "+234", currency: "NGN", region: "nigeria", methods: ["bvn", "nin"] },
    { code: "GH", name: "Ghana", dialCode: "+233", currency: "GHS", region: "international", methods: ["passport", "drivers_license"] },
  ],
  "GET /salary-account": { status: "active", balance: 25_000_000, currency: "NGN", accountNumber: "0123452345", bankName: "Example MFB", accountName: "Ada Obi" },
  "GET /categories": [{ id: "1bfbd459-e6ff-4907-aaf2-5472b99cbd9d", name: "Savings", slug: "savings" }],
  "GET /banks": [{ code: "058", name: "GTBank" }],
  "GET /wallets": WALLETS,
  "GET /wallets/accent-colors": ["teal", "purple", "blue"],
  "GET /wallets/w-rent": WALLETS[0],
  "GET /wallets/activity": { items: TRANSACTIONS.slice(0, 3), total: 3 },
  "GET /wallets/w-rent/transactions": { items: TRANSACTIONS.slice(0, 3), total: 3 },
  "GET /beneficiaries": BENEFICIARIES,
  "GET /beneficiaries/b-mum": BENEFICIARIES[0],
  "GET /beneficiaries/b-mum/transactions": { items: TRANSACTIONS.slice(0, 1), total: 1 },
  "GET /split-rules": { data: RULES },
  "GET /split-rules/summary": { baselineSalary: 85_000_000, totalAllocated: 40_625_000, remainder: 44_375_000, currency: "NGN" },
  "GET /split-runs": { data: [RUN], meta: { total: 1 } },
  "GET /split-runs/run-1": RUN,
  "GET /transactions": { items: TRANSACTIONS, total: TRANSACTIONS.length },
  ...Object.fromEntries(TRANSACTIONS.map((item) => [`GET /transactions/${item.id}`, item])),
  "GET /notifications": { items: NOTES, unreadCount: 1, total: 2 },
  "GET /users/me/profile": { firstName: "Ada", lastName: "Obi", email: "ada@example.com", phoneNumber: "+2348012345678", accountId: "PS-1029", memberSince: "2026-03-05T10:00:00Z", tier: "Tier 2" },
  "GET /users/me/notification-preferences": { email: channel(true), sms: channel(false), push: channel(true) },
});

/** A new Customer: nothing set up yet. */
export const newCustomer = (): Record<string, Route> => ({
  ...customer(),
  "GET /dashboard/summary": {},
  "GET /dashboard/cash-flow": { buckets: [] },
  "GET /setup/progress": onboarding(false, { salaryDateSet: false, hasWallet: false, hasBeneficiary: false, hasSplitRule: false, completed: false }),
  "GET /setup/income": null,
  "GET /kyc/status": { status: "not_started", steps: { identity: check("not_started"), liveness: check("not_started") } },
  "GET /salary-account": { status: "not_issued" },
  "GET /wallets": [],
  "GET /wallets/activity": { items: [], total: 0 },
  "GET /beneficiaries": [],
  "GET /split-rules": { data: [] },
  "GET /split-rules/summary": {},
  "GET /split-runs": { data: [], meta: { total: 0 } },
  "GET /transactions": { items: [], total: 0 },
  "GET /notifications": { items: [], unreadCount: 0, total: 0 },
});

export interface MockedApi {
  routes: Record<string, Route>;
  calls: Call[];
  /** Start the page already logged in (this tab only). */
  signIn: () => Promise<void>;
}

async function mockNetwork(page: Page, api: MockedApi, problems: string[]) {
  await page.context().route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin === APP || url.protocol === "blob:" || url.protocol === "data:") return route.continue();
    if (url.origin !== API) {
      problems.push(`Blocked ${request.method()} ${url.origin}`);
      return route.abort();
    }
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const path = url.pathname.replace("/api/v1", "");
    const raw = request.postData();
    const call: Call = { method: request.method(), path: path + url.search, body: raw?.startsWith("{") ? JSON.parse(raw) : raw, token: request.headers().authorization?.replace("Bearer ", "") ?? null };
    api.calls.push(call);
    const key = [`${call.method} ${call.path}`, `${call.method} ${path}`].find((item) => item in api.routes);
    if (!key) problems.push(`Not mocked: ${call.method} ${call.path}`);
    const found = key ? api.routes[key] : undefined;
    const result = !key ? answer(404, { statusCode: 404 }) : typeof found === "function" ? await (found as (c: Call) => Answer | Promise<Answer>)(call) : answer(200, found);
    return route.fulfill({ status: result.status, headers, contentType: "application/json", body: JSON.stringify(result.body) });
  });
}

/** Every test gets the mocked API, and fails on a request that isn't mocked, a page error or a CSP violation. */
export const test = base.extend<{ api: MockedApi }>({
  api: [async ({ page }, provide) => {
    const problems: string[] = [];
    const api: MockedApi = {
      routes: customer(),
      calls: [],
      signIn: async () => void (await page.addInitScript((key) => {
        // Once per tab, so a logout or a 401 stays signed out.
        if (sessionStorage.getItem("e2e.seeded")) return;
        sessionStorage.setItem("e2e.seeded", "1");
        sessionStorage.setItem(key, "e2e-token");
      }, TOKEN_KEY)),
    };
    // On the context, so a second tab is watched too.
    page.context().on("weberror", (error) => problems.push(`Page error: ${error.error().message}`));
    page.context().on("console", (message) => {
      if (/Content Security Policy|Hydration|Minified React error/i.test(message.text())) problems.push(message.text());
    });
    await mockNetwork(page, api, problems);
    await provide(api);
    base.expect(problems, "no unmocked or blocked requests, page errors or CSP violations").toEqual([]);
  }, { auto: true }],
});
export { expect } from "@playwright/test";

/** Content has loaded: no skeletons and fonts are in. */
export async function settled(page: Page) {
  await page.waitForFunction(() => Boolean(document.querySelector("h1")) && !document.querySelector("[aria-busy=true]"), undefined, { timeout: 60_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}
