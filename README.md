# PaySplit customer web app

**Live site:** https://paysplit-web-dun.vercel.app

**Demo video (3:27):** https://drive.google.com/file/d/1tOBzxQ_U_SLOOtdrpCpNhlP8gxn-kOp1/view?usp=sharing

This is the Next.js (App Router) customer app for PaySplit. It contains only the customer app; there are no `/admin/*` routes. Tool choices, trade-offs, the security model and known limits are in [TOOL_CHOICE_WRITEUP.md](./TOOL_CHOICE_WRITEUP.md). Decisions are in [docs/adr](./docs/adr), and the words the app uses are in [docs/GLOSSARY.md](./docs/GLOSSARY.md).

## Setup

```bash
cp .env.example .env.local   # public API base URL only, no secrets
npm install
npm run dev                  # http://localhost:3000
```

You need Node.js 22 and npm. A CORS preflight check on 2026-12-15 from `http://localhost:3000` and from a Vercel-style origin was allowed (204).

| Variable | Required | What it is |
| --- | --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | No | The API address, ending in `/api/v1`. Also used for the `connect-src` security header. Without it, the app uses the hosted PaySplit API. |
| `NEXT_PUBLIC_IMAGE_ORIGIN` | No | The origin that serves profile photos, if it isn't the API. Without it the browser blocks those photos and the app shows initials. |

Both are public and are built into the browser code, so never put a secret in them.

| Script | What it does |
| --- | --- |
| `npm test` | Vitest + React Testing Library (all network calls are mocked). Runs in 2 workers at most: more made slow tests time out on a busy machine. |
| `npm run typecheck` | `next typegen && tsc --noEmit` (typegen writes the route types, so this works on a clean checkout) |
| `npm run lint` | ESLint (next core-web-vitals + TypeScript) |
| `npm run build` | Production build |
| `npm run check` | Type check, lint, unit tests and build |
| `npm run test:e2e` | Playwright smoke and accessibility tests. See "Browser tests". |

## Approach

1. **Contract first.** The OpenAPI file describes requests but leaves every success body untyped. So each endpoint has an adapter that checks the answer before it reaches the screen. A value that is missing or unreadable shows as "Not available yet" or an error, never as zero, success or active.
2. **Exact money.** Every amount is a whole number of Minor Units. Typed amounts are split as text, so no rounding error can creep in.
3. **No silent double sends.** The API has no idempotency key, so a money request without a clear answer is remembered, and the Customer decides about the next try.
4. **Accessible by default.** Real labels, full keyboard use, visible focus, status shown as icon plus words, and layouts from 320 px up. axe and keyboard checks run in a real browser.
5. **Tested at three levels.** Unit tests for the maths and adapters, component tests for behaviour, and browser tests for the core flows. All of them use mocked answers.
6. **The design is followed where the API supports it.** The differences, with reasons, are in the write-up.

## Structure

```
src/
  app/                 routes: / , (auth)/login|signup|forgot-password ,
                       (app)/dashboard|transactions|destination|split-rules|notifications|settings|kyc|setup/income
  components/ui/       accessible primitives (Button, Field, Input, Checkbox, Banner, Card, Dialog, StatusBadge, states, icons)
  components/app/      app shell: top nav (desktop), bottom nav (mobile), page header
  features/auth/       signup (3 steps), login, forgot/reset password, form schemas, countdown
  features/dashboard/  hero, setup checklist, balance cards, cash-flow chart, salary partition, recent activity
  features/kyc/        KYC stepper (profile, ID, selfie), Salary Account panel, add BVN/NIN dialog
  features/destinations/ Wallets, Beneficiaries, Move to Salary Account
  features/split-rules/ Split Rules, Run Split Run now, Split Run history and detail
  features/money-attempts/ unconfirmed money attempts, shared by Run Split Run now and Move (ADR-0004)
  features/setup/      Salary and Payday form (PUT /setup/income)
  features/transactions/ Transactions list, filters, CSV statement, details and printable receipt
  features/notifications/ header bell with unread badge, notifications page
  features/settings/   profile and photo, Salary and Payday, notification preferences, password
  lib/money/           Minor Unit parsing/formatting (ADR-0003)
  lib/api/             fetch client, Zod adapters, endpoints, error normalisation (ADR-0002)
  lib/auth/            token store, session hooks, AuthGuard (ADR-0001)
  lib/setup-dismissal  "Dismiss setup checklist", per Customer, removed on logout
  styles/tokens.css    design tokens; Tailwind theme bridge is in app/globals.css
e2e/                   Playwright: smoke.spec.ts, a11y.spec.ts, photos.spec.ts, and the mocked API in fixtures.ts
```

