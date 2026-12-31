-- =============================================================================
-- Migration 006: Orders, Split Fulfillment, Partial Decisions, Payments & Refunds
-- Modules: I (Orders), J (Partial Order Decisions), K (Payments & Refunds)
-- =============================================================================

CREATE TABLE orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number VARCHAR(64) NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES customer_profiles(id),
  patient_id UUID REFERENCES patient_profiles(id),
  delivery_address_id UUID REFERENCES customer_addresses(id),
  delivery_mode VARCHAR(32) NOT NULL DEFAULT 'STANDARD' CHECK (delivery_mode IN ('STANDARD', 'EXPRESS', 'PICKUP_POINT')),
  pickup_location_id UUID REFERENCES locations(id),
  delivery_zone_id UUID REFERENCES delivery_zones(id),
  prescription_id UUID REFERENCES prescriptions(id),
  requires_prescription BOOLEAN NOT NULL DEFAULT FALSE,
  prescription_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(40) NOT NULL DEFAULT 'DRAFT' CHECK (status IN (
    'DRAFT', 'PENDING_PRESCRIPTION', 'PENDING_AVAILABILITY_DECISION',
    'CONFIRMED', 'ALLOCATED', 'PARTIALLY_FULFILLED', 'FULFILLED',
    'OUT_FOR_DELIVERY', 'READY_FOR_PICKUP', 'DELIVERED', 'COMPLETED', 'CANCELLED', 'RETURNED'
  )),
  payment_collection_mode VARCHAR(32) NOT NULL DEFAULT 'PLATFORM' CHECK (payment_collection_mode IN ('PLATFORM', 'FULFILLMENT_SOURCE', 'HYBRID')),
  payment_status VARCHAR(32) NOT NULL DEFAULT 'UNPAID' CHECK (payment_status IN ('UNPAID', 'PENDING', 'PARTIALLY_PAID', 'PAID', 'REFUNDED', 'PARTIALLY_REFUNDED')),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  subtotal_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
  discount_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  delivery_fee NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (delivery_fee >= 0),
  total_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  address_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  notes TEXT,
  cancelled_reason TEXT,
  placed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_orders_customer_time ON orders(customer_id, created_at DESC);
CREATE INDEX idx_orders_status ON orders(status, created_at DESC);

CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON orders FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  sku_snapshot VARCHAR(80) NOT NULL,
  product_name_snapshot VARCHAR(220) NOT NULL,
  requires_prescription BOOLEAN NOT NULL DEFAULT FALSE,
  requested_qty NUMERIC(18, 4) NOT NULL CHECK (requested_qty > 0),
  confirmed_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (confirmed_qty >= 0),
  allocated_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (allocated_qty >= 0),
  fulfilled_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (fulfilled_qty >= 0),
  price_list_id UUID REFERENCES price_lists(id),
  mrp_snapshot NUMERIC(18, 2) NOT NULL CHECK (mrp_snapshot >= 0),
  unit_price_snapshot NUMERIC(18, 2) NOT NULL CHECK (unit_price_snapshot >= 0),
  discount_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  line_total NUMERIC(18, 2) NOT NULL CHECK (line_total >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  CHECK (allocated_qty <= confirmed_qty OR confirmed_qty = 0)
);

CREATE INDEX idx_order_lines_order ON order_lines(order_id);

-- Module J: Partial Order Availability Proposals & Customer Decisions
CREATE TABLE order_availability_proposals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number > 0),
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING_CUSTOMER' CHECK (status IN ('PENDING_CUSTOMER', 'PROCEED_AVAILABLE', 'WAIT_FOR_RESTOCK', 'CANCELLED', 'SUPERSEDED', 'EXPIRED')),
  proposal_lines JSONB NOT NULL,
  customer_decision VARCHAR(32) CHECK (customer_decision IN ('PROCEED_WITH_AVAILABLE', 'WAIT', 'CANCEL')),
  decided_by_user_id UUID REFERENCES users(id),
  decided_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, version_number)
);

