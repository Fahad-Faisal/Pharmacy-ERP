-- =============================================================================
-- Migration 004: Inventory & Procurement
-- Modules: E (Inventory), F (Procurement & Supplier Management)
-- =============================================================================

CREATE TABLE warehouse_bins (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id UUID NOT NULL REFERENCES locations(id),
  bin_code VARCHAR(64) NOT NULL,
  zone_type VARCHAR(40) NOT NULL DEFAULT 'STANDARD' CHECK (zone_type IN ('STANDARD', 'COLD_CHAIN', 'CONTROLLED', 'QUARANTINE', 'DAMAGED', 'DISPATCH_STAGING')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (location_id, bin_code)
);

CREATE TABLE product_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  batch_number VARCHAR(100) NOT NULL,
  manufactured_date DATE,
  expiry_date DATE NOT NULL,
  unit_cost NUMERIC(18, 4) NOT NULL CHECK (unit_cost >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  recall_status VARCHAR(32) NOT NULL DEFAULT 'CLEAR' CHECK (recall_status IN ('CLEAR', 'QUARANTINED', 'RECALLED')),
  recall_reason TEXT,
  recalled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (product_id, batch_number)
);

CREATE INDEX idx_product_batches_fefo ON product_batches(product_id, expiry_date ASC) WHERE recall_status = 'CLEAR';

-- Ownership distinguishes physical custodian (location_id) vs legal owner (owner_organization_id)
CREATE TABLE inventory_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id UUID NOT NULL REFERENCES locations(id),
  bin_id UUID REFERENCES warehouse_bins(id),
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  batch_id UUID NOT NULL REFERENCES product_batches(id),
  owner_organization_id UUID NOT NULL REFERENCES organizations(id),
  ownership_type VARCHAR(40) NOT NULL CHECK (ownership_type IN ('COMPANY_OWNED', 'PARTNER_CONSIGNMENT', 'PARTNER_OWNED')),
  available_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (available_qty >= 0),
  reserved_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  quarantined_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (quarantined_qty >= 0),
  damaged_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  reorder_level NUMERIC(18, 4) NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (location_id, bin_id, product_id, batch_id, owner_organization_id, ownership_type)
);

CREATE UNIQUE INDEX idx_inventory_balances_unique_nobin
  ON inventory_balances(location_id, product_id, batch_id, owner_organization_id, ownership_type)
  WHERE bin_id IS NULL;

CREATE INDEX idx_inventory_balances_lookup ON inventory_balances(location_id, product_id, available_qty);
CREATE INDEX idx_inventory_balances_owner ON inventory_balances(owner_organization_id, ownership_type);

CREATE TRIGGER trg_inventory_balances_updated_at
  BEFORE UPDATE ON inventory_balances FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Append-only Stock Ledger
CREATE TABLE stock_ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_balance_id UUID NOT NULL REFERENCES inventory_balances(id),
  location_id UUID NOT NULL REFERENCES locations(id),
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  batch_id UUID NOT NULL REFERENCES product_batches(id),
  owner_organization_id UUID NOT NULL REFERENCES organizations(id),
  movement_type VARCHAR(48) NOT NULL CHECK (movement_type IN (
    'RECEIPT', 'RESERVE', 'RELEASE', 'PICK', 'DISPATCH', 'RETURN_IN',
    'TRANSFER_OUT', 'TRANSFER_IN', 'ADJUSTMENT_POSITIVE', 'ADJUSTMENT_NEGATIVE',
    'QUARANTINE_IN', 'QUARANTINE_OUT', 'DAMAGE_WRITE_OFF', 'RECALL_LOCK', 'OWNERSHIP_TRANSFER'
  )),
  qty_delta_available NUMERIC(18, 4) NOT NULL DEFAULT 0,
  qty_delta_reserved NUMERIC(18, 4) NOT NULL DEFAULT 0,
  qty_delta_quarantined NUMERIC(18, 4) NOT NULL DEFAULT 0,
  qty_delta_damaged NUMERIC(18, 4) NOT NULL DEFAULT 0,
  unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  reference_type VARCHAR(60) NOT NULL,
  reference_id UUID NOT NULL,
  reason TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_stock_ledger_balance_time ON stock_ledger_entries(inventory_balance_id, created_at DESC);
CREATE INDEX idx_stock_ledger_ref ON stock_ledger_entries(reference_type, reference_id);

CREATE TRIGGER trg_stock_ledger_immutable
  BEFORE UPDATE OR DELETE ON stock_ledger_entries FOR EACH ROW EXECUTE FUNCTION prevent_mutation_on_immutable();

CREATE TABLE stock_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_balance_id UUID NOT NULL REFERENCES inventory_balances(id),
  order_id UUID,
  order_line_id UUID,
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  batch_id UUID NOT NULL REFERENCES product_batches(id),
  location_id UUID NOT NULL REFERENCES locations(id),
  owner_organization_id UUID NOT NULL REFERENCES organizations(id),
  reserved_qty NUMERIC(18, 4) NOT NULL CHECK (reserved_qty > 0),
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RELEASED', 'FULFILLED', 'EXPIRED')),
  expires_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_stock_reservations_order ON stock_reservations(order_id, status);

CREATE TRIGGER trg_stock_reservations_updated_at
  BEFORE UPDATE ON stock_reservations FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_number VARCHAR(64) NOT NULL UNIQUE,
  from_location_id UUID NOT NULL REFERENCES locations(id),
  to_location_id UUID NOT NULL REFERENCES locations(id),
  status VARCHAR(32) NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'PREPARED', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED')),
  requested_by UUID REFERENCES users(id),
  dispatched_by UUID REFERENCES users(id),
  received_by UUID REFERENCES users(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (from_location_id <> to_location_id)
);

