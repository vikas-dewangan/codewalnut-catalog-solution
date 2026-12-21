# Design decisions

## Architecture

Two independent Spring Boot 3.5 services on Java 21, each owning its own MongoDB database:
- **Auth service (8081)**: `auth` database, BCrypt credentials, JWT issuance via `NimbusJwtEncoder` (HMAC-SHA256).
- **Catalog service (8082)**: `catalog` database, indexed search and admin visibility update.
- **Frontend (5173)**: React 19 + Vite + Bootstrap 5, calls relative `/api` routes via Vite dev proxy.
- **MongoDB 7.0**: Single instance shared by both services with separate databases (`auth` and `catalog`), preserving the 50,007 seeded products across container rebuilds.

No gateway, Kafka, Kubernetes, or distributed transactions — per spec scope cuts.

## Security model

- Stateless bearer auth; no server sessions, no refresh tokens.
- Auth service issues short-lived JWTs (30 min) with `issuer=codewalnut-catalog`, `roles` claim array, and `sub=username`.
- Catalog service verifies signature, issuer, and expiry via `NimbusJwtDecoder` + `JwtValidators.createDefaultWithIssuer`.
- Role-based access: `GET /api/products/search` requires `ROLE_VIEWER` or `ROLE_ADMIN`; `PATCH /api/products/{id}/visibility` requires `ROLE_ADMIN`.
- Passwords verified with BCrypt; never included in JWT claims, responses, or logs.
- Generic `401` message for unknown users and wrong passwords to prevent user enumeration.

## Search implementation

- `q` is trimmed, lowercased with `Locale.ROOT`, and capped at 80 characters after trim. Matched as a **literal prefix** against `nameKey` using `Pattern.quote()` with a `^` anchor — never raw user regex.
- `category` is exact enum match (`TOOLS`, `OFFICE`, `ELECTRONICS`, case-sensitive); blank matches all active categories; unknown values return `400`.
- `page` (0–1000) and `size` (1–100) are validated before querying; invalid values return `400`.
- Predicate always includes `active=true` and combines `q` and `category`.
- Deterministic sort: `nameKey` ascending, then `_id` ascending.
- Pagination is pushed to MongoDB (`skip`/`limit`), with exact `total` count and `totalPages = ceil(total / size)` (`0` when `total == 0`).
- Data model & projection: `Product` is a Java record (`long priceCents`), mapped to `SearchResponse.ProductView` so only public fields (`id`, `name`, `category`, `priceCents`) leave the API.

## Validation

- All validation occurs before data access; invalid inputs return `400` without touching MongoDB.
- Regex metacharacters in `q` are escaped literally (e.g., `.*` returns 0 matches; `A+B` matches `FIX-005` only).
- Out-of-range valid pages return an empty `items` list with unchanged `total`.

## Visibility update

- `ADMIN` only: `PATCH /api/products/{id}/visibility` with `{"active": boolean}`.
- Unknown product ID returns `404`; missing/null/invalid `active` returns `400`; `VIEWER` receives `403`; missing/invalid/expired token receives `401`.
- Idempotent updates are allowed; hidden products (`active=false`) are excluded from search results for both roles.

## Frontend (React 19 + Bootstrap 5)

- Accessible sign-in form with labels, required/non-blank checks, loading spinner, and error alerts (no hardcoded role).
- Search controls: labeled name prefix input, category selector, `Clear` button, bounded `Previous` / `Next` pagination, and `Intl.NumberFormat` USD formatting (`en-US`).
- Debounced search (300 ms) with `AbortController` **plus** a monotonic `requestIdRef` guard so delayed older responses cannot overwrite newer results or loading state; changing `query` or `category` resets `page` to `0`.
- `401` clears in-memory auth state and returns to the sign-in screen with a re-auth prompt; `403` and other API errors render visibly.
- `Hide` controls render only for `ADMIN`.
- **Token storage**: Held strictly in React memory state (no `localStorage`); cleared on sign-out or `401`. Page refresh requires signing in again per spec.

## Testing

- **Auth unit tests**: `LoginControllerTest` (Mockito — valid login, unknown user `401`, wrong password `401`, no token issued on failure).
- **Catalog unit tests**: `CatalogServiceTest` (Mockito — normalization, `Pattern.quote` escaping, category/page/size validation, sort/skip/limit, visibility `204`/`404`).
- **Integration / API tests**: Real MongoDB / Testcontainers + security filter chain coverage (verify and record exact class names and pass counts in the test run).
- **Playwright E2E**: Browser journeys for viewer login/search/paging, invalid credentials, regex literal handling, admin hide vs. viewer visibility (with fixture restoration), and debounced/stale-response protection.
- **Starter tests**: Retain `SearchResponseTest` and `health.spec.js` as applicable; record actual execution status (passed vs. not run in environment) rather than assuming green runs.

## Performance & index notes

- Indexes should match query predicates and deterministic sort shapes (e.g., `active` + `nameKey` + `_id` and `active` + `category` + `nameKey` + `_id`), confirmed with `explain("executionStats")`.
- Exact `count` + `skip` pagination satisfies the spec at 50,007 rows, with `page <= 1000` bounding deep-offset cost; note exact-count overhead and keyset/cursor alternatives for larger datasets.

## Production gaps (documented, not implemented)

TLS, secret rotation, rate limiting, MongoDB authentication/ACLs, observability, refresh tokens, user registration, and third-party SSO are out of scope for this local training build.

## Alternatives considered

- **In-memory Java filtering/sorting**: Rejected — would materialize 50,007 documents per request.
- **Full-text / `$text` search**: Rejected — spec requires literal prefix matching.
- **Client-side pagination**: Rejected — spec mandates server-side pagination with `size <= 100`.