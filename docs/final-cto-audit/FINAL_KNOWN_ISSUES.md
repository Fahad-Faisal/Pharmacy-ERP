# CareGrid Pharmacy ERP — Final Known Issues & Technical Debt

**Date:** 2026-12-13

| ID | Severity | Component | Description & Root Cause | Mitigation / Tracking |
| --- | :---: | --- | --- | --- |
| **KI-01** | **High** | Backend (`package.json`) | Root `npm audit` reports 26 vulnerabilities (22 moderate, 4 high): `deepmerge-ts`/`effect` via dev `prisma@6` CLI, `glob`/`minimatch` via dev `@nestjs/cli@11`/`jest@29`, and runtime `uuid@10` (`GHSA-w5hq-g745-h8pq`, moderate, affects v3/v5/v6 `buf` arg — CareGrid uses `crypto.randomUUID()` / `v4`). | Schedule controlled upgrade PR for `uuid@11.1.1+` and dev toolchain (`prisma@7`, `@nestjs/cli@12`). |
| **KI-02** | **Medium** | Frontend (`next.config.ts`, `src/proxy.ts`) | `Content-Security-Policy` still allows `script-src 'self' 'unsafe-inline'` so Next.js can statically prerender 48 routes. | Implement per-request CSP nonces in `src/proxy.ts` before public production launch (evaluate Vercel dynamic rendering cost). |
| **KI-03** | **Medium** | Backend (`src/modules/**`) | Raw `pg` queries return `snake_case` database column names directly in JSON responses. | Handled safely on the frontend by recursive `camelizeKeys()` normalizer in `frontend/src/lib/api/client.ts`; backend DTO mappers should be added before Spring Boot parity migration. |
| **KI-04** | **Medium** | Live Integration Testing | Backend PostgreSQL/PostGIS integration/security/concurrency suites and authenticated multi-role Playwright flows have not been executed against live infrastructure. | Execute immediately upon provisioning staging Supabase PostgreSQL + Auth environment. |
| **KI-05** | **Low** | Frontend (`vitest.config.ts`) | Vitest 5 / Vite 8 emits a non-blocking ESM-in-CJS config loader deprecation warning for `vitest.config.ts`. | Rename to `vitest.config.mts` in a future maintenance pass. |
| **KI-06** | **Low** | Frontend Maps (`src/lib/maps/adapter.ts`) | Only the manual Dhaka & Gazipur area preset fallback is active until a commercial tile/geocoding vendor (Barikoi or commercial OSM tile provider) is selected and funded. | Adapter pattern already isolates provider selection; update CSP `img-src`/`connect-src` once vendor is chosen. |
| **KI-07** | **Informational** | Host Local Disk Space | Host Windows `C:` drive hit low disk space (`0x70`) when Chrome wrote default temp profiles to `C:\Users\USER\AppData\Local\Temp`; Playwright verification succeeded cleanly by directing `TEMP`/`TMP` to `I:`. | Documented as local environment note; does not affect Vercel/container CI runners. |
