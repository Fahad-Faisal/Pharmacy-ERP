-- =============================================================================
-- Migration 007: Partners, Warehouse Ops, Logistics & Pickup Points
-- Modules: L (Partners), M (Warehouse Ops), N (Logistics), O (Pickup Points)
-- =============================================================================

-- Module L: Partner Pharmacy Management
CREATE TABLE partner_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL UNIQUE REFERENCES organizations(id),
  partner_code VARCHAR(64) NOT NULL UNIQUE,
  dgda_pharmacy_license VARCHAR(120),
  trade_license_no VARCHAR(120),
  onboarding_status VARCHAR(32) NOT NULL DEFAULT 'APPLIED' CHECK (onboarding_status IN ('APPLIED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED')),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  settlement_bank_account JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE partner_agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES partner_profiles(id) ON DELETE CASCADE,
  agreement_number VARCHAR(64) NOT NULL UNIQUE,
  fulfillment_mode VARCHAR(40) NOT NULL CHECK (fulfillment_mode IN ('PARTNER_DIRECT', 'WAREHOUSE_CONSIGNMENT', 'HYBRID')),
  settlement_cycle_days INTEGER NOT NULL DEFAULT 15 CHECK (settlement_cycle_days > 0),
  effective_from DATE NOT NULL,
  effective_to DATE,
  status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'EXPIRED', 'TERMINATED')),
  terms_summary TEXT,
  approved_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE partner_commission_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_id UUID NOT NULL REFERENCES partner_profiles(id) ON DELETE CASCADE,
  category_id UUID REFERENCES catalog_categories(id),
  fulfillment_mode VARCHAR(40) NOT NULL CHECK (fulfillment_mode IN ('PARTNER_DIRECT', 'WAREHOUSE_CONSIGNMENT')),
  commission_rate_pct NUMERIC(6, 4) NOT NULL CHECK (commission_rate_pct >= 0 AND commission_rate_pct <= 100),
  effective_from DATE NOT NULL,
  effective_to DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE partner_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_number VARCHAR(64) NOT NULL UNIQUE,
  partner_id UUID NOT NULL REFERENCES partner_profiles(id),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  gross_sales_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  platform_collected_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  partner_collected_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  commission_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  net_payable_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'POSTED', 'PAID')),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (period_end >= period_start)
);

CREATE TABLE partner_settlement_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  settlement_id UUID NOT NULL REFERENCES partner_settlements(id) ON DELETE CASCADE,
  fulfillment_id UUID NOT NULL REFERENCES order_fulfillments(id),
  gross_amount NUMERIC(18, 2) NOT NULL,
  commission_rate_pct NUMERIC(6, 4) NOT NULL,
  commission_amount NUMERIC(18, 2) NOT NULL,
  collected_by VARCHAR(32) NOT NULL CHECK (collected_by IN ('PLATFORM', 'FULFILLMENT_SOURCE')),
  net_line_amount NUMERIC(18, 2) NOT NULL,
  calculation_basis JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (settlement_id, fulfillment_id)
);

-- Module M: Warehouse Operations
CREATE TABLE warehouse_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  task_number VARCHAR(64) NOT NULL UNIQUE,
  location_id UUID NOT NULL REFERENCES locations(id),
  task_type VARCHAR(40) NOT NULL CHECK (task_type IN ('PUT_AWAY', 'FEFO_PICK', 'PACK', 'QUALITY_CHECK', 'TRANSFER_PREP', 'CYCLE_COUNT', 'RECALL_QUARANTINE')),
  reference_type VARCHAR(60) NOT NULL,
  reference_id UUID NOT NULL,
  assigned_to_user_id UUID REFERENCES users(id),
  status VARCHAR(32) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED')),
  priority INTEGER NOT NULL DEFAULT 5,
  checklist JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_warehouse_tasks_loc_status ON warehouse_tasks(location_id, status, priority);