## Browser tests

`npm run test:e2e` needs Google Chrome. It makes a production build of its own in `.next-e2e`, starts it on port 3461 (set `E2E_PORT` for another one), and never reaches the hosted API:

- The build uses the address `https://api.paysplit.invalid`, which can't exist.
- `e2e/fixtures.ts` answers every API call. A call that isn't mocked, a request to any other site, a page error or a Content Security Policy violation fails the test.

`smoke.spec.ts` covers login, logout and the private-page guard, sign-up, KYC, creating a Wallet and its Split Rule, Run Split Run now, Transactions, the printed receipt, Settings, a password change with two tabs open, the 404 page, and where focus goes after login, logout and a delete. `a11y.spec.ts` visits the public and private pages at 320, 390, 768, 1024 and 1440 px with axe (WCAG 2.0 to 2.2, A and AA), and checks for sideways scrolling and controls cut off at the screen edge. It tabs through each page and compares every control with and without focus. It also opens the Wallet, Move, Beneficiary, Split Rule, delete and Run Split Run dialogs. It doesn't visit the 404 page or the KYC steps after the first.

`photos.spec.ts` checks that KYC photos lose their location data and file name before upload.

These checks don't replace a screen reader test or a manual WCAG audit.

## Rules this code enforces

- **Money:** `parseToMinorUnits("19.99") === 1999`. Decimal strings are split into integer and fraction parts and combined with BigInt, so `parseFloat` is never used. The result is bounded by `Number.MAX_SAFE_INTEGER`. Amounts are displayed with `Intl.NumberFormat` using tabular numerals.
- **Tokens:**
  - The `setupToken` exists only in `SignupFlow` React state and is never written to storage.
  - The `accessToken` is kept in memory plus `localStorage` when **Remember me** is checked, otherwise in memory plus `sessionStorage`.
  - The token is cleared on logout (even if the API call fails), when an authenticated call gets a 401 that is about the token (`UNAUTHORIZED`, `HTTP_401`, `INVALID_TOKEN` or `TOKEN_EXPIRED`; a wrong current password is only a field error), and in other tabs through the `storage` event. A 401 waits only while a password change is being sent; see "Password change" below.
- **Offline:** a save made without a connection fails at once and says so. Nothing is queued or sent on reconnect.
- **API responses:** every JSON response is parsed with a Zod adapter in `lib/api/` (one file per area). The CSV statement has its own check. If the shape has drifted, the client throws an `ApiError` with code `INVALID_RESPONSE` and does not echo the payload. The backend's own error and reason text is never shown: known codes have our own sentence, and anything else gets a general one. Error bodies are normalised from the NestJS shape `{message, error, statusCode, code?}`.
- **Browser security:** every route sets a Content Security Policy that limits connections to this app and the configured API origin, blocks framing and plugins, and limits form destinations. `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options` and a camera-only `Permissions-Policy` are also set. Inline scripts and styles are allowed for the current Next.js rendering setup; remote scripts are not.
- **Accessibility:**
  - Every input has a `<label>`, and its errors and hints are linked with `aria-describedby` and `aria-invalid`.
  - The first field with an error receives focus.
  - When a step changes, focus moves to the new step's heading.
  - Focus is shown with a 2px ring and 2px offset from `--focus-ring`.
  - Status is always shown as an icon plus a text label.

## What was checked against the real API

The automated tests use mocked answers only. Separately, these parts were tried against the hosted API on 15 and 16 December 2026, with a new test account and made-up data. The second round was on the live site.

**Worked:**

