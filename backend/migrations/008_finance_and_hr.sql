-- =============================================================================
-- Migration 008: Finance & Accounting (Double-Entry) + HR & Payroll
-- Modules: P (Finance & Accounting), Q (HR & Payroll)
-- =============================================================================

CREATE TABLE chart_of_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_code VARCHAR(32) NOT NULL UNIQUE,
  account_name VARCHAR(200) NOT NULL,
  account_type VARCHAR(32) NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
  normal_balance VARCHAR(16) NOT NULL CHECK (normal_balance IN ('DEBIT', 'CREDIT')),
  parent_account_id UUID REFERENCES chart_of_accounts(id),
  is_system_account BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE fiscal_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period_code VARCHAR(32) NOT NULL UNIQUE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED', 'LOCKED')),
  closed_by UUID REFERENCES users(id),
  closed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date)
);

CREATE TABLE journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_number VARCHAR(64) NOT NULL UNIQUE,
  fiscal_period_id UUID NOT NULL REFERENCES fiscal_periods(id),
  entry_date DATE NOT NULL,
  description TEXT NOT NULL,
  source_event_type VARCHAR(80),
  source_reference_id VARCHAR(120),
  idempotency_key VARCHAR(160) UNIQUE,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
  reversed_by_journal_id UUID REFERENCES journal_entries(id),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  created_by UUID REFERENCES users(id),
  posted_by UUID REFERENCES users(id),
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_journal_entries_period_status ON journal_entries(fiscal_period_id, status, entry_date);

CREATE TABLE journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  line_number INTEGER NOT NULL CHECK (line_number > 0),
  account_id UUID NOT NULL REFERENCES chart_of_accounts(id),
  organization_id UUID REFERENCES organizations(id),
  location_id UUID REFERENCES locations(id),
  debit_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (debit_amount >= 0),
  credit_amount NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (credit_amount >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  description VARCHAR(300),
  CHECK ((debit_amount > 0 AND credit_amount = 0) OR (credit_amount > 0 AND debit_amount = 0)),
  UNIQUE (journal_entry_id, line_number)
);

CREATE INDEX idx_journal_lines_account ON journal_lines(account_id);

-- Prevent mutation of POSTED or REVERSED journals and their lines
CREATE OR REPLACE FUNCTION prevent_posted_journal_mutation()
RETURNS TRIGGER AS $$
DECLARE
  j_status VARCHAR(24);
BEGIN
  IF TG_TABLE_NAME = 'journal_entries' THEN
    IF OLD.status IN ('POSTED', 'REVERSED') AND (TG_OP = 'DELETE' OR NEW.status <> 'REVERSED' OR NEW.description <> OLD.description) THEN
      RAISE EXCEPTION 'Posted journal entries are immutable; use a reversal entry instead' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  ELSE
    SELECT status INTO j_status FROM journal_entries WHERE id = COALESCE(OLD.journal_entry_id, NEW.journal_entry_id);
    IF j_status IN ('POSTED', 'REVERSED') THEN
      RAISE EXCEPTION 'Lines of posted journal entries are immutable' USING ERRCODE = '42501';
    END IF;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_journal_entries_immutable
  BEFORE UPDATE OR DELETE ON journal_entries FOR EACH ROW EXECUTE FUNCTION prevent_posted_journal_mutation();

CREATE TRIGGER trg_journal_lines_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON journal_lines FOR EACH ROW EXECUTE FUNCTION prevent_posted_journal_mutation();

CREATE TABLE operational_expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  expense_number VARCHAR(64) NOT NULL UNIQUE,
  organization_id UUID NOT NULL REFERENCES organizations(id),
  location_id UUID REFERENCES locations(id),
  expense_account_id UUID NOT NULL REFERENCES chart_of_accounts(id),
  amount NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  expense_date DATE NOT NULL,
  description TEXT NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'APPROVED', 'POSTED', 'PAID')),
  journal_entry_id UUID REFERENCES journal_entries(id),
  created_by UUID REFERENCES users(id),
  approved_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Module Q: HR & Payroll
