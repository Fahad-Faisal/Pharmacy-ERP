# CareGrid Pharmacy ERP

Bangladesh-focused hybrid online pharmacy and multi-warehouse pharmacy operations ERP (Dhaka, Gazipur & Bangladesh; currency: `BDT`).

## Repository Structure

```text
.
├── backend/              # NestJS 11 + Fastify 5 + PostgreSQL/PostGIS Modular Monolith API
├── frontend/             # Next.js 16 App Router + React 19 + Tailwind CSS v4 + Supabase SSR BFF
├── docs/
│   ├── architecture/     # System architecture, reviews, test plan & Spring Boot migration guide
│   ├── backend/          # API guide, permissions matrix, database design, security & deployment
│   ├── frontend/         # Frontend architecture, implementation plan, route matrix & API guide
│   └── final-cto-audit/  # Consolidated CTO audit, security report, test results & screenshots
├── .github/workflows/    # CI workflows for backend/ and frontend/
└── docker-compose.yml    # Local PostgreSQL/PostGIS, Redis & API orchestration
```

## Quick Start

### 1. Backend (`backend/`, port `3000`)
```powershell
Set-Location backend
Copy-Item .env.example .env   # Fill in DATABASE_URL and Supabase Auth keys
npm install
npm run db:migrate
npm run db:seed
npm run bootstrap:admin
npm run start:dev
```
*(Optional: provision all 10 additional local demo role accounts with `$env:DEMO_USERS_PASSWORD="ChangeMe123!"; npm run seed:demo-roles`.)*

### 2. Frontend (`frontend/`, port `3001`)
```powershell
Set-Location frontend
Copy-Item .env.example .env.local   # Fill in NEXT_PUBLIC_SUPABASE_URL & NEXT_PUBLIC_SUPABASE_ANON_KEY
npm install
npm run dev
```

Open **http://localhost:3001** (frontend) and **http://localhost:3000/api/docs** (Swagger UI).

## Documentation Index

- **Architecture:** [docs/architecture/ARCHITECTURE.md](docs/architecture/ARCHITECTURE.md)
- **Backend API & Setup:** [docs/backend/API_GUIDE.md](docs/backend/API_GUIDE.md) • [docs/backend/ENVIRONMENT_SETUP.md](docs/backend/ENVIRONMENT_SETUP.md)
- **Frontend Architecture & Routes:** [docs/frontend/FRONTEND_ARCHITECTURE.md](docs/frontend/FRONTEND_ARCHITECTURE.md) • [docs/frontend/FRONTEND_ROUTE_PERMISSION_MATRIX.md](docs/frontend/FRONTEND_ROUTE_PERMISSION_MATRIX.md)
- **Final CTO Audit:** [docs/final-cto-audit/FINAL_CTO_TECHNICAL_AUDIT.md](docs/final-cto-audit/FINAL_CTO_TECHNICAL_AUDIT.md)