- sign-up, the email code, setting a password, and logging in again,
- the dashboard for a new Customer: the setup checklist, the verification prompt and the empty states,
- Settings: changing the name, the salary and the notification preferences. Each change was still there after a reload,
- Wallets: creating one, editing it and deleting it,
- the saved salary on Split Rules, and the prompt to verify your identity on Beneficiaries and Split Rules,
- empty lists for transactions, notifications, Beneficiaries, Split Rules and Split Runs, plus the bank list, accent colours, and KYC countries and status.

On the live site, the landing page and six signed-in pages (Dashboard, Split Rules, Destination, Transactions, Settings, KYC) didn't scroll sideways at 390 and 768 px.

This also showed the real shapes of the setup checklist, the Split Rules summary, the Wallet count and the KYC steps. The app was changed to match them, and the mocks now use those shapes.

**Not checked:** sending KYC details, and everything behind KYC approval: saving a Beneficiary or Split Rule, an active Salary Account, a Split Run, transactions with data, the receipt and CSV rows. Moving money out of a Wallet, notifications with data, the profile photo and changing the password weren't tried either. The API documentation gives no test BVN, NIN or ID, so KYC approval couldn't be reached.

## Assumptions about undocumented auth response bodies

The OpenAPI spec documents request DTOs but not success bodies. See "What was checked against the real API" for the part that is confirmed. The rest are assumptions. The adapters accept documented candidate fields, strip unknown fields, and reject empty 200 responses and HTML responses. The assumptions are:

| Call | Assumed success body |
| --- | --- |
| `POST /auth/signup`, `/auth/email/resend` | A non-empty JSON object; `resendAvailableInSeconds` is read if present, otherwise cooldown defaults to **60 s**. |
| `POST /auth/password/forgot`, `/auth/password/verify-code`, `/auth/password/reset`, `/auth/logout` | Any non-empty JSON body is discarded, or the endpoint may return `204 No Content`. The body is never passed into the mutation cache. |
| `POST /auth/email/verify` | `{ setupToken }`. The alias `token` is also accepted. |
| `POST /auth/password/set` (Bearer setupToken), `POST /auth/login` | `{ accessToken, user? }`. The alias `token` is also accepted. An invalid optional `user` is dropped; a valid one is reduced to `id`, `email`, `firstName` and `lastName`. |
| `GET /auth/me` | `{ user }` or user fields at the root. `id` and `email` are required; only `id`, `email`, `firstName` and `lastName` reach the cache. |
| All | An optional `{ data: … }` envelope is unwrapped. Empty 200 bodies and HTML are rejected as `INVALID_RESPONSE`; empty 204 responses are accepted only by endpoints whose adapter permits them. |

Other notes:

- Login with `code: "ACCOUNT_SETUP_INCOMPLETE"` sends the Customer to `/signup` at the verify step. The email is handed over in React context, not in the URL.
- Password reset sends `{ email, newPassword }`, with no token, as the DTO specifies. "Resend code" calls `/auth/password/forgot` again.
- New accounts that finish signup get a session-only token, because they never opted into Remember me.
- Fonts (Inter only) load through `next/font/google`, which needs network access at build time.

## Assumptions for the dashboard, KYC and Salary Account

The spec documents request DTOs but not most success bodies. Each adapter reads a short list of candidate keys and shows "Not available yet" for anything missing, instead of failing the whole widget. **Every amount must be an integer in Minor Units** (kobo for NGN), either a JSON number or an integer string. A decimal amount fails the adapter with `INVALID_RESPONSE` rather than being guessed at. Transaction rows are the exception: there only that row says "Not available yet".

