# CareGrid Pharmacy ERP — API Permissions Matrix

All protected endpoints enforce `JwtAuthGuard` + `PermissionsGuard` + service-level organization/location/ownership scope checks.

| Module | Endpoint | Required Permission | Scope / Ownership Rule |
| --- | --- | --- | --- |
| Identity | `POST /identity/register/customer` | `@Public` | Strictly provisions `CUSTOMER` (`SELF` scope) |
| Identity | `GET /identity/me` | Authenticated | Own principal |
| Identity | `POST /identity/users` | `identity:users:manage` | Org scope (`SYSTEM` requires Global Admin) |
| Identity | `POST /identity/users/:id/roles` | `identity:roles:assign` | Non-Global Admin cannot assign `SYSTEM_ADMIN` or `GLOBAL` |
| Organizations | `POST /organizations` | `organizations:manage` | Global Admin only |
| Organizations | `POST /organizations/locations` | `locations:manage` | Must hold scope for `organizationId` |
| Catalog | `GET /catalog/products` | `@Public` | Active products only |
| Catalog | `POST /catalog/substitutions` | `catalog:substitutions:approve` | Pharmacist / Clinical approval required |
| Pricing | `POST /pricing/prices` | `pricing:manage` | Blocked for `PARTNER_USER` |
| Pricing | `POST /pricing/prices/:id/approve` | `pricing:approve` | Blocked for `PARTNER_USER` |
| Inventory | `GET /inventory` | `inventory:read` | Scoped to org/location/owner |
| Inventory | `POST /inventory/receipts` | `inventory:receive` | Scoped to target `locationId` |
| Inventory | `POST /inventory/reservations` | `inventory:reserve` | Transactional FEFO `FOR UPDATE` |
| Inventory | `POST /inventory/adjustments/:id/approve` | `inventory:adjust:approve` | Dual-step separation from requester |
| Procurement | `POST /procurement/grns` | `procurement:receive` | Validates PO quantities & quality |
| Prescriptions | `POST /prescriptions` | `prescriptions:upload` | Owning customer & patient only |
| Prescriptions | `GET /prescriptions/queue` | `prescriptions:review` | Pharmacist / Compliance / Global Admin |
| Prescriptions | `GET /prescriptions/:id` | `prescriptions:read` | Owner OR `prescriptions:review`; denied to Warehouse/Rider/Partner |
| Prescriptions | `POST /prescriptions/:id/review` | `prescriptions:review` | Pharmacist / Global Admin |
| Orders | `POST /orders` | `orders:create` | Owning customer / patient |
| Orders | `POST /orders/:id/confirm-availability` | `orders:allocate` | Owning customer or Ops |
| Orders | `POST /orders/:id/availability-decision` | `orders:decide` | Owning customer or Ops |
| Payments | `POST /payments/intents/:id/capture` | `payments:capture` | Idempotent capture |
| Payments | `POST /payments/refunds` | `payments:refund` | Finance / Admin |
| Partners | `POST /partners/settlements/generate` | `partners:settle` | Finance / Ops |
| Warehouse Ops | `POST /warehouse-ops/fulfillments/:id/pick-and-pack` | `warehouse:pick` | Location scope required |
| Logistics | `POST /logistics/assignments/:id/location` | `logistics:deliver` | Assigned `RIDER` during active delivery only |
| Logistics | `GET /logistics/assignments/:id/tracking` | `logistics:track` | Dispatcher OR owning customer of active delivery |
| Finance | `POST /finance/journals` | `finance:journal:post` | Balanced double-entry + open fiscal period |
| HR | `GET /hr/me/payslips` | `hr:payslips:self` | Own employee payslips only |
| Administration | `POST /administration/compliance/recalls` | `compliance:recall` | Triggers batch recall lock |
| Audit | `GET /audit/logs` | `audit:read` | Scoped by `organizationId` |
