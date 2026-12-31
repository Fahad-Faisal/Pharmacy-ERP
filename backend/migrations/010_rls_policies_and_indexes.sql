-- =============================================================================
-- Migration 010: Row-Level Security (RLS) Policies & Conditional PostGIS Columns
-- =============================================================================

-- Conditional PostGIS geography columns & GiST indexes when PostGIS is installed
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') THEN
    ALTER TABLE locations
      ADD COLUMN IF NOT EXISTS geo_point GEOGRAPHY(Point, 4326)
      GENERATED ALWAYS AS (
        CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL
        THEN ST_SetSRID(ST_MakePoint(longitude::double precision, latitude::double precision), 4326)::geography
        ELSE NULL END
      ) STORED;
    CREATE INDEX IF NOT EXISTS idx_locations_geo_point ON locations USING GIST (geo_point);
  END IF;
END
$$;

-- Enable RLS on sensitive clinical, customer, financial & HR tables
ALTER TABLE customer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_addresses ENABLE ROW LEVEL SECURITY;
ALTER TABLE patient_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE prescription_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE hr_payslips ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Policies: allow owning user or verified backend RBAC context (app.bypass_rls = 'true')
CREATE POLICY rls_customer_profiles_isolation ON customer_profiles
  USING (app_rls_bypass_enabled() OR user_id = app_current_user_uuid());

CREATE POLICY rls_customer_addresses_isolation ON customer_addresses
  USING (
    app_rls_bypass_enabled() OR EXISTS (
      SELECT 1 FROM customer_profiles cp WHERE cp.id = customer_id AND cp.user_id = app_current_user_uuid()
    )
  );

CREATE POLICY rls_patient_profiles_isolation ON patient_profiles
  USING (
    app_rls_bypass_enabled() OR EXISTS (
      SELECT 1 FROM customer_profiles cp WHERE cp.id = customer_id AND cp.user_id = app_current_user_uuid()
    )
  );

CREATE POLICY rls_prescriptions_isolation ON prescriptions
  USING (
    app_rls_bypass_enabled() OR EXISTS (
      SELECT 1 FROM customer_profiles cp WHERE cp.id = customer_id AND cp.user_id = app_current_user_uuid()
    )
  );

CREATE POLICY rls_prescription_docs_isolation ON prescription_documents
  USING (
    app_rls_bypass_enabled() OR EXISTS (
      SELECT 1 FROM prescriptions p
      JOIN customer_profiles cp ON cp.id = p.customer_id
      WHERE p.id = prescription_id AND cp.user_id = app_current_user_uuid()
    )
  );

CREATE POLICY rls_orders_isolation ON orders
  USING (
    app_rls_bypass_enabled() OR EXISTS (
      SELECT 1 FROM customer_profiles cp WHERE cp.id = customer_id AND cp.user_id = app_current_user_uuid()
    )
  );

CREATE POLICY rls_payment_intents_isolation ON payment_intents
  USING (
    app_rls_bypass_enabled() OR EXISTS (
      SELECT 1 FROM orders o
      JOIN customer_profiles cp ON cp.id = o.customer_id
      WHERE o.id = order_id AND cp.user_id = app_current_user_uuid()
    )
  );

CREATE POLICY rls_hr_employees_isolation ON hr_employees
  USING (app_rls_bypass_enabled() OR user_id = app_current_user_uuid());

CREATE POLICY rls_hr_payslips_isolation ON hr_payslips
  USING (
    app_rls_bypass_enabled() OR EXISTS (
      SELECT 1 FROM hr_employees e WHERE e.id = employee_id AND e.user_id = app_current_user_uuid()
    )
  );

CREATE POLICY rls_audit_logs_isolation ON audit_logs
  USING (app_rls_bypass_enabled());
