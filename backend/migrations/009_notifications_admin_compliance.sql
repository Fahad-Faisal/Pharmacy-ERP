-- =============================================================================
-- Migration 009: Notifications, Administration & Compliance
-- Modules: R (Notifications), T (Administration & Compliance)
-- =============================================================================

CREATE TABLE notification_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(80) NOT NULL UNIQUE,
  channel VARCHAR(24) NOT NULL CHECK (channel IN ('IN_APP', 'EMAIL', 'SMS')),
  subject_template VARCHAR(255),
  body_template TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE notification_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel VARCHAR(24) NOT NULL CHECK (channel IN ('IN_APP', 'EMAIL', 'SMS')),
  event_category VARCHAR(60) NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (user_id, channel, event_category)
);

CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel VARCHAR(24) NOT NULL CHECK (channel IN ('IN_APP', 'EMAIL', 'SMS')),
  template_code VARCHAR(80),
  title VARCHAR(200) NOT NULL,
  body TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'READ', 'FAILED')),
  idempotency_key VARCHAR(160) UNIQUE,
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  sent_at TIMESTAMPTZ,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_user_unread ON notifications(user_id, status, created_at DESC);

-- Module T: Administration & Compliance
CREATE TABLE compliance_licenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  location_id UUID REFERENCES locations(id),
  license_type VARCHAR(64) NOT NULL CHECK (license_type IN ('DGDA_PHARMACY', 'DGDA_WAREHOUSE', 'TRADE_LICENSE', 'NARCOTICS_PERMIT', 'COLD_CHAIN_CERT')),
  license_number VARCHAR(120) NOT NULL,
  issuing_authority VARCHAR(160) NOT NULL DEFAULT 'DGDA Bangladesh',
  issued_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRING_SOON', 'EXPIRED', 'SUSPENDED', 'REVOKED')),
  document_storage_key VARCHAR(400),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (license_type, license_number)
);

CREATE TABLE product_recalls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recall_number VARCHAR(64) NOT NULL UNIQUE,
  product_id UUID NOT NULL REFERENCES catalog_products(id),
  batch_id UUID REFERENCES product_batches(id),
  severity VARCHAR(24) NOT NULL CHECK (severity IN ('CLASS_I', 'CLASS_II', 'CLASS_III')),
  reason TEXT NOT NULL,
  regulatory_reference VARCHAR(120),
  status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'CONTAINED', 'CLOSED')),
  initiated_by UUID REFERENCES users(id),
  initiated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);

CREATE TABLE approval_policies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_code VARCHAR(80) NOT NULL UNIQUE,
  module VARCHAR(60) NOT NULL,
  action_type VARCHAR(80) NOT NULL,
  threshold_amount NUMERIC(18, 2),
  required_role_code VARCHAR(80) NOT NULL,
  dual_approval_required BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE system_settings (
  key VARCHAR(120) PRIMARY KEY,
  value JSONB NOT NULL,
  category VARCHAR(60) NOT NULL DEFAULT 'GENERAL',
  is_sensitive BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
