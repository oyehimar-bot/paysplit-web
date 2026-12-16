# Tool choices, trade-offs and security

PaySplit's web app lets a Customer split their salary into Wallets and Beneficiaries. The choices below aim at three things: **exact money, no silent double sends, and a page that everyone can use.** Setup, environment variables and response-shape assumptions are in [README.md](./README.md).

## Known limits of the provided API

**No idempotency key for requests that move money.** `POST /split-runs` and `POST /wallets/{id}/move` document none. After a timeout or a 5xx, the app can't know whether money moved. So it remembers the unconfirmed attempt, checks the history again and asks the Customer before another try (ADR-0004). What this can't cover is a second device, cleared browser storage, and two tabs clicking at the same moment: there, two requests can still go out. If the API adds a key later, the change here is small, because both flows share one module (`features/money-attempts`).

**Success bodies are untyped.** The OpenAPI file doesn't describe them. Some were confirmed against the real API; the others are assumptions. The README lists both.

## Unconfirmed backend behaviour

- **Does `POST /auth/password/change` end the old token before it answers?** OpenAPI says the call signs out other sessions and returns a fresh token, but not when the old token stops working. The app is built to work either way: other requests that get a 401 during the change wait for its result and are then tried once more. The answer also decides whether a stolen token still works after a password change.
- **The body of a successful Move.** The app accepts a 2xx only when nothing in it says the Move failed. A success status word we don't know would show as unconfirmed, which is the safe side.
- **Formulas in the CSV statement.** The file is saved exactly as the API sends it. If a description starts with `=`, a spreadsheet could run it, so these cells would need escaping on the API side.

## Stack

| Layer | Choice | Why | What it costs |
| --- | --- | --- | --- |
| Framework | Next.js 16 (App Router), TypeScript | File-based routes with separate logged-in and logged-out layouts, security headers in one place, static pages that are easy to host. | Private data loads in the browser (ADR-0001), so server rendering brings little here. |
| Styling | Tailwind CSS 4 on our design tokens | One source of truth (`tokens.css`) for colour, spacing and focus rings. | Long class names in the markup. |
| Components | Radix UI primitives | Focus trapping, Escape and keyboard menus are hard to get right by hand. | A dependency for each primitive we use. |
| Server data | TanStack Query 5 | Caching, retries and loading states, and one place to refresh balances after a change. | Cache keys need care. The cache is cleared when the Customer changes. |
| Forms | React Hook Form + Zod 4 | One schema gives the types, the checks and the field errors. | Zod adds to the download size. |
| Unit and component tests | Vitest + React Testing Library | Fast, and tests use labels and roles, as a screen reader does. | jsdom has no layout, so it can't check contrast, reflow or print. |
| Browser tests | Playwright + axe | Checks what jsdom can't, in a real Chrome on a production build. | Slower, so it is a separate command. |

Deliberately left out:

- **A charting library:** the cash-flow chart and allocation bar are small and need text alternatives anyway.
- **A PDF library:** receipts use the browser's own print with a print stylesheet.
- **Drag and drop for priority:** Move up and Move down work for everyone.
- **A global state library:** server data lives in TanStack Query, the rest is local.

## Architecture decisions

| ADR | Decision | Rejected | Trade-off we accept |
| --- | --- | --- | --- |
| [0001](docs/adr/0001-client-guarded-nextjs-with-bearer-auth.md) | The browser calls the API with a bearer token; a client-side guard protects private pages. | A Next.js proxy with an HttpOnly cookie; Vite. | Scripts on the page can read the token. See the security model. |
| [0002](docs/adr/0002-zod-runtime-adapters-for-untyped-responses.md) | Every response passes a Zod adapter before it reaches the screen. | Generated types only; hand-written interfaces. | More code per endpoint. In return, an unexpected shape shows an error or "Not available yet" instead of a made-up figure. A wrong number in the right shape would still be shown. |
| [0003](docs/adr/0003-integer-minor-unit-money-and-region-display.md) | Money is an integer in Minor Units everywhere. Typed amounts are split as text, never multiplied as a float. | Decimals in state; always NGN. | Every amount needs explicit parsing and formatting. Percentages from the API are numbers: they are turned into whole basis points with a tolerance check, and the money maths uses BigInt. |
| [0004](docs/adr/0004-unconfirmed-money-attempts.md) | A money request without a clear answer is "unconfirmed", is remembered, and is never retried on its own. | Automatic retry; state in the open dialog only. | An extra confirmation after a bad connection. The missing idempotency key remains a limit. |

## Security model