| Call | Assumed success body |
| --- | --- |
| `GET /dashboard/summary` | `salaryAccount.{balance, maskedAccountNumber, accountName, status}`, `salaryReceived.{amount, period}`, `splitAllocation` or `allocated` `.{activeRules, percentOfSalary}`, `wallets.{total, count, withTargetCount}`, `nextSplitRun.{date, fundStatus}`, `nextPayday`, `partition.{wallets, beneficiaries, remaining}`, `currency`. Each figure is shown on its own card; the UI never adds them together. |
| `GET /dashboard/cash-flow` | A list under `buckets`, `series`, `months` or `points` (or a bare array). Each item has `period`, `toWallets` and `toBeneficiaries` in Minor Units (confirmed; a few other names are accepted). Called without `from`/`to` until the Customer picks dates, so the server default (9 months) applies; picked dates are sent as `YYYY-MM-DD`. `monthOverMonth` is `{ current, previous, changePercent }` (confirmed); a plain percent number is accepted too. When the percent is `null` or missing, no change is shown. A label such as `2026-12` shows as "Dec 2026", a full date as "1 Dec", and any other label as sent. |
| `GET /setup/progress` | **Confirmed shape:** `{ onboarding: { setupChecklist: { salaryDateSet, hasWallet, hasBeneficiary, hasSplitRule, completed }, progress, nextStep } }`. A missing step counts as not done. The percentage on the card comes from these four steps, because `progress.percent` also counts sign-up and KYC. |
| `GET /setup/income` | `{ employerName, monthlyAmount, paydayDay, currency? }` or `null` when not set. `PUT` may wrap it as `{ income, onboarding }`. |
| `GET /transactions?limit=5` | `items[]` or `transactions[]`, each with `amount` plus `direction: in/out`, or a ready `signedAmount`. Status values are `pending/success/failed/reversed`. |
| `GET /notifications?limit=5` | `items[]` with `title`, `read`/`readAt`, `createdAt`, and `unreadCount`. If `unreadCount` is missing, unread items in the page are counted. |
| `GET /kyc/status` | `{ status, currentStep, countryCode, phoneNumber, reason }`, and `steps.identity` and `steps.liveness` with `{ status, failureReason, attemptsRemaining, retryAvailableAt }`. `currentStep` may be a name (`profile`/`identity`/`liveness`, with aliases) or 1-3. If it is missing, it is derived from `steps.{profile, identity, liveness}.status`. `approved` and `pending_review` never show a step. |
| `GET /salary-account` | `{ status, balance, currency, actionRequired, failureReason }`. Bank details are read from the root, `accounts[0]`, `fundingAccounts[0]`, `virtualAccount` or `account`. A missing or unknown status is an error. `actionRequired: "add_bvn_or_nin"` opens the recovery dialog. |
| `POST /salary-account/identity` | Returns the updated Salary Account, which replaces the cached one. |

## Assumptions for Wallets and Beneficiaries

The OpenAPI file describes these endpoints and request fields but provides no success examples for Wallets, Beneficiaries, or bank account resolution. The adapters therefore accept the candidate fields below, strip unrecognized fields, and reject decimal money values. Money fields are integer Minor Units only.

| Call | Assumed success body |
| --- | --- |
| `GET /wallets`, `GET /wallets/{id}` | A Wallet object or a list under `data`, `items`, `results`, `rows` or `records`; fields include `id`, `name`, integer `balance`, optional integer `targetAmount`, `accentColor`, and category fields. Goal progress is computed from the two integer amounts when the API omits it. A reported `progressPercent` (not in OpenAPI) is read as a whole percent 0–100, so `1` means 1%. |
| `GET /wallets/accent-colors` | A list of known Wallet accent names, optionally under a common list envelope. Unknown names are ignored; the UI falls back to the supported token palette. |
| `GET /wallets/activity`, `GET /wallets/{id}/transactions` | A list under a common list envelope; each item may identify its reference, destination, category, date, direction, status and integer Minor Unit amount. Missing optional values display as unavailable. |
| `POST /wallets`, `PATCH /wallets/{id}` | Returns the created or updated Wallet, or a wrapper with a `wallet` property. Create/update requests send `name`, `categoryId`, `accentColor` and integer `targetAmount` (or `null`). |
| `GET /banks` | A list of `{ code, name }` records, optionally under a common list envelope. |
| `POST /beneficiaries/resolve` | Returns `accountName` and optional bank details for `{ bankCode, accountNumber }`. The account number is masked before the response enters component state. The raw NUBAN is not used in query keys; lookup and create mutation records use `gcTime: 0` so they are discarded as soon as they are unobserved. |
| `GET /beneficiaries`, `GET /beneficiaries/{id}` | A Beneficiary object or list under a common list envelope. `accountNumber` is masked in the adapter before data reaches the query cache. A missing `status` shows as "Status unknown", with both Pause and Resume. |
| `POST /beneficiaries`, `PATCH /beneficiaries/{id}` | Returns a Beneficiary or wrapper. Create sends the bank code, 10-digit account number, category and optional narration; it deliberately omits the resolved `accountName`. Update sends editable category, narration and/or status only. |
| `POST /wallets/{id}/move` | Accepts `{ amount }` as a positive integer Minor Unit amount. The form rejects values above the Wallet's known available balance before sending. When the balance is unknown (`null`), the dialog says so and leaves the check to the server's `422 INSUFFICIENT_BALANCE`. Success needs a JSON object body without `success: false`; a `2xx` whose body is empty, HTML, cut off, or reports a failed or unknown status is treated as unconfirmed. This status check is an assumption: OpenAPI doesn't document the body. Wallets and the Salary Account refresh after every outcome. See "Unconfirmed money attempts". |

