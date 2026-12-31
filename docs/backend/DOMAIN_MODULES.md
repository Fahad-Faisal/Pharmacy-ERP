# CareGrid Pharmacy ERP — Domain Modules Overview

| Code | Module | Directory | Primary Responsibilities |
| --- | --- | --- | --- |
| A | Identity & RBAC | `src/modules/identity` | JWT/JWKS verification, users, scoped roles, permissions, security events |
| B | Organizations & Locations | `src/modules/organizations` | Orgs, warehouses, branches, Dhaka/Gazipur regions, delivery zones, spatial matching |
| C | Product Catalog | `src/modules/catalog` | Generics, brands, manufacturers, categories, Rx classification, substitution rules |
| D | Centralized Pricing | `src/modules/pricing` | Price lists, price approvals, history, partner guardrails, promotions |
| E | Inventory | `src/modules/inventory` | Legal vs physical ownership, batches, FEFO `FOR UPDATE` reservation, immutable stock ledger |
| F | Procurement | `src/modules/procurement` | Suppliers, POs, approvals, GRNs, quality checks, AP invoices |
| G | Customers & Patients | `src/modules/customers` | Customer accounts, family patient profiles, addresses, consents |
| H | Prescriptions | `src/modules/prescriptions` | Private upload, signed URLs, pharmacist queue, approval, dispensing bounds |
| I | Orders | `src/modules/orders` | Authoritative price snapshots, Rx verification, split-source fulfillment allocation |
| J | Partial Order Decisions | `src/modules/orders` | Versioned availability proposals, explicit customer decision (`PROCEED`, `WAIT`, `CANCEL`) |
| K | Payments & Refunds | `src/modules/payments` | Platform & fulfillment-source intents, idempotent capture, allocations, refunds |
| L | Partner Pharmacies | `src/modules/partners` | Onboarding, agreements, effective-dated commissions, settlements |
| M | Warehouse Operations | `src/modules/warehouse-ops` | Warehouse tasks, FEFO pick/pack/dispatch, cycle counts |
| N | Logistics & Delivery | `src/modules/logistics` | Rider profiles, dispatch, authorized live GPS tracking, delivery proof |
| O | Pickup Points | `src/modules/pickup-points` | Capacity-tracked pickup hubs, Haversine discovery, verification code handover |
| P | Finance & Accounting | `src/modules/finance` | Double-entry CoA, fiscal periods, immutable journals, reversals, TB/P&L/Balance Sheet |
| Q | HR & Payroll | `src/modules/hr` | Departments, employees, shifts/attendance, leave, configurable payroll runs & payslips |
| R | Notifications | `src/modules/notifications` | In-app, email, Bangladesh SMS gateway abstraction, preferences, event listeners |
| S | Reporting & Analytics | `src/modules/reporting` | Paginated sales, ownership-split valuation, expiring stock, AP, delivery KPIs |
| T | Administration & Compliance | `src/modules/administration` | DGDA licenses, expiry monitoring, product recalls, system settings |
| U | Audit | `src/modules/audit` | Append-only redacted business audit trail & scoped query API |