| Risk | What the app does | What remains |
| --- | --- | --- |
| **A stolen access token** (script injection) | React escapes all text, and the app never injects HTML. The Content Security Policy allows scripts and connections only from this app and the API. The token stays in this tab unless the Customer ticks "Remember me". | The policy still allows inline scripts (`'unsafe-inline'` in `script-src`), which Next.js needs in this setup, so it is not a full defence. An HttpOnly cookie through a proxy would be stronger and would be the first change to make next. |
| **The setup token** from sign-up | Kept in memory only. | A reload restarts that step. |
| **Logging out with two tabs open** | With "Remember me", logging out in one tab logs out every tab. | Without it, each tab has its own login, and logging out in one tab doesn't reach the others unless the API ends their token too. They stay logged in until closed. |
| **Shared devices** | Logging out, or a rejected token, clears the token and cached data. The remembered setup-checklist choice is stored per Customer and removed on logout. | The marker for an unconfirmed money attempt survives logout on purpose. It holds an opaque Customer id, a time and a Split Run id: no names or amounts. |
| **Private data** | Other people's account numbers are masked before they reach the cache, also inside descriptions, names and notifications. The Customer's own Salary Account number is shown in full on purpose, because they give it to their employer. Transaction search text never appears in the page address. BVN, NIN and full account numbers are dropped after use. Photos are re-encoded in the browser, which removes location data. The backend's error and reason texts are never shown; known codes get our own sentence. | The API still receives the original numbers, as it must. |
| **Clickjacking and leaks** | `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `Referrer-Policy: no-referrer`, and only the camera permission. | None known. |
| **Access control** | The client guard only decides what to show. | The API must check ownership on every request. This app can't enforce that. |

The only environment variables are public addresses. The repository has no secrets and no `/admin` routes.

## Differences from Figma

The screens follow the supplied Figma. These are the places where they differ on purpose:

| Difference | Reason |
| --- | --- |
| The main blue is darker. | White text on Figma's blue fails the WCAG AA contrast requirement. |
| Sign-up asks for a name and an email address first. The email code and the password come in later steps, with their own step labels. | That is how the API's sign-up works. |
| "Log in" and "Continue" instead of "Confirm". | The button says what happens next. |
| No About, Blog, Contact or app store links. | There is nothing for them to open. |
| The laptop on the landing page is drawn in CSS and shows this app's own dashboard with sample data. | No image was supplied. |
| The search in Figma's header is the search in "Recent activity" and on Transactions. | The picture doesn't show what it searches, and the API only has a transaction search. |
| Words such as "Split Rule" and "Salary Account" replace some Figma wording. | One name for each thing, as in the [glossary](docs/GLOSSARY.md). |
| A missing date, change or amount is left out or says "Not available yet". | The app never makes up a value. |

Added, because the brief or the API needs them: the setup checklist, the Salary Account panel, "View as table" under the chart, Edit, Move and Delete on a Wallet, priority and reordering, Run Split Run now, Split Run history, the live preview, and Cancel in forms.

## Other trade-offs

- **Amounts have no symbol for a moment.** Until the Customer's currency is known, amounts show as plain numbers. A guessed naira sign would be wrong for Customers in five of the six supported currencies.
- **All Beneficiaries load at once,** 100 per request. This keeps search, names and "Save and Create Split Rule" correct past 100. With thousands per Customer, server-side search would be better.
- **Reordering Split Rules sends several requests,** because the API has no bulk endpoint. On failure, the app puts the old order back.
- **Percentages in the preview use the monthly salary,** while a real Split Run applies them to the balance left at each turn. The page says so.

## Verified checks

Run on 16 December 2026, on the final code, on one Mac:

| Check | Result |
| --- | --- |
| `npm run check`: types, ESLint, unit and component tests, production build | Passed. 554 tests in 34 files, no lint or type errors. |
| `npm run test:e2e`: Chrome, on a production build | Passed. 36 tests. |

The tests cover Minor Unit maths, Split Rule limits, the private-page guard, unconfirmed money attempts, and the core flows from sign-up to a printed receipt.

The browser tests also check part of WCAG 2.2 AA:

- axe finds no A or AA problem on any page the tests visit, at 320, 390, 768, 1024 and 1440 px.
- None of those pages scrolls sideways at those widths.
- Every Tab stop has a visible focus style and isn't fully covered, at 390 and 1440 px.
- Ten dialogs keep focus inside, close with Escape and return focus.
- A toast doesn't cover the focused control.

**Known layout gaps:**

- When only the text is enlarged to 200%, most app pages scroll sideways. Normal browser zoom at 200% is fine.
- At 320 px with wider text spacing, the Dashboard scrolls sideways by 3 px.

**Not checked:**

- the real API: every response in these tests is mocked. The README lists what was tried by hand against the real one on the live site, and what wasn't,
- a screen reader, and a full manual WCAG audit by an outside specialist,
- Safari, Firefox and real phones, including the camera and photos taken with one,
- load, and a security test by a third party.
