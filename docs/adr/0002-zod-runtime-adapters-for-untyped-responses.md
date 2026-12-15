# Zod runtime adapters for untyped OpenAPI responses

The provided PaySplit OpenAPI specification (`/docs-json`) defines request DTO schemas and error codes, but leaves all `200`/`201` response bodies untyped (`responses.200` contains no schema). Rather than relying on unsafe TypeScript casts or unverified codegen types, every API client module parses responses through strict Zod schemas before entering React state or TanStack Query caches.

## Considered Options

- **Pure `openapi-typescript` codegen**: Generates request DTOs only because response schemas are absent from `/docs-json`, leaving runtime payload shapes unchecked.
- **Hand-written TypeScript interfaces**: Zero runtime safety against sandbox payload drift or float-vs-integer minor unit mismatches.

## Consequences

- Each endpoint adapter acts as an Anti-Corruption Layer with its assumptions listed in the README, next to what was checked against the real API.
- Any unexpected backend shape or non-integer **Minor Unit** amount shows as an error, or as "Not available yet" for that one value, instead of a made-up figure.
