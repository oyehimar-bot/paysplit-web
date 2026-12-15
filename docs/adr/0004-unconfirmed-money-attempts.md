# 0004: Treat unclear money requests as unconfirmed, and remember them

**Status:** Accepted, 2026-12-15

## Context

`POST /split-runs` and the Wallet "Move to Salary Account" request move money. The OpenAPI file documents no idempotency key for `POST /split-runs`. After a timeout or a 5xx, the app can't know whether the server acted. Keeping this state only in the open dialog isn't enough: Cancel, reload, navigation or a second tab each allow a second POST with no warning.

## Decision

One shared module owns this rule, and both flows use it.

1. Save a marker in `localStorage` **before** the POST. Key it by the opaque Customer id and the action (plus the Wallet id for Move). Store only the time and the latest known run id: no names, amounts, account numbers or tokens.
2. Only a documented 4xx refusal (409 or 422) or a 401, which is rejected before any work starts, means "didn't happen". Everything else is unconfirmed: 408, 5xx, timeout, network error, and an empty, HTML or cut-off 2xx.
3. Clear the marker only on a readable success, a refusal, or the Customer's explicit confirmation. A refusal clears only its own attempt: an earlier unconfirmed attempt stays remembered. A new run in the history doesn't clear it. Logout doesn't clear it either.
4. Read the history again on click, not only when the dialog opens. Ask for confirmation if the latest run id changed, the latest run has no date, or it is still processing at any age. Compare run ids instead of relying on the device clock.
5. A failed or paused (offline) check counts as "couldn't check", so ask. Never queue a money POST for later: use `networkMode: "always"` and no automatic retry.
6. Untick the confirmation whenever the history changes.

## Consequences

- Accidental repeats within one browser need an explicit confirmation.
- A second device, cleared browser storage, or two tabs clicking at the same moment can still send two requests. Only a backend idempotency key closes that gap, so it stays a known limit of the provided API.
- The app doesn't send an `Idempotency-Key` header until the backend documents it, because an unknown header could fail the CORS preflight.