Delete of a non-empty Wallet maps `409 WALLET_NOT_EMPTY` to explicit recovery copy and swaps the primary action for Move money. A bank lookup `422` (`ACCOUNT_NOT_FOUND`, `UNKNOWN_BANK`) asks the Customer to check the number; a `5xx`, `BANK_LOOKUP_UNAVAILABLE` or network error offers Try again. After a successful create, the form, lookup and create mutation are all reset so the raw NUBAN leaves memory. List, detail and lookup calls are mocked in tests; no test or smoke run submits data to the hosted sandbox.

## Response rules

- **Empty bodies:** a `200` with an empty body is rejected as `INVALID_RESPONSE` on every route that expects a body. Exempt are `204`s, acknowledgement routes (logout, forgot/verify/reset password, deletes) and `GET /setup/income`, whose empty body is documented as "no income set yet".
- **Statuses must be recognised:** KYC status (`not_started`, `in_progress`, `pending_review`, `action_required`, `approved`, `rejected`) and Salary Account status (`not_issued`, `pending`, `active`, `failed`, `closed`) are required. A missing or unknown value is a parse error, never a default.
- **Liveness and identity results:** a missing `status` is never read as approved. The app then reloads `GET /kyc/status`; `approved` moves on, `rejected`/`action_required`/`failed` show a retry banner, anything else shows the review screen.
- **Uploads:** every photo is re-encoded to JPEG in the browser (stripping metadata) and sent with a fixed file name (`front.jpg`, `back.jpg`, `selfie.jpg`), never the Customer's own file name. Files whose bytes are not JPEG or PNG are refused.
- **Currency while loading:** until the Salary Account or KYC country says which currency applies, amounts show as plain numbers and fields say "Amount" without a code. NGN is used only when both have answered, or failed, without a currency.
- **More than 100 Beneficiaries:** the app loads every page of `GET /beneficiaries` (100 each). A page with fewer than 100 is taken as the last one. If a page adds no new ids, loading stops.
- **Setup checklist:** "Dismiss" is remembered per Customer in this browser and removed on logout.
- **Toasts** move to the top of the screen when they would cover the control that has keyboard focus.
- **Error copy:** unknown `4xx` codes show app-owned copy by status; the backend `message` is never shown to Customers.

## Assumptions for Split Rules and Split Runs

No success examples exist for Split Rules or Split Runs, so the adapters accept the candidate fields below. Fixed values are integer Minor Units. Percentages are held as integer basis points (1% = 100) and money from a percentage is `floor(baseline × basisPoints / 10000)` using BigInt.

