# CareGrid Pharmacy ERP — Final Deployment Readiness Assessment

**Assessment Date:** 2026-12-13  
**Verdict:** **`READY FOR STAGING, NOT PRODUCTION`**

---

## 1. Staging Deployment Checklist (Ready Now)

### Frontend (`frontend/` — Vercel or Node Container)
- [x] Next.js 16.5.1 production build passes (`51` routes + `ƒ Proxy (Middleware)`).
- [x] Strict TypeScript, ESLint (0 warnings), 30/30 Vitest tests, and **0 frontend npm vulnerabilities** (`zod@^4.6.7`).
- [x] Production mock-mode build guard verified (`NEXT_PUBLIC_API_MODE=mock` aborts `next build` with exit 1).
- [x] 64 compiled client bundle files verified free of server secrets.
- [x] Live production `next start` verified: 6/6 security headers, 5/5 BFF security probes, 35/35 zero-overflow responsive viewports (`360px`–`1440px`), 7/7 `axe-core` WCAG 2.2 AA (`0` violations).
- [ ] Configure staging env vars: `NEXT_PUBLIC_APP_ENV=staging`, `NEXT_PUBLIC_API_BASE_URL=/api/bff`, `NEXT_PUBLIC_API_MODE=live`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `API_INTERNAL_BASE_URL` (server-only).

### Backend (Repo Root — Containerized NestJS + Fastify API)
- [x] NestJS 11 build, strict TypeScript, ESLint (0 warnings), and 16/16 unit tests (including hardened `PermissionsGuard`) pass.
- [x] `openapi.generated.json` regenerated (`118` paths / `122` operations).
- [ ] Provision staging Supabase PostgreSQL + PostGIS + Redis + Supabase Storage private buckets.
- [ ] Execute `migrations/001..010` + `scripts/seed.ts` + `scripts/bootstrap-admin.ts`.

---

## 2. Hard Production Launch Blockers (Must Complete in Staging Before Production)

1. **Execute Live Database Security & Concurrency Suites:** Run `npm run test:integration`, `npm run test:security`, and `npm run test:concurrency` against staging PostgreSQL/PostGIS to verify `FORCE ROW LEVEL SECURITY` (`NOBYPASSRLS` runtime roles), FEFO non-overselling under concurrent load, and append-only ledger/audit triggers.
2. **Execute Authenticated Multi-Role Playwright E2E Suite:** Verify live Supabase Auth OIDC login, cookie refresh via `src/proxy.ts`, customer prescription upload + pharmacist review, checkout + partial order decision, inventory receipt, and logout cache clearing.
3. **Complete Remaining 15 Backend List & M3 Outbox Replay Endpoints:** Required before full ERP operational cutover (see [FINAL_BACKEND_DEPENDENCIES.md](file:///i:/ERP-pharmacy-antigravity-repo/docs/final-cto-audit/FINAL_BACKEND_DEPENDENCIES.md)).
4. **Upgrade CSP `script-src` to Per-Request Nonces:** Replace `'unsafe-inline'` via `src/proxy.ts` and pin exact production map & Supabase Storage origins.
5. **Remediate Backend Dependency Advisories:** Upgrade `uuid` (`>= 11.1.1`) and backend dev tooling (`prisma`, `@nestjs/cli`).
6. **Production Operational Guarantees:** Configure managed PostgreSQL backups/PITR, alerting/observability, rate-limiter Redis monitoring, and legal/accountant review of Bangladesh payroll & accounting posting rules.
