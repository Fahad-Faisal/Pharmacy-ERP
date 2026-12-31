# CareGrid Pharmacy ERP — Environment Setup Guide

## Prerequisites

- **Node.js**: v22 LTS or v24+ (`node -v`)
- **PostgreSQL**: 16+ (with PostGIS recommended; plain PostgreSQL also supported via Haversine fallback)
- **Redis**: 7+ (optional in development when `REDIS_ENABLED=false`; required in production for distributed cache)
- **Docker & Docker Compose**: Optional for containerized local stack (`postgis/postgis:16-3.4` + `redis:7-alpine`)

## Local Setup Steps

1. Copy `.env.example` to `.env` and configure `DATABASE_URL` and `DIRECT_DATABASE_URL`.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Generate Prisma Client:
   ```bash
   npm run prisma:generate
   ```
4. Apply versioned SQL migrations:
   ```bash
   npm run db:migrate
   ```
5. Seed roles, permissions, Dhaka/Gazipur baseline locations, Chart of Accounts, and open fiscal period:
   ```bash
   npm run db:seed
   ```
6. Provision the initial `SYSTEM_ADMIN` securely via environment variables:
   ```bash
   BOOTSTRAP_ADMIN_EMAIL=admin@caregrid.bd npm run bootstrap:admin
   ```
7. Start development server:
   ```bash
   npm run start:dev
   ```
8. Verify health & OpenAPI docs:
   - `GET http://localhost:3000/api/v1/health/ready`
   - `GET http://localhost:3000/docs`