| Call | Assumed success body |
| --- | --- |
| `GET /split-rules?page=1&limit=100` | A list under `data`, `rules`, `splitRules` or a common list envelope. One page of 100 holds every Split Rule because priority is limited to 1–100. |
| Split Rule `value` | For `method: "percentage"`, a percent number or numeric string from 0 to 100 that maps to whole basis points within a 1e-6 tolerance (so `12.5` and `30.000000000000004` are read as 1250 and 3000). For `method: "fixed"`, an integer Minor Unit amount. A value that fails either check marks only that Split Rule as unreadable ("Not available", left out of client totals, and the edit dialog asks for a new value); the rest of the list still loads. Requests send the same shapes. |
| Split Rule `status` | `active` or `paused`, as in OpenAPI's request body. A missing or unrecognised status shows as "Status unknown", never as Active. See "Unknown Split Rule status" below. |
| Split Rule `priority` | An integer; values outside 1–100 are kept for ordering but shown as "Priority unknown", and any reorder involving them renumbers 1..n. A missing priority sorts last. New Split Rules suggest max+1 of the in-range priorities. |
| `GET /split-rules/summary` | `baselineSalary` (confirmed), `totalAllocated`, `remainder` and `currency`, all optional. The bar and figures use client maths from active Split Rules and the baseline, and fall back to the summary figures when there is no baseline. |
| `POST /split-rules`, `PATCH /split-rules/{id}` | Returns the Split Rule or a wrapper with `rule` or `splitRule`. PATCH sends only changed fields, but always sends `method` and `value` together. New Split Rules default to priority max+1. |
| Reorder | No bulk endpoint exists, so Move up/down sends one PATCH per changed priority, in sequence. It reuses the existing priorities when they are distinct and otherwise renumbers 1..n. On failure it reverts the PATCHes that succeeded (best effort) and restores the cached order. |
| `POST /split-runs` | Returns a Split Run, or `{ splitRun | run, transactions, skipped }`. Items are read from the run first, then from the root. |
| `GET /split-runs?page=&limit=`, `GET /split-runs/{id}` | A page under a common list envelope with `total` or `meta.total`. `trigger` values `payday`/`automatic` show as automatic and `manual`/`run_now` as manual; anything else is unknown. Item statuses `processing`, `pending` and `retrying` count as still processing. Only `success`/`successful`/`succeeded`/`completed`/`allocated` count as Allocated; `failed`/`reversed`/`declined`/`cancelled`/`error` show as "Didn't go through"; a missing or unrecognised status shows as "Status unknown", never as Allocated. |
| Currency | Taken from the summary only when it is a three-letter upper-case code; otherwise the display currency is used. If `Intl` still can't format a code, the amount shows as the plain code plus the decimal amount. A route-level error boundary (`split-rules/error.tsx`) catches anything else. |

UI choices for Split Rules:

- **Deep link:** `/split-rules?destinationId=…` opens the edit dialog when that Wallet or Beneficiary already has a Split Rule, otherwise the create dialog with it preselected. The query string is then cleared.
- **Glossary over Figma copy:** "Add Split Rule", "All Split Rules", "Remainder in your Salary Account" and "Fixed amount (NGN)" replace the Figma wording. Run Split Run now and Split Run history are not in Figma; the brief asks for them.
- **Run Split Run now** never retries on its own and follows "Unconfirmed money attempts" below. The result title and toast follow the real status: "Split Run finished" (the only success tone) needs a completed status with no failed, unknown or processing transfer; the others are "Split Run started", "Split Run partially completed", "Split Run didn't go through" and "We couldn't confirm this Split Run".
- **Processing Split Runs** refresh every 15 s (every 60 s after 20 updates) in the history and the detail, and stop once nothing is processing.
- **Reorder** uses Move up/Move down buttons (keyboard and screen reader friendly). Drag and drop was left out. If reverting a failed reorder also fails, a warning toast asks the Customer to check their Split Rules.
- **Over the salary:** while active Split Rules already exceed the monthly salary, edits that don't raise the total (rename, pause, reduce) can still be saved; anything the app knows would add to it is blocked, including Resume. When the status of a Split Rule is unknown, the app can only check the part that is certainly active, and PaySplit has the last word.
- **Unknown Split Rule status:** it is not drawn in the bar or counted, and the page then shows PaySplit's own summary figures for the totals instead of its own maths, with a notice. Only the part that is certainly active is checked against the monthly salary, so "Over by at least" is a minimum. The Customer gets both Pause and Resume, because a single button would have to guess. Such a Split Rule shows under All, not under Active or Paused, and editing it never sends a status. While it is being edited it counts as active, so a too high amount is stopped. An amount we can't read is handled the same way.
- **Unknown `?destinationId`:** ignored with a notice; nothing is preselected or posted.

## Assumptions for Transactions, Notifications and Settings

OpenAPI documents the query parameters and request bodies here, but not the success bodies. The adapters accept the candidate fields below.

