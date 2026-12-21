# Agentic engineering evidence

## Plan and acceptance criteria

- Reviewed `README.md` and the specification to map all acceptance criteria (A1–A10).
- Planned implementation in priority order: auth → catalog security/search/visibility → React/Bootstrap UX → unit/integration/E2E tests → benchmark/explain → documentation.

## Agent interactions (substantive examples)

| Task / prompt summary | Agent proposal | What I verified / rejected | Evidence (test / command / commit) |
|---|---|---|---|
| Implement `LoginController.login` | Validate non-blank input, verify BCrypt hash, return JWT + role | Verified generic `401` for unknown user and wrong password, `400` on blank input, and no token issuance on failure | `mvn -pl auth-service test -Dtest=LoginControllerTest` (replace with exact run count) |
| Implement `CatalogService.search` & `setVisibility` | Prefix match on `nameKey` via `Pattern.quote`, `active=true`, sort `nameKey,_id`, Mongo `skip`/`limit` | Caught `Product` record mismatch (Java record with `long priceCents`, not setters) and updated test helper; verified `.*` → 0 results and `A+B` → `FIX-005` only | `mvn -pl catalog-service test -Dtest=CatalogServiceTest` (replace with exact run count) |
| Frontend auth storage & race safety | Initial draft used `localStorage` and `AbortController` only | Rejected `localStorage` to match spec (in-memory token only); added monotonic `requestIdRef` guard alongside `AbortController` and bounded pagination (`Previous`/`Next`) | `frontend/src/App.jsx`, `frontend/src/App.css`, `npm run build` |
| Compose rebuild & proxy `500` (`ECONNREFUSED`) | Suggested stopping containers manually / invalid flags | Confirmed `docker compose up -d --build <services>` replaces containers without `-v`; diagnosed `auth-service` startup/proxy connectivity against `172.19.0.4:8081` | `docker compose ps`, `docker compose logs auth-service`, `curl http://localhost:8081/actuator/health` |

## Decision / trade-off log

| Decision | Alternatives | Why | Risk / mitigation |
|---|---|---|---|
| Literal prefix via `Pattern.quote` + `^` anchor | Mongo `$text` index, raw regex from user input | Spec mandates literal prefix matching without full-text/fuzzy rules | Escapes regex metacharacters; still verify index use via `explain("executionStats")` |
| Exact `total` count via `countDocuments` | Estimated count, uncounted paging | Spec requires exact `total` and `totalPages` (`0` when empty) | Count cost on 50,007 rows; document overhead and index coverage |
| `skip` for pagination | Cursor / keyset pagination | Spec requires zero-based `page` (0–1000) and `size` (1–100) | Deep-offset scans on high pages; bounded by `page <= 1000` |
| Idempotent index creation in app startup | Manual `mongosh` only or `seed.js` edits | Keeps indexes reproducible across restarts without wiping the seed volume | Verify no duplicate/conflicting index specs on existing collections |
| In-memory JWT storage (React state) | `localStorage` persistence | Matches spec requirement (clear on sign-out / `401`; refresh may re-prompt) | Page refresh requires re-login; acceptable per spec |

## Test and performance evidence

- Commands, results, environment (replace placeholders with verbatim outputs from your machine):
  - `mvn -pl auth-service test -Dtest=LoginControllerTest` — `<record exact result>`
  - `mvn -pl catalog-service test -Dtest=CatalogServiceTest` — `<record exact result>`
  - `cd frontend && npm ci && npm run build` — `<record exact result>`
  - `cd frontend && npm run test:e2e` — requires running Docker stack; `<record passed/failed counts or "not executed in this shell">`
- Known limitations, unverified assumptions:
  - `scripts/benchmark.py --runs 60 --warmup 5` — `<record p50/p95/max if run, or state exact blocker/environment gap>`
  - Query plan evidence (`mongosh` `explain("executionStats")`) — `<paste keys/docs examined or note that capture is pending>`