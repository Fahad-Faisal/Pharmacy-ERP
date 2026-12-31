-- =============================================================================
-- Migration 001: Extensions, Utility Functions & Immutability Triggers
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'postgis') THEN
    CREATE EXTENSION IF NOT EXISTS postgis;
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'PostGIS extension not available in this PostgreSQL instance; falling back to numeric coordinates + Haversine.';
END
$$;

-- Trigger function to maintain updated_at timestamps
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Trigger function enforcing strict append-only immutability
CREATE OR REPLACE FUNCTION prevent_mutation_on_immutable()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only/immutable; % operations are prohibited', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;

-- Haversine distance in kilometers (works with or without PostGIS)
CREATE OR REPLACE FUNCTION haversine_distance_km(
  lat1 DOUBLE PRECISION,
  lon1 DOUBLE PRECISION,
  lat2 DOUBLE PRECISION,
  lon2 DOUBLE PRECISION
) RETURNS DOUBLE PRECISION AS $$
DECLARE
  r CONSTANT DOUBLE PRECISION := 6371.0;
  dlat DOUBLE PRECISION;
  dlon DOUBLE PRECISION;
  a DOUBLE PRECISION;
BEGIN
  IF lat1 IS NULL OR lon1 IS NULL OR lat2 IS NULL OR lon2 IS NULL THEN
    RETURN NULL;
  END IF;
  dlat := RADIANS(lat2 - lat1);
  dlon := RADIANS(lon2 - lon1);
  a := POWER(SIN(dlat / 2), 2) + COS(RADIANS(lat1)) * COS(RADIANS(lat2)) * POWER(SIN(dlon / 2), 2);
  RETURN 2 * r * ASIN(SQRT(LEAST(1.0, a)));
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- Helper for RLS context lookup
CREATE OR REPLACE FUNCTION app_current_user_uuid()
RETURNS UUID AS $$
DECLARE
  val TEXT;
BEGIN
  val := NULLIF(current_setting('app.current_user_id', true), '');
  IF val IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN val::UUID;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION app_rls_bypass_enabled()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN COALESCE(current_setting('app.bypass_rls', true), 'false') = 'true';
END;
$$ LANGUAGE plpgsql STABLE;
