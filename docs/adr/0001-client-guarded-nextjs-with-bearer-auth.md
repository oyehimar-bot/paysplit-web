# Client-guarded Next.js App Router with direct Bearer auth

The PaySplit hosted API issues raw Bearer JWTs (`setupToken` during signup, 30-day `accessToken` when `rememberMe` is enabled) and has no cookie-based session endpoint. We chose Next.js App Router as a client-guarded shell calling the hosted API directly via TanStack Query, keeping `setupToken` in memory only and storing `accessToken` in memory plus `sessionStorage` (or `localStorage` only when `rememberMe` is checked).

## Considered Options

- **Next.js BFF HttpOnly cookie proxy**: Eliminates browser token storage against XSS, rejected to avoid extra proxy routes and latency.
- **Vite + React SPA**: Simpler static bundle, rejected in favor of Next.js App Router file-based routing, metadata, and zero-config Vercel deployment.

## Consequences

- Next.js Server Components and middleware cannot read auth state; private routes must render behind a client-side `AuthGuard`.
- All user-supplied text rendered in the UI must be strictly escaped and CSP/sanitization hygiene documented in the security writeup to mitigate token exposure.
