# CareGrid Pharmacy ERP — Security Architecture & Threat Controls

## 1. Identity & Authentication Trust Model

- **External IdP**: Supabase Auth (OIDC/OAuth2-compatible). No custom password hashing or public admin signup routes exist.
- **Token Verification**: Backend validates Bearer JWTs using `jose`:
  - **JWKS mode** (production default): verifies asymmetric signatures (`RS256` / `ES256`) against `SUPABASE_JWKS_URI`, validating `iss` and `aud`.
  - **HS256 / Hybrid mode** (local development & test): verifies signed JWTs using `SUPABASE_JWT_SECRET` when configured for local tests.
- **Server-Side Principal Hydration**: The JWT `sub` (external user ID) is resolved against `users`, `user_role_assignments`, `role_permissions`, and `user_scopes` in PostgreSQL. Client-supplied `role`, `userId`, `organizationId`, or `warehouseId` claims in request bodies/headers are **never trusted**.

## 2. Authorization (RBAC + Scope-Aware Enforcement)

Every protected endpoint requires:
1. `JwtAuthGuard` — authenticates token and ensures account `status = 'ACTIVE'`.
2. `PermissionsGuard` — checks required permission codes (e.g. `inventory:reserve`, `prescriptions:review`, `finance:journal:post`).
3. `ScopeGuard` / Service-Level Scope Assertion — verifies the actor holds a valid scope covering the target `organizationId`, `warehouseId`, `partnerId`, or owns the customer/patient record (preventing IDOR).

### Sensitive Data Isolation

- **Prescriptions & Patient Medical Records**: Stored in private storage buckets (`caregrid-prescriptions-private`). Access is restricted to the owning customer/patient and authorized `PHARMACIST` / `COMPLIANCE_OFFICER` / `SYSTEM_ADMIN` roles. Warehouse pickers, delivery riders, and unrelated partner pharmacy staff are explicitly denied prescription document URLs and clinical notes.
- **Rider Live GPS Tracking**: Location ingestion requires `RIDER` role + active `delivery_assignments` match. Tracking lookup is restricted to dispatchers/ops managers or the customer of an active `OUT_FOR_DELIVERY` order, with short retention.
- **Audit Redaction**: Passwords, JWTs, service-role keys, full prescription documents, and card details are never written to `audit_logs`.

## 3. PostgreSQL Row-Level Security (RLS) & Trust Boundary

- Application runtime connects via a dedicated server-side database pool and establishes transaction-local context via `SET LOCAL app.current_user_id = ...` and `SET LOCAL app.current_org_ids = ...` when executing inside `TransactionManager`.
- Supabase-facing / multi-tenant sensitive tables (`customer_profiles`, `patient_profiles`, `prescriptions`, `prescription_documents`, `orders`, `payments`, `audit_logs`, `hr_employees`, `hr_payslips`) include explicit PostgreSQL RLS policies in migrations so direct PostgREST/Supabase client queries cannot leak cross-customer or cross-organization records even if accidentally exposed.
- Backend API enforces full RBAC + scope authorization independently in NestJS guards and domain services (defense in depth).

## 4. Transport, Input & File Security

- `@fastify/helmet` security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Strict-Transport-Security`, CSP).
- Strict CORS allowlist via `CORS_ORIGINS`.
- `@nestjs/throttler` rate limiting on auth, upload, and mutation routes.
- Global `ValidationPipe` with `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`.
- File upload validation: strict MIME allowlist (`image/jpeg`, `image/png`, `application/pdf`), magic-byte header verification, and `MAX_UPLOAD_FILE_BYTES` enforcement.
- Short-lived signed URLs (`STORAGE_SIGNED_URL_TTL_SECONDS`, default 300s) issued only after backend authorization passes.

## 5. Initial Administrator Bootstrap

- **No public admin registration endpoint exists.**
- Initial `SYSTEM_ADMIN` is provisioned via `npm run bootstrap:admin` (`scripts/bootstrap-admin.ts`), controlled strictly by server-side environment variables (`BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_FULL_NAME`, optional `BOOTSTRAP_ADMIN_EXTERNAL_ID`).