| Call | Assumed success body |
| --- | --- |
| `GET /transactions` | A list under `transactions` or a common list envelope, with `total`, `meta.total` or `pagination.total`. A body with no list is an error, never "No transactions yet". Amounts are integer Minor Units, with `direction` or a signed `signedAmount`. Without either, the amount shows with no sign. Without a total, a full page means there may be more. An amount we can't read, or two amounts that contradict each other, shows "Not available yet" on that row only; it is never rounded. |
| Sender and receiver | A name, or `{ name, bankName, accountNumber }` under `source` and `destination`. Account numbers are masked before they reach the cache. See "Account numbers in text" below. |
| `GET /transactions/{id}` | A transaction, or `{ transaction }`. An id or reference and an amount are required. `fee`, `providerReference`, `failureReason`, `splitRuleName` and `splitRunId` are shown only when sent; a missing fee is never shown as zero, and one we can't read shows "Not available yet". An unusable main amount is an error, so no receipt is offered. |
| `GET /transactions/export` | A body sent as CSV, or another text type whose first line looks like a CSV header. HTML, JSON and empty bodies are refused and nothing is downloaded. OpenAPI limits the file to 5,000 rows, so the page says so when there are more. |
| `GET /notifications` | A list under `notifications` or a common list envelope, with `title`, `body`/`message`, `read`/`isRead`/`readAt`, `createdAt`, `unreadCount` and `total`. |
| `GET /users/me/profile` | Fields at the root, or under `user` or `profile`: `firstName`, `lastName`, `email`, `phoneNumber`, `profileImageUrl`; plus `accountId`, `memberSince` (or `createdAt`) and `tier`. Everything else is dropped before the cache. |
| `PATCH /users/me`, profile photo `PUT`/`DELETE`, preferences `PUT` | The body is ignored and the data is loaded again. |
| `GET /users/me/notification-preferences` | `email`, `sms` and `push`, each with `salaryReceived`, `splitCompleted`, `transferUpdates` and `accountUpdates` as booleans (the `PUT` fields). A missing one shows "(Not set)". After a failed save the switches keep the Customer's choice, next to the error and the Save button. |
| `POST /auth/password/change` | `{ accessToken }`, as for login. |

UI choices for Transactions, Notifications and Settings:

- **No sortable column headers.** `GET /transactions` has no sort parameter, and sorting one page in the browser would mislead. The list keeps the API's order, newest first.
- **Filters live in the address bar,** so a reload or the Back button keeps them. Unknown values are ignored. **Search text does not:** Customers search for names and account numbers, and addresses end up in history, logs and shared links. It is kept in `history.state`, which also survives a reload and Back. `?search=` in an old link is ignored and removed. Search and dates apply after a 400 ms pause or on Enter. Days are Lagos days, as the API documents, and row dates use Lagos time too.
- **Receipts are for successful transactions only.** Pending, failed, reversed and unrecognised statuses show an explanation and no print button. Printing hides everything except the receipt.
- **Account numbers in text** (descriptions, narration, names, failure reasons, notification titles and bodies) are masked on screen and in print. A run of 10 or more digits, or 10 digits split by spaces, dashes, dots, slashes, underscores or brackets, keeps its last four digits. A split number with more than 10 digits shows only "••••", because nobody can say where the account number ends. A number the API already masked shows last digits only when four or more follow its last mask character. Dates, numbers under 10 digits, and amounts with a currency, thousands commas or two decimals are left alone, so an account number written straight after "NGN" would be read as an amount. `reference` and `providerReference` are never changed. Customers see their own Salary Account number in full on purpose: they give it to their employer.
- **Salary and Payday:** the form follows the newest loaded values, and keeps only the fields the Customer edited. So saving just the Payday sends the current salary, not the one from when the page opened. A change made on another device that this page hasn't loaded yet can still be overwritten, because the `PUT` needs every field.
- **Names lock** when the KYC status is `approved`, when the profile says so, or after `409 NAME_LOCKED`. After a `409` the stored names come back and a typed phone number is kept. The phone number can be changed but not cleared, because the API doesn't document how to clear it.
- **Profile photos** must be JPG, PNG or WebP up to 5 MB, checked by content. They are re-encoded to a small JPEG (which removes location data) and sent as `profile.jpg`. A photo address that isn't HTTPS is ignored.
- **Password change** swaps the token in the same storage, so Remember me stays as it was. A wrong current password is a field error, not a logout. After a timeout, a 5xx or a success without a token, the app says the password may have changed instead of guessing, also on the login page. A late answer never logs a logged-out tab back in. The typed passwords are dropped after every other failure.
- **Other requests during a password change.** We don't know whether the API ends the old token before it answers, so the app works either way. While the change is being sent, a 401 for the old token waits (25 s at most). After a success, the request is sent once more with the new token. After a failure, it is tried once more with the old token, and only a second 401 ends the session. Remembered tabs share this through `localStorage` (`paysplit.passwordChange`), which holds a time and one-way fingerprints of the tokens, never a token.
- **SMS and push** choices are saved, with a note that only email is sent today (OpenAPI says so).