CREATE TABLE cycle_count_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  count_number VARCHAR(64) NOT NULL UNIQUE,
  location_id UUID NOT NULL REFERENCES locations(id),
  status VARCHAR(32) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'COUNTED', 'RECONCILED', 'CANCELLED')),
  initiated_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE cycle_count_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES cycle_count_sessions(id) ON DELETE CASCADE,
  inventory_balance_id UUID NOT NULL REFERENCES inventory_balances(id),
  system_qty NUMERIC(18, 4) NOT NULL,
  counted_qty NUMERIC(18, 4),
  variance_qty NUMERIC(18, 4),
  counted_by UUID REFERENCES users(id),
  counted_at TIMESTAMPTZ
);

-- Module N & O: Logistics, Delivery & Pickup Points
CREATE TABLE rider_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id),
  rider_code VARCHAR(64) NOT NULL UNIQUE,
  vehicle_type VARCHAR(32) NOT NULL CHECK (vehicle_type IN ('BICYCLE', 'MOTORBIKE', 'VAN', 'ON_FOOT')),
  vehicle_reg_no VARCHAR(64),
  home_location_id UUID REFERENCES locations(id),
  availability_status VARCHAR(32) NOT NULL DEFAULT 'OFFLINE' CHECK (availability_status IN ('OFFLINE', 'AVAILABLE', 'ON_DELIVERY', 'SUSPENDED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE pickup_point_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id UUID NOT NULL UNIQUE REFERENCES locations(id),
  max_daily_capacity INTEGER NOT NULL DEFAULT 100 CHECK (max_daily_capacity > 0),
  current_held_count INTEGER NOT NULL DEFAULT 0 CHECK (current_held_count >= 0),
  pickup_expiry_hours INTEGER NOT NULL DEFAULT 72 CHECK (pickup_expiry_hours > 0),
  supported_methods JSONB NOT NULL DEFAULT '["CUSTOMER_PICKUP"]'::jsonb,
  is_accepting_orders BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE delivery_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_number VARCHAR(64) NOT NULL UNIQUE,
  order_id UUID NOT NULL REFERENCES orders(id),
  fulfillment_id UUID NOT NULL REFERENCES order_fulfillments(id),
  rider_id UUID REFERENCES rider_profiles(id),
  pickup_location_id UUID REFERENCES locations(id),
  delivery_mode VARCHAR(32) NOT NULL CHECK (delivery_mode IN ('STANDARD', 'EXPRESS', 'PICKUP_POINT')),
  status VARCHAR(40) NOT NULL DEFAULT 'PENDING_DISPATCH' CHECK (status IN (
    'PENDING_DISPATCH', 'ASSIGNED', 'PICKED_UP_FROM_SOURCE', 'OUT_FOR_DELIVERY',
    'ARRIVED_AT_PICKUP_POINT', 'DELIVERED', 'FAILED_DELIVERY', 'RETURNED_TO_WAREHOUSE', 'CANCELLED'
  )),
  verification_code_hash VARCHAR(128),
  proof_type VARCHAR(32) CHECK (proof_type IN ('OTP', 'SIGNATURE', 'PHOTO', 'PICKUP_VERIFICATION')),
  proof_reference VARCHAR(300),
  failure_reason TEXT,
  assigned_by UUID REFERENCES users(id),
  dispatched_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_delivery_assignments_rider_status ON delivery_assignments(rider_id, status);
CREATE INDEX idx_delivery_assignments_order ON delivery_assignments(order_id);

CREATE TABLE delivery_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_assignment_id UUID NOT NULL REFERENCES delivery_assignments(id) ON DELETE CASCADE,
  event_type VARCHAR(64) NOT NULL,
  notes TEXT,
  actor_user_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Short-retention rider location pings (only allowed for active assignments)
CREATE TABLE rider_location_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rider_id UUID NOT NULL REFERENCES rider_profiles(id) ON DELETE CASCADE,
  delivery_assignment_id UUID NOT NULL REFERENCES delivery_assignments(id) ON DELETE CASCADE,
  latitude NUMERIC(10, 7) NOT NULL,
  longitude NUMERIC(10, 7) NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours')
);

CREATE INDEX idx_rider_loc_assignment_time ON rider_location_logs(delivery_assignment_id, recorded_at DESC);
