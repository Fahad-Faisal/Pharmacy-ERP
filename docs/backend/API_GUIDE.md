# CareGrid Pharmacy ERP — API Guide & Frontend Contract

## 1. Base URL & Versioning

- Base prefix: `/api/v1`
- Interactive Swagger UI (when `ENABLE_SWAGGER=true`): `/docs`
- Machine-readable OpenAPI specification (exported via `npm run openapi:export`): `openapi.generated.json`

## 2. Standard Response & Error Envelopes

### Success Response
```json
{
  "success": true,
  "data": { ... },
  "meta": null,
  "correlationId": "f9a1c3d2-..."
}
```

### Paginated List Response
```json
{
  "success": true,
  "data": [ ... ],
  "meta": {
    "page": 1,
    "limit": 20,
    "totalItems": 142,
    "totalPages": 8
  },
  "correlationId": "f9a1c3d2-..."
}
```

### Error Response
```json
{
  "success": false,
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Insufficient available stock for product ...",
    "details": { "productId": "...", "requested": "10.0000", "available": "4.0000" }
  },
  "correlationId": "f9a1c3d2-..."
}
```

## 3. Authentication & Headers

- `Authorization: Bearer <supabase-jwt>`
- `Idempotency-Key: <uuid>` (recommended on `POST /orders`, `POST /orders/:id/confirm-availability`, `POST /payments/intents`, `POST /payments/intents/:id/capture`, `POST /payments/refunds`, `POST /inventory/receipts`, `POST /procurement/grns`, `POST /finance/journals`, `POST /partners/settlements/generate`)
- `X-Correlation-Id: <uuid>` (optional client trace ID; echoed in response)

## 4. Monetary Format

All BDT amounts are serialized as decimal strings (e.g. `"1250.50"`) with explicit `currency: "BDT"`. Next.js frontend clients should format these strings for display without converting to imprecise JS floats before sending calculations back; server totals are always computed authoritatively.

## 5. Key Frontend Integration Flows

1. **Browse & Price**: `GET /api/v1/catalog/products?search=napa` + `POST /api/v1/pricing/calculate`
2. **Customer & Patient Setup**: `POST /api/v1/identity/register/customer` -> `POST /api/v1/customers/me/patients` -> `POST /api/v1/customers/me/addresses`
3. **Prescription Upload & Review**: `POST /api/v1/prescriptions` -> Pharmacist `GET /api/v1/prescriptions/queue` -> `POST /api/v1/prescriptions/:id/review`
4. **Order & Partial Availability Decision**:
   - `POST /api/v1/orders`
   - `POST /api/v1/orders/:id/confirm-availability`
   - If `status === 'PENDING_AVAILABILITY_DECISION'`, prompt customer with `proposal.proposal_lines` and call `POST /api/v1/orders/:id/availability-decision` (`PROCEED_WITH_AVAILABLE | WAIT | CANCEL`)
5. **Payment & Tracking**:
   - `POST /api/v1/payments/intents` -> `POST /api/v1/payments/intents/:id/capture`
   - `GET /api/v1/logistics/assignments/:id/tracking` (when `OUT_FOR_DELIVERY`)
   - `GET /api/v1/pickup-points/nearby?latitude=23.73&longitude=90.39`
