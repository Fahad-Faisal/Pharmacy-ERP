-- =============================================================================
-- Migration 011: SUPERADMIN PostgreSQL RLS Session Context Support
-- =============================================================================
-- Backward-compatible additive migration:
-- Adds `app_is_superadmin()` checking the explicit verified session variable
-- `app.is_superadmin`, and updates `app_rls_bypass_enabled()` so every existing
-- RLS policy grants verified GLOBAL SUPERADMIN full access without weakening
-- customer, pharmacist, partner, rider, or SYSTEM_ADMIN isolation.

CREATE OR REPLACE FUNCTION app_is_superadmin()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN COALESCE(current_setting('app.is_superadmin', true), 'false') = 'true';
END;
$$ LANGUAGE plpgsql STABLE;

CREATE OR REPLACE FUNCTION app_rls_bypass_enabled()
RETURNS BOOLEAN AS $$
BEGIN
  RETURN COALESCE(current_setting('app.bypass_rls', true), 'false') = 'true'
      OR app_is_superadmin();
END;
$$ LANGUAGE plpgsql STABLE;