-- Split Fulfillment Records (Company Warehouses + Partner Pharmacies)
CREATE TABLE order_fulfillments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fulfillment_number VARCHAR(64) NOT NULL UNIQUE,
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  source_type VARCHAR(32) NOT NULL CHECK (source_type IN ('COMPANY_WAREHOUSE', 'PARTNER_PHARMACY')),
  source_organization_id UUID NOT NULL REFERENCES organizations(id),
  source_location_id UUID NOT NULL REFERENCES locations(id),
  status VARCHAR(32) NOT NULL DEFAULT 'ALLOCATED' CHECK (status IN (
    'ALLOCATED', 'PICKING', 'PACKED', 'READY_FOR_DISPATCH', 'DISPATCHED', 'DELIVERED', 'CANCELLED', 'FAILED'
  )),
  collection_responsibility VARCHAR(32) NOT NULL DEFAULT 'PLATFORM' CHECK (collection_responsibility IN ('PLATFORM', 'FULFILLMENT_SOURCE')),
  subtotal_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (subtotal_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_order_fulfillments_order ON order_fulfillments(order_id);
CREATE INDEX idx_order_fulfillments_loc_status ON order_fulfillments(source_location_id, status);

CREATE TABLE order_fulfillment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fulfillment_id UUID NOT NULL REFERENCES order_fulfillments(id) ON DELETE CASCADE,
  order_line_id UUID NOT NULL REFERENCES order_lines(id) ON DELETE CASCADE,
  inventory_balance_id UUID NOT NULL REFERENCES inventory_balances(id),
  batch_id UUID NOT NULL REFERENCES product_batches(id),
  reservation_id UUID REFERENCES stock_reservations(id),
  allocated_qty NUMERIC(18, 4) NOT NULL CHECK (allocated_qty > 0),
  picked_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (picked_qty >= 0),
  dispatched_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (dispatched_qty >= 0),
  unit_price NUMERIC(18, 2) NOT NULL CHECK (unit_price >= 0)
);

CREATE TABLE order_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status VARCHAR(40),
  to_status VARCHAR(40) NOT NULL,
  changed_by UUID REFERENCES users(id),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE order_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_number VARCHAR(64) NOT NULL UNIQUE,
  order_id UUID NOT NULL REFERENCES orders(id),
  fulfillment_id UUID REFERENCES order_fulfillments(id),
  status VARCHAR(32) NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'APPROVED', 'RECEIVED_AT_WAREHOUSE', 'REFUNDED', 'REJECTED')),
  reason TEXT NOT NULL,
  refund_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  requested_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Module K: Payments & Refunds
CREATE TABLE payment_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  intent_number VARCHAR(64) NOT NULL UNIQUE,
  order_id UUID NOT NULL REFERENCES orders(id),
  payment_method VARCHAR(40) NOT NULL CHECK (payment_method IN ('CASH_ON_DELIVERY', 'BKASH', 'NAGAD', 'SSLCOMMERZ_CARD', 'BANK_TRANSFER', 'WALLET')),
  collection_source VARCHAR(32) NOT NULL CHECK (collection_source IN ('PLATFORM', 'FULFILLMENT_SOURCE')),
  collecting_organization_id UUID NOT NULL REFERENCES organizations(id),
  fulfillment_id UUID REFERENCES order_fulfillments(id),
  provider_name VARCHAR(60) NOT NULL DEFAULT 'INTERNAL',
  provider_reference VARCHAR(160),
  amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
  captured_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (captured_amount >= 0),
  refunded_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'CANCELLED', 'REFUNDED', 'PARTIALLY_REFUNDED')),
  idempotency_key VARCHAR(160),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  captured_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider_name, provider_reference)
);

CREATE INDEX idx_payment_intents_order ON payment_intents(order_id, status);

CREATE TABLE payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_intent_id UUID NOT NULL REFERENCES payment_intents(id) ON DELETE CASCADE,
  fulfillment_id UUID NOT NULL REFERENCES order_fulfillments(id),
  allocated_amount NUMERIC(18, 2) NOT NULL CHECK (allocated_amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  refund_number VARCHAR(64) NOT NULL UNIQUE,
  payment_intent_id UUID NOT NULL REFERENCES payment_intents(id),
  order_id UUID NOT NULL REFERENCES orders(id),
  order_return_id UUID REFERENCES order_returns(id),
  amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  reason TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'PROCESSED', 'FAILED', 'REJECTED')),
  provider_refund_ref VARCHAR(160),
  requested_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
