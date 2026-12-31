-- =============================================================================
-- Migration 005: Customers, Patients & Prescriptions
-- Modules: G (Customer & Patient Management), H (Prescription Management)
-- =============================================================================

CREATE TABLE customer_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES users(id),
  customer_code VARCHAR(64) NOT NULL UNIQUE,
  preferred_language VARCHAR(16) NOT NULL DEFAULT 'bn',
  marketing_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_customer_profiles_updated_at
  BEFORE UPDATE ON customer_profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE customer_addresses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customer_profiles(id) ON DELETE CASCADE,
  label VARCHAR(80) NOT NULL DEFAULT 'Home',
  recipient_name VARCHAR(150) NOT NULL,
  recipient_phone VARCHAR(40) NOT NULL,
  address_line1 VARCHAR(255) NOT NULL,
  address_line2 VARCHAR(255),
  area VARCHAR(120),
  city VARCHAR(100) NOT NULL DEFAULT 'Dhaka',
  district VARCHAR(100) NOT NULL DEFAULT 'Dhaka',
  postal_code VARCHAR(20),
  latitude NUMERIC(10, 7),
  longitude NUMERIC(10, 7),
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_customer_addresses_customer ON customer_addresses(customer_id);

CREATE TABLE patient_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customer_profiles(id) ON DELETE CASCADE,
  full_name VARCHAR(200) NOT NULL,
  relationship_to_customer VARCHAR(40) NOT NULL DEFAULT 'SELF' CHECK (relationship_to_customer IN ('SELF', 'SPOUSE', 'CHILD', 'PARENT', 'DEPENDENT', 'OTHER')),
  date_of_birth DATE,
  gender VARCHAR(24) CHECK (gender IN ('MALE', 'FEMALE', 'OTHER', 'PREFER_NOT_TO_SAY')),
  known_allergies_summary TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_patient_profiles_customer ON patient_profiles(customer_id);

CREATE TABLE customer_consents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customer_profiles(id) ON DELETE CASCADE,
  consent_type VARCHAR(80) NOT NULL,
  consent_version VARCHAR(40) NOT NULL,
  granted BOOLEAN NOT NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  revoked_at TIMESTAMPTZ,
  ip_address VARCHAR(64)
);

-- Module H: Prescription Management
CREATE TABLE prescriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_number VARCHAR(64) NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES customer_profiles(id),
  patient_id UUID NOT NULL REFERENCES patient_profiles(id),
  prescriber_name VARCHAR(200),
  prescriber_bmdc_no VARCHAR(80),
  facility_name VARCHAR(200),
  issued_date DATE,
  valid_until DATE,
  status VARCHAR(32) NOT NULL DEFAULT 'UPLOADED' CHECK (status IN ('UPLOADED', 'IN_REVIEW', 'CLARIFICATION_REQUESTED', 'APPROVED', 'REJECTED', 'EXPIRED', 'DISPENSED')),
  reviewed_by_pharmacist_id UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  review_notes TEXT,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_prescriptions_customer ON prescriptions(customer_id, status);
CREATE INDEX idx_prescriptions_queue ON prescriptions(status, created_at ASC) WHERE status IN ('UPLOADED', 'IN_REVIEW', 'CLARIFICATION_REQUESTED');

CREATE TRIGGER trg_prescriptions_updated_at
  BEFORE UPDATE ON prescriptions FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TABLE prescription_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  storage_bucket VARCHAR(120) NOT NULL,
  storage_key VARCHAR(400) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0),
  sha256_checksum VARCHAR(128) NOT NULL,
  uploaded_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE prescription_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID NOT NULL REFERENCES prescriptions(id) ON DELETE CASCADE,
  product_id UUID REFERENCES catalog_products(id),
  generic_id UUID REFERENCES catalog_generics(id),
  prescribed_name VARCHAR(220) NOT NULL,
  dosage_instructions VARCHAR(255),
  prescribed_qty NUMERIC(18, 4) NOT NULL CHECK (prescribed_qty > 0),
  dispensed_qty NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (dispensed_qty >= 0),
  max_refills INTEGER NOT NULL DEFAULT 0 CHECK (max_refills >= 0),
  CHECK (dispensed_qty <= prescribed_qty)
);

CREATE TABLE prescription_access_audits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id UUID NOT NULL REFERENCES prescriptions(id),
  accessed_by UUID NOT NULL REFERENCES users(id),
  access_type VARCHAR(48) NOT NULL CHECK (access_type IN ('VIEW_METADATA', 'SIGN_DOCUMENT_URL', 'REVIEW', 'DISPENSE')),
  correlation_id VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_prescription_access_audits_immutable
  BEFORE UPDATE OR DELETE ON prescription_access_audits FOR EACH ROW EXECUTE FUNCTION prevent_mutation_on_immutable();
