# CareGrid Pharmacy ERP — Consolidated Test & QA Results

**Execution Date:** 2026-12-13  
**Host Environment:** Windows, Node v24.12.0, Google Chrome (`C:\Program Files\Google\Chrome\Application\chrome.exe`)

---

## 1. Executed Checks & Actual Exit Codes

| # | Scope | Command Executed | Exit Code | Result | Observed Details |
| --- | --- | --- | :---: | :---: | --- |
| 1 | Backend TypeScript | `npm run typecheck` | `0` | **PASS** | 0 errors |
| 2 | Backend ESLint | `npm run lint` | `0` | **PASS** | 0 errors, 0 warnings |
| 3 | Backend Unit Tests | `npm run test:unit` | `0` | **PASS** | **4/4 suites, 16/16 tests passed** (`permissions-guard.spec.ts`, `audit-redaction.spec.ts`, `maps.spec.ts`, `money.spec.ts`) |
| 4 | Backend Build & OpenAPI Export | `npm run build; node dist/scripts/export-openapi.js` | `0` | **PASS** | Compiled NestJS cleanly; exported `openapi.generated.json` (118 paths / 122 operations) |
| 5 | Backend Dependency Audit | `npm audit` | `1` | **26 FINDINGS** | 22 moderate, 4 high (mostly dev CLI/Jest + runtime `uuid < 11.1.1` moderate) |
| 6 | Frontend ESLint | `Set-Location frontend; npm run lint` | `0` | **PASS** | 0 errors, 0 warnings |
| 7 | Frontend TypeScript | `Set-Location frontend; npm run typecheck` | `0` | **PASS** | 0 errors (Zod v4 + `@hookform/resolvers@5.9.2` clean) |
| 8 | Frontend Vitest Suite | `Set-Location frontend; npm test` | `0` | **PASS** | **4/4 suites, 30/30 tests passed** (`foundation.test.ts`: 9, `security-and-bff.test.ts`: 12, `design-system-and-shells.test.tsx`: 6, `auth-and-scope.test.tsx`: 3) |
| 9 | Frontend Production Build | `Set-Location frontend; npm run build` | `0` | **PASS** | Compiled 51 routes + `ƒ Proxy (Middleware)` in 5.3s; 48 static routes generated in 2.6s |
| 10 | Frontend Dependency Audit | `Set-Location frontend; npm audit` | `0` | **PASS (0 CVEs)** | `found 0 vulnerabilities` after upgrading `zod@^4.6.7` |
| 11 | Production Mock-Mode Guard | `Set-Location frontend; $env:NODE_ENV="production"; $env:NEXT_PUBLIC_API_MODE="mock"; npm run build` | `1` | **PASS (Expected Abort)** | Aborted with `Build aborted: NEXT_PUBLIC_API_MODE=mock is strictly prohibited in production builds.` |
| 12 | Client Bundle Secret Scan | Node scan of `frontend/.next/static/**/*.{js,mjs,css}` | `0` | **PASS** | `64` files scanned, `0` secret hits |
| 13 | Live Production Playwright, Headers, BFF, Responsive & `axe-core` Audit | `Set-Location frontend; node scripts/verify-browser.mjs` | `0` | **PASS** | **6/6** headers, **5/5** live BFF security probes, **35/35** zero-overflow viewports (`360px`–`1440px`), **7/7** routes with **0 `axe-core` WCAG 2.2 AA violations**, **4/4** interactive checks, **0** console/page errors, **8** screenshots saved |

---

## 2. Live Browser Screenshots Captured (`docs/final-cto-audit/screenshots/`)
- `home-360px.png`, `home-1440px.png`
- `pharmacies-360px.png`, `pharmacies-1440px.png`
- `login-360px.png`, `login-1440px.png`
- `erp-dashboard-360px.png`, `erp-dashboard-1440px.png`
- Raw JSON verification report: [browser-verification-report.json](file:///i:/ERP-pharmacy-antigravity-repo/docs/final-cto-audit/browser-verification-report.json)

---

## 3. Suites Explicitly Marked NOT RUN
- **`npm run test:integration` (Backend PostgreSQL/PostGIS workflows):** **NOT RUN** — requires running PostgreSQL/PostGIS test instance.
- **`npm run test:security` (Backend PostgreSQL RLS & IDOR integration):** **NOT RUN** — requires running PostgreSQL/PostGIS test instance.
- **`npm run test:concurrency` (Concurrent FEFO stock reservation stress test):** **NOT RUN** — requires running PostgreSQL/PostGIS test instance.
- **Authenticated Multi-Role End-to-End Playwright Flows (Customer checkout, Pharmacist Rx review, Inventory receipt, Accounting posting against live API):** **NOT RUN** — requires live staging backend + Supabase Auth project credentials.
