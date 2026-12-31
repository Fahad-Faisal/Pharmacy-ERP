-- =============================================================================
-- Migration 041: Finance & HR Phase 2 Soft-Delete / Cancel Support
-- Domain: finance-hr (040-049)
-- =============================================================================

ALTER TABLE operational_expenses
  DROP CONSTRAINT IF EXISTS operational_expenses_status_check;

ALTER TABLE operational_expenses
  ADD CONSTRAINT operational_expenses_status_check
  CHECK (status IN ('DRAFT', 'APPROVED', 'POSTED', 'PAID', 'CANCELLED'));

ALTER TABLE hr_positions
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE hr_rosters
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