CREATE TABLE stock_transfer_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id UUID NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  batch_id UUID NOT NULL REFERENCES product_batches(id),
  owner_organization_id UUID NOT NULL REFERENCES organizations(id),
  requested_qty NUMERIC(18, 4) NOT NULL CHECK (requested_qty > 0),
  dispatched_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (dispatched_qty >= 0),
  received_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (received_qty >= 0)
);

CREATE TABLE stock_adjustments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  adjustment_number VARCHAR(64) NOT NULL UNIQUE,
  location_id UUID NOT NULL REFERENCES locations(id),
  inventory_balance_id UUID NOT NULL REFERENCES inventory_balances(id),
  adjustment_type VARCHAR(40) NOT NULL CHECK (adjustment_type IN ('CYCLE_COUNT_VARIANCE', 'DAMAGE', 'EXPIRY_WRITE_OFF', 'CORRECTION')),
  qty_delta NUMERIC(18, 4) NOT NULL CHECK (qty_delta <> 0),
  reason TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'POSTED')),
  requested_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Module F: Procurement & Supplier Management
CREATE TABLE suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  supplier_type VARCHAR(40) NOT NULL DEFAULT 'DISTRIBUTOR' CHECK (supplier_type IN ('MANUFACTURER', 'DISTRIBUTOR', 'PARTNER_SUPPLIER')),
  tax_id VARCHAR(100),
  payment_terms_days INTEGER NOT NULL DEFAULT 30 CHECK (payment_terms_days >= 0),
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'BLACKLISTED')),
  address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE supplier_contacts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(255),
  phone VARCHAR(40),
  role_title VARCHAR(100),
  is_primary BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE supplier_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  supplier_sku VARCHAR(100),
  agreed_unit_cost NUMERIC(18, 4) NOT NULL CHECK (agreed_unit_cost >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  lead_time_days INTEGER NOT NULL DEFAULT 2 CHECK (lead_time_days >= 0),
  min_order_qty NUMERIC(18, 4) NOT NULL DEFAULT 1 CHECK (min_order_qty > 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (supplier_id, product_id)
);

CREATE TABLE purchase_requisitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pr_number VARCHAR(64) NOT NULL UNIQUE,
  location_id UUID NOT NULL REFERENCES locations(id),
  status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CONVERTED')),
  requested_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE purchase_requisition_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requisition_id UUID NOT NULL REFERENCES purchase_requisitions(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  requested_qty NUMERIC(18, 4) NOT NULL CHECK (requested_qty > 0),
  estimated_unit_cost NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (estimated_unit_cost >= 0)
);

CREATE TABLE purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_number VARCHAR(64) NOT NULL UNIQUE,
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  destination_location_id UUID NOT NULL REFERENCES locations(id),
  requisition_id UUID REFERENCES purchase_requisitions(id),
  owner_organization_id UUID NOT NULL REFERENCES organizations(id),
  ownership_type VARCHAR(40) NOT NULL DEFAULT 'COMPANY_OWNED' CHECK (ownership_type IN ('COMPANY_OWNED', 'PARTNER_CONSIGNMENT')),
  status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  total_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  expected_delivery_date DATE,
  created_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE purchase_order_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  ordered_qty NUMERIC(18, 4) NOT NULL CHECK (ordered_qty > 0),
  received_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  unit_cost NUMERIC(18, 4) NOT NULL CHECK (unit_cost >= 0),
  line_total NUMERIC(18, 2) NOT NULL CHECK (line_total >= 0)
);

CREATE TABLE goods_receipt_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grn_number VARCHAR(64) NOT NULL UNIQUE,
  purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id),
  location_id UUID NOT NULL REFERENCES locations(id),
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'INSPECTED', 'POSTED', 'REJECTED')),
  received_by UUID REFERENCES users(id),
  inspected_by UUID REFERENCES users(id),
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE goods_receipt_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grn_id UUID NOT NULL REFERENCES goods_receipt_notes(id) ON DELETE CASCADE,
  po_line_id UUID NOT NULL REFERENCES purchase_order_lines(id),
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  batch_number VARCHAR(100) NOT NULL,
  expiry_date DATE NOT NULL,
  received_qty NUMERIC(18, 4) NOT NULL CHECK (received_qty > 0),
  accepted_qty NUMERIC(18, 4) NOT NULL CHECK (accepted_qty >= 0),
  rejected_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (rejected_qty >= 0),
  unit_cost NUMERIC(18, 4) NOT NULL CHECK (unit_cost >= 0),
  quality_status VARCHAR(32) NOT NULL DEFAULT 'PASSED' CHECK (quality_status IN ('PASSED', 'QUARANTINE', 'FAILED')),
  batch_id UUID REFERENCES product_batches(id),
  CHECK (accepted_qty + rejected_qty = received_qty)
);

CREATE TABLE supplier_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number VARCHAR(100) NOT NULL,
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  purchase_order_id UUID REFERENCES purchase_orders(id),
  grn_id UUID REFERENCES goods_receipt_notes(id),
  total_amount NUMERIC(18, 2) NOT NULL CHECK (total_amount >= 0),
  paid_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  status VARCHAR(32) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'PARTIALLY_PAID', 'PAID', 'DISPUTED', 'CANCELLED')),
  due_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (supplier_id, invoice_number)
);

CREATE TABLE supplier_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_number VARCHAR(64) NOT NULL UNIQUE,
  supplier_id UUID NOT NULL REFERENCES suppliers(id),
  location_id UUID NOT NULL REFERENCES locations(id),
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  batch_id UUID NOT NULL REFERENCES product_batches(id),
  qty NUMERIC(18, 4) NOT NULL CHECK (qty > 0),
  reason TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'APPROVED', 'DISPATCHED', 'CREDITED')),
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
