-- =============================================================================
-- Migration 003: Product Catalog & Centralized Pricing
-- Modules: C (Product Catalog), D (Centralized Pricing)
-- =============================================================================

CREATE TABLE catalog_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id UUID REFERENCES catalog_categories(id),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE catalog_manufacturers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  country_code CHAR(2) NOT NULL DEFAULT 'BD',
  dgda_license_no VARCHAR(120),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE catalog_generics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(200) NOT NULL UNIQUE,
  therapeutic_class VARCHAR(150),
  atc_code VARCHAR(32),
  monograph_summary TEXT,
  is_controlled_substance BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE catalog_products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sku VARCHAR(80) NOT NULL UNIQUE,
  barcode VARCHAR(100) UNIQUE,
  brand_name VARCHAR(220) NOT NULL,
  generic_id UUID REFERENCES catalog_generics(id),
  manufacturer_id UUID REFERENCES catalog_manufacturers(id),
  category_id UUID REFERENCES catalog_categories(id),
  dosage_form VARCHAR(80) NOT NULL,
  strength VARCHAR(100),
  pack_size INTEGER NOT NULL DEFAULT 1 CHECK (pack_size > 0),
  unit_of_measure VARCHAR(40) NOT NULL DEFAULT 'UNIT',
  description TEXT,
  prescription_classification VARCHAR(40) NOT NULL DEFAULT 'RX_REQUIRED'
    CHECK (prescription_classification IN ('OTC', 'RX_REQUIRED', 'CONTROLLED', 'PHARMACIST_ONLY')),
  storage_requirement VARCHAR(40) NOT NULL DEFAULT 'AMBIENT'
    CHECK (storage_requirement IN ('AMBIENT', 'COOL_15_25', 'COLD_2_8', 'FROZEN')),
  dgda_dar_no VARCHAR(120),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  allow_substitution BOOLEAN NOT NULL DEFAULT FALSE,
  substitution_requires_pharmacist BOOLEAN NOT NULL DEFAULT TRUE,
  image_url VARCHAR(500),
  regulatory_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_catalog_products_generic ON catalog_products(generic_id) WHERE is_active = TRUE;
CREATE INDEX idx_catalog_products_brand_trgm ON catalog_products(LOWER(brand_name));
CREATE INDEX idx_catalog_products_rx ON catalog_products(prescription_classification, is_active);

CREATE TRIGGER trg_catalog_products_updated_at
  BEFORE UPDATE ON catalog_products FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE catalog_substitution_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_product_id UUID NOT NULL REFERENCES catalog_products(id),
  substitute_product_id UUID NOT NULL REFERENCES catalog_products(id),
  is_clinically_equivalent BOOLEAN NOT NULL DEFAULT FALSE,
  requires_pharmacist_approval BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  approved_by UUID REFERENCES users(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (source_product_id <> substitute_product_id),
  UNIQUE (source_product_id, substitute_product_id)
);

-- Module D: Centralized Pricing
CREATE TABLE price_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  price_list_type VARCHAR(40) NOT NULL CHECK (price_list_type IN ('RETAIL_STANDARD', 'HOSPITAL_AFFORDABLE', 'PARTNER_WHOLESALE', 'CAMPAIGN')),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_to TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  price_list_id UUID NOT NULL REFERENCES price_lists(id),
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  mrp_amount NUMERIC(18, 2) NOT NULL CHECK (mrp_amount >= 0),
  selling_price NUMERIC(18, 2) NOT NULL CHECK (selling_price >= 0),
  cost_benchmark NUMERIC(18, 4),
  discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 100),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  status VARCHAR(32) NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'SUPERSEDED', 'REJECTED')),
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_to TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (selling_price <= mrp_amount OR mrp_amount = 0)
);

CREATE INDEX idx_product_prices_lookup ON product_prices(price_list_id, product_id, status, effective_from DESC);

CREATE TABLE partner_pricing_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  partner_organization_id UUID NOT NULL REFERENCES organizations(id),
  product_id UUID REFERENCES catalog_products(id),
  category_id UUID REFERENCES catalog_categories(id),
  rule_type VARCHAR(40) NOT NULL CHECK (rule_type IN ('MAX_DISCOUNT_PCT', 'FIXED_MARKUP_PCT', 'PLATFORM_PRICE_LOCK')),
  value_numeric NUMERIC(10, 4) NOT NULL CHECK (value_numeric >= 0),
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_to TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE discount_promotions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  discount_type VARCHAR(24) NOT NULL CHECK (discount_type IN ('PERCENTAGE', 'FIXED_AMOUNT')),
  discount_value NUMERIC(18, 2) NOT NULL CHECK (discount_value > 0),
  min_order_amount NUMERIC(18, 2) NOT NULL DEFAULT 0,
  max_discount_amount NUMERIC(18, 2),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  applicable_product_id UUID REFERENCES catalog_products(id),
  applicable_category_id UUID REFERENCES catalog_categories(id),
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at)
);