## Unconfirmed money attempts (ADR-0004)

`features/money-attempts` is used by both actions that move money: Run Split Run now and Move to Salary Account. The API has no idempotency key, so the app must not send a second `POST` by accident.

- **Marker first.** Before the `POST`, a marker is saved in `localStorage` under `paysplit.attempt.<Customer id>:<action>` (plus the Wallet id for Move). It holds only a time and the latest known Split Run id: no amounts, names or tokens. It survives Cancel, reload, navigation, other tabs and logout.
- **What counts as "didn't happen".** Only the documented refusals `401`, `409` and `422`. Every other answer is unconfirmed: other `4xx` including `408`, any `5xx`, a timeout, a network error, and a `2xx` we can't read.
- **What clears it.** A readable success, or a documented refusal of that same request. When a second, confirmed attempt is refused, the marker of the first one stays: the refusal says nothing about it. A new Split Run in the history doesn't clear it either.
- **When the browser can't save the marker** (storage full or blocked), the app says so and asks for confirmation before it sends.
- **History check.** Run Now reads `GET /split-runs` again on click. It asks for confirmation when the latest Split Run isn't the one this browser last saw succeed, has no date, hasn't settled, or is under 10 minutes old, and when the history can't be read. Split Run ids decide, not the device clock. So a Split Run this browser didn't start, such as the last Payday one, always needs one tick. The history is newest first, as OpenAPI documents for `GET /split-runs`.
- **Offline.** Nothing is queued and nothing is sent on reconnect.
- **Confirmation** unticks whenever the marker, the history or the Wallet balance changes.
- **Not covered:** a second device, cleared browser storage, and two tabs clicking at the same moment. Only a backend idempotency key closes these, so this is a known limit of the provided API. No `Idempotency-Key` header is sent until the API documents one.

## Other UI choices

- **Top nav, not a sidebar.** As in Figma, with a bottom nav on mobile.
- **Four nav tabs:** Dashboard, Transactions, Destination, Split Rules. Settings and Identity verification live in the account menu. The header has no search: searching is on Transactions, in "Recent activity" on the Dashboard and on Destination. "Export" on the Dashboard saves the same CSV statement as Transactions.
- **Driver's licence needs a back photo.** The API says `back` is optional "if it has one"; the UI requires it for a driver's licence and hides it for a passport.
- **Photos are shrunk on the device.** Every ID photo and selfie is re-encoded as JPEG, and made smaller (longest side 1600px, quality 0.9 down to 0.6) when it is over the API's 2 MB limit. If the browser can't do this, the Customer is asked for a smaller photo.
- **Selfie:** the camera is used when available (`getUserMedia`, front camera, no audio). If it is blocked or missing, the Customer can upload a photo instead. The stream stops on capture and when the page is left.
- **Setup checklist dismissal** is stored in `localStorage` (`paysplit.setupChecklist.dismissed`) and can be undone with "Show setup checklist". The key includes the Customer id, holds nothing else about the Customer, and is removed on logout.
- **KYC comes first for some actions.** The real API answers `403 KYC_REQUIRED` to a bank account lookup and to a new Split Rule. The app shows a banner with a link to KYC on those pages and in the form. Wallets don't need KYC.
- **After a page change or a delete,** if the control that had focus is gone, focus moves to the new page's heading or the list heading, never back to the top of the page. A navigation link that is still there keeps it.
- **Salary Account panel** polls every 15 s while the status is `pending`.