CREATE TABLE hr_departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE hr_positions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL REFERENCES hr_departments(id),
  code VARCHAR(64) NOT NULL UNIQUE,
  title VARCHAR(150) NOT NULL,
  base_salary_min NUMERIC(18, 2) DEFAULT 0,
  base_salary_max NUMERIC(18, 2) DEFAULT 0
);

CREATE TABLE hr_employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE REFERENCES users(id),
  employee_code VARCHAR(64) NOT NULL UNIQUE,
  organization_id UUID NOT NULL REFERENCES organizations(id),
  location_id UUID REFERENCES locations(id),
  department_id UUID REFERENCES hr_departments(id),
  position_id UUID REFERENCES hr_positions(id),
  full_name VARCHAR(200) NOT NULL,
  employment_status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE' CHECK (employment_status IN ('PROBATION', 'ACTIVE', 'ON_LEAVE', 'TERMINATED', 'RESIGNED')),
  hire_date DATE NOT NULL,
  base_salary NUMERIC(18, 2) NOT NULL CHECK (base_salary >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE hr_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id UUID NOT NULL REFERENCES locations(id),
  name VARCHAR(100) NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE hr_rosters (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  shift_id UUID NOT NULL REFERENCES hr_shifts(id),
  roster_date DATE NOT NULL,
  UNIQUE (employee_id, roster_date)
);

CREATE TABLE hr_attendance_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  check_in_at TIMESTAMPTZ,
  check_out_at TIMESTAMPTZ,
  status VARCHAR(32) NOT NULL DEFAULT 'PRESENT' CHECK (status IN ('PRESENT', 'LATE', 'ABSENT', 'HALF_DAY', 'ON_LEAVE')),
  correction_reason TEXT,
  corrected_by UUID REFERENCES users(id),
  UNIQUE (employee_id, attendance_date)
);

CREATE TABLE hr_leave_types (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  annual_allowance_days INTEGER NOT NULL DEFAULT 0 CHECK (annual_allowance_days >= 0),
  is_paid BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE hr_leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES hr_employees(id) ON DELETE CASCADE,
  leave_type_id UUID NOT NULL REFERENCES hr_leave_types(id),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  days_count NUMERIC(5, 2) NOT NULL CHECK (days_count > 0),
  reason TEXT,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date)
);

CREATE TABLE hr_payroll_components (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(150) NOT NULL,
  component_type VARCHAR(24) NOT NULL CHECK (component_type IN ('EARNING', 'DEDUCTION')),
  calculation_mode VARCHAR(24) NOT NULL CHECK (calculation_mode IN ('FIXED', 'PCT_OF_BASE')),
  default_value NUMERIC(18, 4) NOT NULL DEFAULT 0 CHECK (default_value >= 0),
  is_statutory_configurable BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE hr_payroll_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_number VARCHAR(64) NOT NULL UNIQUE,
  organization_id UUID NOT NULL REFERENCES organizations(id),
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'CALCULATED', 'APPROVED', 'POSTED', 'PAID')),
  total_gross NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_deductions NUMERIC(18, 2) NOT NULL DEFAULT 0,
  total_net NUMERIC(18, 2) NOT NULL DEFAULT 0,
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  journal_entry_id UUID REFERENCES journal_entries(id),
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE hr_payslips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payroll_run_id UUID NOT NULL REFERENCES hr_payroll_runs(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES hr_employees(id),
  gross_pay NUMERIC(18, 2) NOT NULL CHECK (gross_pay >= 0),
  total_deductions NUMERIC(18, 2) NOT NULL DEFAULT 0 CHECK (total_deductions >= 0),
  net_pay NUMERIC(18, 2) NOT NULL CHECK (net_pay >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'BDT',
  breakdown JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (payroll_run_id, employee_id)
);
