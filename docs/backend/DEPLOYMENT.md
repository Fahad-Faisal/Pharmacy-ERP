# CareGrid Pharmacy ERP — Production Deployment Guide

## 1. Deployment Architecture

- **Runtime**: Containerized NestJS + Fastify Node.js service (`Dockerfile`).
- **Database**: Managed Supabase PostgreSQL + PostGIS.
  - Use pooled connection string (`DATABASE_URL`, Supavisor/PgBouncer transaction mode) for runtime queries.
  - Use direct connection string (`DIRECT_DATABASE_URL`) strictly for `npm run db:migrate`.
- **Cache**: Managed Redis Cloud (`REDIS_ENABLED=true`, `REDIS_URL=rediss://...`).
- **Private Storage**: Supabase Storage private buckets (`STORAGE_PROVIDER=supabase`) with server-only `SUPABASE_SERVICE_ROLE_KEY`.

## 2. Docker Compose (Local Full Stack)

```bash
docker compose up -d --build
docker compose exec api npm run db:migrate
docker compose exec api npm run db:seed
docker compose exec api npm run bootstrap:admin
```

## 3. Production Checklist

- Set `NODE_ENV=production`
- Set `AUTH_JWT_MODE=jwks` and configure `SUPABASE_JWKS_URI`, `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE`
- Never set `SUPABASE_SERVICE_ROLE_KEY` in any frontend or client-facing environment
- Configure strict `CORS_ORIGINS` matching your Vercel Next.js domain(s)
- Configure liveness probe (`/api/v1/health/live`) and readiness probe (`/api/v1/health/ready`)
- Run `npm run db:migrate` as a release job before rolling new application containers (never use `db push` or destructive sync in production)
