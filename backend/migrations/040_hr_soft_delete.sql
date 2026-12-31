-- =============================================================================
-- Migration 040: HR Soft-Delete Support (hr_departments, hr_leave_types)
-- Domain: finance-hr (040-049)
-- =============================================================================

ALTER TABLE hr_departments
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE hr_leave_types
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
