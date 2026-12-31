-- =============================================================================
-- Migration 002: Identity, Auth, RBAC, Organizations, Locations, Outbox, Audit
-- Modules: A (Identity), B (Organizations & Locations), U (Audit), Outbox
-- =============================================================================

CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  org_type VARCHAR(40) NOT NULL CHECK (org_type IN ('COMPANY', 'PARTNER_PHARMACY', 'SUPPLIER_ORG', 'LOGISTICS_PARTNER')),
  legal_name VARCHAR(250),
  registration_no VARCHAR(120),
  tax_id VARCHAR(120),
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'SUSPENDED', 'PENDING_APPROVAL')),
  parent_org_id UUID REFERENCES organizations(id),
  country_code CHAR(2) NOT NULL DEFAULT 'BD',
  default_currency CHAR(3) NOT NULL DEFAULT 'BDT',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_organizations_updated_at
  BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE operational_regions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  division VARCHAR(100) NOT NULL,
  district VARCHAR(100) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  region_id UUID REFERENCES operational_regions(id),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(200) NOT NULL,
  location_type VARCHAR(40) NOT NULL CHECK (location_type IN ('WAREHOUSE', 'BRANCH', 'PARTNER_BRANCH', 'PICKUP_POINT', 'HEAD_OFFICE')),
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'MAINTENANCE', 'CLOSED')),
  address_line1 VARCHAR(255) NOT NULL,
  address_line2 VARCHAR(255),
  area VARCHAR(120),
  city VARCHAR(100) NOT NULL DEFAULT 'Dhaka',
  district VARCHAR(100) NOT NULL DEFAULT 'Dhaka',
  postal_code VARCHAR(20),
  country_code CHAR(2) NOT NULL DEFAULT 'BD',
  latitude NUMERIC(10, 7),
  longitude NUMERIC(10, 7),
  phone VARCHAR(40),
  operating_hours JSONB NOT NULL DEFAULT '{}'::jsonb,
  supports_cold_chain BOOLEAN NOT NULL DEFAULT FALSE,
  supports_pickup BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_locations_org_type ON locations(organization_id, location_type, status);
CREATE INDEX idx_locations_city_district ON locations(city, district) WHERE status = 'ACTIVE';

CREATE TRIGGER trg_locations_updated_at
  BEFORE UPDATE ON locations FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE delivery_zones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  region_id UUID REFERENCES operational_regions(id),
  warehouse_location_id UUID REFERENCES locations(id),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  center_latitude NUMERIC(10, 7) NOT NULL,
  center_longitude NUMERIC(10, 7) NOT NULL,
  radius_km NUMERIC(8, 2) NOT NULL CHECK (radius_km > 0),
  base_delivery_fee NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (base_delivery_fee >= 0),
  express_delivery_fee NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (express_delivery_fee >= 0),
  free_delivery_threshold NUMERIC(18, 2),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  polygon_geojson JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_delivery_zones_updated_at
  BEFORE UPDATE ON delivery_zones FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Module A: Identity, Users, Roles, Permissions, Scopes
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_auth_id VARCHAR(191) UNIQUE,
  email VARCHAR(255) NOT NULL UNIQUE,
  phone VARCHAR(40) UNIQUE,
  full_name VARCHAR(200) NOT NULL,
  user_type VARCHAR(40) NOT NULL DEFAULT 'STAFF' CHECK (user_type IN ('CUSTOMER', 'STAFF', 'PARTNER_USER', 'RIDER', 'SYSTEM')),
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'DEACTIVATED')),
  mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at TIMESTAMPTZ,
  deactivated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_status_type ON users(status, user_type);

CREATE TRIGGER trg_users_updated_at
  BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(80) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  is_system_role BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(120) NOT NULL UNIQUE,
  module VARCHAR(60) NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE user_role_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  scope_type VARCHAR(32) NOT NULL CHECK (scope_type IN ('GLOBAL', 'ORGANIZATION', 'LOCATION', 'PARTNER', 'SELF')),
  organization_id UUID REFERENCES organizations(id),
  location_id UUID REFERENCES locations(id),
  assigned_by UUID REFERENCES users(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (scope_type IN ('GLOBAL', 'SELF') AND organization_id IS NULL AND location_id IS NULL) OR
    (scope_type IN ('ORGANIZATION', 'PARTNER') AND organization_id IS NOT NULL) OR
    (scope_type = 'LOCATION' AND location_id IS NOT NULL)
  )
);

CREATE INDEX idx_ura_user_active ON user_role_assignments(user_id, is_active);
CREATE INDEX idx_ura_org_loc ON user_role_assignments(organization_id, location_id) WHERE is_active = TRUE;

CREATE TABLE security_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  event_type VARCHAR(80) NOT NULL,
  ip_address VARCHAR(64),
  user_agent VARCHAR(500),
  correlation_id VARCHAR(100),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_security_events_user_time ON security_events(user_id, created_at DESC);

-- Module U: Append-Only Audit Log
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES users(id),
  actor_roles JSONB NOT NULL DEFAULT '[]'::jsonb,
  action VARCHAR(120) NOT NULL,
  resource_type VARCHAR(100) NOT NULL,
  resource_id VARCHAR(120),
  organization_id UUID REFERENCES organizations(id),
  location_id UUID REFERENCES locations(id),
  correlation_id VARCHAR(100),
  ip_address VARCHAR(64),
  before_state JSONB,
  after_state JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_resource ON audit_logs(resource_type, resource_id, created_at DESC);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_user_id, created_at DESC);
CREATE INDEX idx_audit_logs_org ON audit_logs(organization_id, created_at DESC);

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_mutation_on_immutable();

-- Transactional Outbox & Idempotency
CREATE TABLE domain_outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type VARCHAR(120) NOT NULL,
  aggregate_type VARCHAR(100) NOT NULL,
  aggregate_id VARCHAR(120) NOT NULL,
  payload JSONB NOT NULL,
  correlation_id VARCHAR(100),
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED', 'DEAD_LETTER')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_outbox_pending ON domain_outbox_events(status, next_attempt_at) WHERE status IN ('PENDING', 'FAILED');

CREATE TABLE idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_key VARCHAR(160) NOT NULL,
  idempotency_key VARCHAR(160) NOT NULL,
  request_hash VARCHAR(128) NOT NULL,
  response_status INTEGER,
  response_body JSONB,
  status VARCHAR(24) NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'FAILED')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scope_key, idempotency_key)
);
