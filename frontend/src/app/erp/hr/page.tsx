'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MetricCard } from '@/components/data-display/metric-card';
import { EntitySelect } from '@/components/forms/entity-select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/feedback/empty-state';
import { Dialog } from '@/components/ui/dialog';
import { Drawer } from '@/components/ui/drawer';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { formatPoishaAsBdt, isValidDecimalString, parseBdtToPoisha } from '@/lib/formatting/money';
import { useUiStore } from '@/lib/store/ui-store';
import { apiRequest } from '@/lib/api/client';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { formatDate } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';
import {
  HrAttendancePanel,
  HrWorkforceSetupPanel,
} from '@/features/finance-hr/hr-workforce-panel';
import { slicePaginated } from '@/features/finance-hr/table-utils';

interface PayslipRecord {
  id: string;
  employeeName?: string;
  employeeCode?: string;
  periodStart?: string;
  periodEnd?: string;
  grossPay?: string;
  totalDeductions?: string;
  netPay?: string;
  netAmount?: string;
  breakdown?: Array<{ code: string; type: string; amount: string }>;
}

interface EmployeeRow {
  id: string;
  employeeCode: string;
  fullName: string;
  departmentId?: string | null;
  departmentName?: string | null;
  employmentStatus: string;
  hireDate: string;
  baseSalary: string;
}

interface DepartmentRow {
  id: string;
  organizationId: string;
  code: string;
  name: string;
  isActive?: boolean;
}

interface LeaveTypeRow {
  id: string;
  code: string;
  name: string;
  annualAllowanceDays: number;
  isPaid: boolean;
  isActive?: boolean;
}

interface PayrollComponentRow {
  id: string;
  code: string;
  name: string;
  componentType: 'EARNING' | 'DEDUCTION';
  calculationMode: 'FIXED' | 'PCT_OF_BASE';
  defaultValue: string;
  isStatutoryConfigurable?: boolean;
  isActive?: boolean;
}

interface LeaveRequestRow {
  id: string;
  employeeName?: string;
  leaveTypeName?: string;
  startDate: string;
  endDate: string;
  daysCount: string;
  status: string;
}

interface PayrollRunRow {
  id: string;
  runNumber: string;
  periodStart: string;
  periodEnd: string;
  totalGross?: string;
  totalDeductions?: string;
  totalNet: string;
  status: string;
}

interface PayrollRunDetail extends PayrollRunRow {
  payslips: PayslipRecord[];
}

function ErpHrContent() {
  const { activeScope, hasPermission } = useAuth();
  const hideAmounts = useUiStore((s) => s.hideAmounts);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('payslips');

  // Create Employee
  const [newEmpOrgId, setNewEmpOrgId] = React.useState('');
  const [newEmpCode, setNewEmpCode] = React.useState('');
  const [newEmpName, setNewEmpName] = React.useState('');
  const [newEmpHireDate, setNewEmpHireDate] = React.useState('');
  const [newEmpSalary, setNewEmpSalary] = React.useState('');

  // Create Department
  const [newDeptOrgId, setNewDeptOrgId] = React.useState('');
  const [newDeptCode, setNewDeptCode] = React.useState('');
  const [newDeptName, setNewDeptName] = React.useState('');

  // Create Leave Type
  const [newLtCode, setNewLtCode] = React.useState('');
  const [newLtName, setNewLtName] = React.useState('');
  const [newLtDays, setNewLtDays] = React.useState('14');

  // Submit Leave Request
  const [lrEmpId, setLrEmpId] = React.useState('');
  const [lrTypeId, setLrTypeId] = React.useState('');
  const [lrStart, setLrStart] = React.useState('');
  const [lrEnd, setLrEnd] = React.useState('');
  const [lrDays, setLrDays] = React.useState('1');
  const [lrReason, setLrReason] = React.useState('');
  const [rejectLeaveRow, setRejectLeaveRow] = React.useState<LeaveRequestRow | null>(null);

  // Create Payroll Component
  const [newCompCode, setNewCompCode] = React.useState('');
  const [newCompName, setNewCompName] = React.useState('');
  const [newCompType, setNewCompType] = React.useState<'EARNING' | 'DEDUCTION'>('EARNING');
  const [newCompMode, setNewCompMode] = React.useState<'FIXED' | 'PCT_OF_BASE'>('PCT_OF_BASE');
  const [newCompVal, setNewCompVal] = React.useState('10.0000');

  // Payroll run / approve / detail / mark-paid
  const [orgId, setOrgId] = React.useState('');
  const [periodStart, setPeriodStart] = React.useState('');
  const [periodEnd, setPeriodEnd] = React.useState('');
  const [approveRunId, setApproveRunId] = React.useState<string | null>(null);
  const [markPaidRunId, setMarkPaidRunId] = React.useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = React.useState<string | null>(null);

  // Edit / Deactivate Employee
  const [editingEmp, setEditingEmp] = React.useState<EmployeeRow | null>(null);
  const [empFullName, setEmpFullName] = React.useState('');
  const [empBaseSalary, setEmpBaseSalary] = React.useState('');
  const [empStatus, setEmpStatus] = React.useState('ACTIVE');
  const [deactivatingEmp, setDeactivatingEmp] = React.useState<EmployeeRow | null>(null);

  // Edit / Deactivate Department
  const [editingDept, setEditingDept] = React.useState<DepartmentRow | null>(null);
  const [deptCode, setDeptCode] = React.useState('');
  const [deptName, setDeptName] = React.useState('');
  const [deptIsActive, setDeptIsActive] = React.useState('true');
  const [deactivatingDept, setDeactivatingDept] = React.useState<DepartmentRow | null>(null);

  // Edit / Deactivate Leave Type
  const [editingLeaveType, setEditingLeaveType] = React.useState<LeaveTypeRow | null>(null);
  const [ltName, setLtName] = React.useState('');
  const [ltDays, setLtDays] = React.useState('0');
  const [ltIsPaid, setLtIsPaid] = React.useState('true');
  const [ltIsActive, setLtIsActive] = React.useState('true');
  const [deactivatingLeaveType, setDeactivatingLeaveType] = React.useState<LeaveTypeRow | null>(null);

  // Edit / Deactivate Payroll Component
  const [editingComp, setEditingComp] = React.useState<PayrollComponentRow | null>(null);
  const [compName, setCompName] = React.useState('');
  const [compType, setCompType] = React.useState<'EARNING' | 'DEDUCTION'>('EARNING');
  const [compMode, setCompMode] = React.useState<'FIXED' | 'PCT_OF_BASE'>('FIXED');
  const [compValue, setCompValue] = React.useState('0.00');
  const [compIsActive, setCompIsActive] = React.useState('true');
  const [deactivatingComp, setDeactivatingComp] = React.useState<PayrollComponentRow | null>(null);
  const [printablePayslip, setPrintablePayslip] = React.useState<PayslipRecord | null>(null);

  const empPag = usePaginated({ initialLimit: 10 });
  const leavePag = usePaginated({ initialLimit: 10 });
  const runPag = usePaginated({ initialLimit: 10 });

  const canHrManage = hasPermission(CAPABILITIES.HR_MANAGE);
  const canLeaveRequest = hasPermission(CAPABILITIES.HR_LEAVE_REQUEST);
  const canPayrollManage = hasPermission(CAPABILITIES.HR_PAYROLL_MANAGE);
  const canPayrollApprove = hasPermission(CAPABILITIES.HR_PAYROLL_APPROVE);

  const payslipsQuery = useQuery({
    queryKey: queryKeys.hr.myPayslips(),
    queryFn: () => apiRequest<PayslipRecord[]>('/hr/me/payslips'),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: hasPermission(CAPABILITIES.HR_PAYSLIPS_SELF),
  });

  const employeesQuery = useQuery({
    queryKey: ['hr', 'employees', activeScope] as const,
    queryFn: () => apiRequest<EmployeeRow[]>('/hr/employees', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canHrManage,
  });

  const departmentsQuery = useQuery({
    queryKey: ['hr', 'departments', activeScope] as const,
    queryFn: () => apiRequest<DepartmentRow[]>('/hr/departments', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canHrManage,
  });

  const leaveTypesQuery = useQuery({
    queryKey: ['hr', 'leave-types', activeScope] as const,
    queryFn: () => apiRequest<LeaveTypeRow[]>('/hr/leave-types', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canHrManage,
  });

  const payrollComponentsQuery = useQuery({
    queryKey: ['hr', 'payroll-components', activeScope] as const,
    queryFn: () =>
      apiRequest<PayrollComponentRow[]>('/hr/payroll/components', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canPayrollManage,
  });

  const leavesQuery = useQuery({
    queryKey: ['hr', 'leave-requests', activeScope] as const,
    queryFn: () => apiRequest<LeaveRequestRow[]>('/hr/leave-requests', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canHrManage,
  });

  const runsQuery = useQuery({
    queryKey: ['hr', 'payroll-runs', activeScope] as const,
    queryFn: () => apiRequest<PayrollRunRow[]>('/hr/payroll/runs', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canPayrollManage,
  });

  const runDetailQuery = useQuery({
    queryKey: ['hr', 'payroll-runs', 'detail', selectedRunId] as const,
    queryFn: () =>
      apiRequest<PayrollRunDetail>(`/hr/payroll/runs/${selectedRunId}`, { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: Boolean(selectedRunId) && canPayrollManage,
  });

  // Create mutations
  const createEmpMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hr/employees', {
        method: 'POST',
        body: {
          organizationId: newEmpOrgId.trim(),
          employeeCode: newEmpCode.trim(),
          fullName: newEmpName.trim(),
          hireDate: newEmpHireDate,
          baseSalary: newEmpSalary.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setNewEmpCode('');
      setNewEmpName('');
      setNewEmpSalary('');
      void queryClient.invalidateQueries({ queryKey: ['hr', 'employees'] });
      toast({ variant: 'success', title: 'Employee profile created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create employee failed', description: e instanceof Error ? e.message : '' }),
  });

  const createDeptMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hr/departments', {
        method: 'POST',
        body: {
          organizationId: newDeptOrgId.trim(),
          code: newDeptCode.trim(),
          name: newDeptName.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setNewDeptCode('');
      setNewDeptName('');
      void queryClient.invalidateQueries({ queryKey: ['hr', 'departments'] });
      toast({ variant: 'success', title: 'Department created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create department failed', description: e instanceof Error ? e.message : '' }),
  });

  const createLeaveTypeMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hr/leave-types', {
        method: 'POST',
        body: {
          code: newLtCode.trim(),
          name: newLtName.trim(),
          annualAllowanceDays: Number(newLtDays),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setNewLtCode('');
      setNewLtName('');
      void queryClient.invalidateQueries({ queryKey: ['hr', 'leave-types'] });
      toast({ variant: 'success', title: 'Leave type created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create leave type failed', description: e instanceof Error ? e.message : '' }),
  });

  const submitLeaveMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hr/leave-requests', {
        method: 'POST',
        body: {
          employeeId: lrEmpId.trim(),
          leaveTypeId: lrTypeId.trim(),
          startDate: lrStart,
          endDate: lrEnd,
          daysCount: lrDays.trim(),
          reason: lrReason.trim() || undefined,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setLrReason('');
      void queryClient.invalidateQueries({ queryKey: ['hr', 'leave-requests'] });
      toast({ variant: 'success', title: 'Leave request submitted' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Leave request failed', description: e instanceof Error ? e.message : '' }),
  });

  const createCompMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hr/payroll/components', {
        method: 'POST',
        body: {
          code: newCompCode.trim(),
          name: newCompName.trim(),
          componentType: newCompType,
          calculationMode: newCompMode,
          defaultValue: newCompVal.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setNewCompCode('');
      setNewCompName('');
      void queryClient.invalidateQueries({ queryKey: ['hr', 'payroll-components'] });
      toast({ variant: 'success', title: 'Payroll component configured' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create component failed', description: e instanceof Error ? e.message : '' }),
  });

  // Leave decisions
  const approveLeaveMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/leave-requests/${id}/approve`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr', 'leave-requests'] });
      toast({ variant: 'success', title: 'Leave request approved' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Approval failed', description: e instanceof Error ? e.message : '' }),
  });

  const rejectLeaveMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiRequest(`/hr/leave-requests/${id}/reject`, {
        method: 'POST',
        body: { reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRejectLeaveRow(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'leave-requests'] });
      toast({ variant: 'success', title: 'Leave request rejected' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Rejection failed', description: e instanceof Error ? e.message : '' }),
  });

  const cancelLeaveMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/leave-requests/${id}/cancel`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr', 'leave-requests'] });
      toast({ variant: 'success', title: 'Leave request cancelled' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Cancel failed', description: e instanceof Error ? e.message : '' }),
  });

  // Payroll runs
  const runPayrollMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hr/payroll/runs', {
        method: 'POST',
        body: { organizationId: orgId.trim(), periodStart, periodEnd },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr', 'payroll-runs'] });
      toast({ variant: 'success', title: 'Draft payroll run generated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Payroll run failed', description: e instanceof Error ? e.message : '' }),
  });

  const approvePayrollMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/payroll/runs/${id}/approve`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      setApproveRunId(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'payroll-runs'] });
      toast({ variant: 'success', title: 'Payroll run approved by backend' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Approval failed', description: e instanceof Error ? e.message : '' }),
  });

  const markPaidPayrollMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/payroll/runs/${id}/mark-paid`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      setMarkPaidRunId(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'payroll-runs'] });
      toast({ variant: 'success', title: 'Payroll run marked PAID' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Mark paid failed', description: e instanceof Error ? e.message : '' }),
  });

  // Employee edit / deactivate
  const updateEmpMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/employees/${id}`, {
        method: 'PATCH',
        body: {
          fullName: empFullName.trim(),
          baseSalary: empBaseSalary.trim(),
          employmentStatus: empStatus,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setEditingEmp(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'employees'] });
      toast({ variant: 'success', title: 'Employee updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateEmpMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/employees/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setDeactivatingEmp(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'employees'] });
      toast({ variant: 'success', title: 'Employee deactivated (TERMINATED)' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Deactivation failed', description: e instanceof Error ? e.message : '' }),
  });

  // Department edit / deactivate
  const updateDeptMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/departments/${id}`, {
        method: 'PATCH',
        body: { code: deptCode.trim(), name: deptName.trim(), isActive: deptIsActive === 'true' },
        scope: activeScope,
      }),
    onSuccess: () => {
      setEditingDept(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'departments'] });
      toast({ variant: 'success', title: 'Department updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateDeptMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/departments/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setDeactivatingDept(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'departments'] });
      toast({ variant: 'success', title: 'Department deactivated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Deactivation blocked', description: e instanceof Error ? e.message : '' }),
  });

  // Leave Type edit / deactivate
  const updateLeaveTypeMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/leave-types/${id}`, {
        method: 'PATCH',
        body: {
          name: ltName.trim(),
          annualAllowanceDays: Number(ltDays),
          isPaid: ltIsPaid === 'true',
          isActive: ltIsActive === 'true',
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setEditingLeaveType(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'leave-types'] });
      toast({ variant: 'success', title: 'Leave type updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateLeaveTypeMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/leave-types/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setDeactivatingLeaveType(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'leave-types'] });
      toast({ variant: 'success', title: 'Leave type deactivated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Deactivation blocked', description: e instanceof Error ? e.message : '' }),
  });

  // Payroll Component edit / deactivate
  const updateCompMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/payroll/components/${id}`, {
        method: 'PATCH',
        body: {
          name: compName.trim(),
          componentType: compType,
          calculationMode: compMode,
          defaultValue: compValue.trim(),
          isActive: compIsActive === 'true',
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setEditingComp(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'payroll-components'] });
      toast({ variant: 'success', title: 'Payroll component updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateCompMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/payroll/components/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setDeactivatingComp(null);
      void queryClient.invalidateQueries({ queryKey: ['hr', 'payroll-components'] });
      toast({ variant: 'success', title: 'Payroll component deactivated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Deactivation failed', description: e instanceof Error ? e.message : '' }),
  });

  const payslips = Array.isArray(payslipsQuery.data?.data) ? payslipsQuery.data.data : [];
  const employees = Array.isArray(employeesQuery.data?.data) ? employeesQuery.data.data : [];
  const departments = Array.isArray(departmentsQuery.data?.data) ? departmentsQuery.data.data : [];
  const leaveTypes = Array.isArray(leaveTypesQuery.data?.data) ? leaveTypesQuery.data.data : [];
  const payrollComponents = Array.isArray(payrollComponentsQuery.data?.data)
    ? payrollComponentsQuery.data.data
    : [];
  const leaves = Array.isArray(leavesQuery.data?.data) ? leavesQuery.data.data : [];
  const runs = Array.isArray(runsQuery.data?.data) ? runsQuery.data.data : [];
  const runDetail = runDetailQuery.data?.data;

  const filteredEmps = employees.filter((e) => {
    if (empPag.status && e.employmentStatus !== empPag.status) return false;
    const q = empPag.search.trim().toLowerCase();
    if (!q) return true;
    return (
      e.employeeCode.toLowerCase().includes(q) ||
      e.fullName.toLowerCase().includes(q) ||
      (e.departmentName ?? '').toLowerCase().includes(q)
    );
  });
  const empSlice = slicePaginated(filteredEmps, empPag.page, empPag.limit);

  const filteredLeaves = leaves.filter((l) => {
    if (leavePag.status && l.status !== leavePag.status) return false;
    const q = leavePag.search.trim().toLowerCase();
    if (!q) return true;
    return (
      (l.employeeName ?? '').toLowerCase().includes(q) ||
      (l.leaveTypeName ?? '').toLowerCase().includes(q)
    );
  });
  const leaveSlice = slicePaginated(filteredLeaves, leavePag.page, leavePag.limit);

  const filteredRuns = runs.filter((r) => {
    if (runPag.status && r.status !== runPag.status) return false;
    const q = runPag.search.trim().toLowerCase();
    if (!q) return true;
    return r.runNumber.toLowerCase().includes(q);
  });
  const runSlice = slicePaginated(filteredRuns, runPag.page, runPag.limit);

  const empCols: DataTableColumn<EmployeeRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.employeeCode}</span> },
    { id: 'name', header: 'Employee', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.fullName}</span> },
    { id: 'dept', header: 'Department', accessor: (r) => r.departmentName || '—' },
    { id: 'sal', header: 'Base Salary (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.baseSalary} className="tabular-nums" /> },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge variant={r.employmentStatus === 'ACTIVE' ? 'positive' : 'neutral'}>
          {r.employmentStatus}
        </Badge>
      ),
    },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditingEmp(r);
              setEmpFullName(r.fullName);
              setEmpBaseSalary(r.baseSalary);
              setEmpStatus(r.employmentStatus);
            }}
          >
            Edit
          </Button>
          {r.employmentStatus !== 'TERMINATED' && r.employmentStatus !== 'RESIGNED' ? (
            <Button variant="danger" size="sm" onClick={() => setDeactivatingEmp(r)}>
              Deactivate
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const deptCols: DataTableColumn<DepartmentRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Department', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge variant={r.isActive === false ? 'neutral' : 'positive'}>
          {r.isActive === false ? 'INACTIVE' : 'ACTIVE'}
        </Badge>
      ),
    },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditingDept(r);
              setDeptCode(r.code);
              setDeptName(r.name);
              setDeptIsActive(r.isActive === false ? 'false' : 'true');
            }}
          >
            Edit
          </Button>
          {r.isActive !== false ? (
            <Button variant="danger" size="sm" onClick={() => setDeactivatingDept(r)}>
              Deactivate
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const leaveTypeCols: DataTableColumn<LeaveTypeRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Leave Type', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'days', header: 'Annual Days', align: 'right', accessor: (r) => <span className="tabular-nums">{r.annualAllowanceDays}</span> },
    { id: 'paid', header: 'Paid', accessor: (r) => <Badge variant={r.isPaid ? 'positive' : 'neutral'}>{r.isPaid ? 'PAID' : 'UNPAID'}</Badge> },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge variant={r.isActive === false ? 'neutral' : 'positive'}>
          {r.isActive === false ? 'INACTIVE' : 'ACTIVE'}
        </Badge>
      ),
    },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditingLeaveType(r);
              setLtName(r.name);
              setLtDays(String(r.annualAllowanceDays));
              setLtIsPaid(r.isPaid ? 'true' : 'false');
              setLtIsActive(r.isActive === false ? 'false' : 'true');
            }}
          >
            Edit
          </Button>
          {r.isActive !== false ? (
            <Button variant="danger" size="sm" onClick={() => setDeactivatingLeaveType(r)}>
              Deactivate
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const compCols: DataTableColumn<PayrollComponentRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Component', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'type', header: 'Type', accessor: (r) => <Badge variant={r.componentType === 'EARNING' ? 'positive' : 'warning'}>{r.componentType}</Badge> },
    { id: 'mode', header: 'Mode', accessor: (r) => <span className="text-xs">{r.calculationMode}</span> },
    { id: 'val', header: 'Default Value', align: 'right', accessor: (r) => <span className="tabular-nums font-mono text-xs">{r.defaultValue}</span> },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge variant={r.isActive === false ? 'neutral' : 'positive'}>
          {r.isActive === false ? 'INACTIVE' : 'ACTIVE'}
        </Badge>
      ),
    },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditingComp(r);
              setCompName(r.name);
              setCompType(r.componentType);
              setCompMode(r.calculationMode);
              setCompValue(r.defaultValue);
              setCompIsActive(r.isActive === false ? 'false' : 'true');
            }}
          >
            Edit
          </Button>
          {r.isActive !== false ? (
            <Button variant="danger" size="sm" onClick={() => setDeactivatingComp(r)}>
              Deactivate
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const leaveCols: DataTableColumn<LeaveRequestRow>[] = [
    { id: 'emp', header: 'Employee', accessor: (r) => r.employeeName || '—' },
    { id: 'type', header: 'Leave Type', accessor: (r) => r.leaveTypeName || '—' },
    { id: 'dates', header: 'Dates', accessor: (r) => <span className="tabular-nums">{formatDate(r.startDate)} → {formatDate(r.endDate)}</span> },
    { id: 'days', header: 'Days', align: 'right', accessor: (r) => <span className="tabular-nums font-semibold">{r.daysCount}</span> },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge
          variant={
            r.status === 'APPROVED'
              ? 'positive'
              : r.status === 'REJECTED'
                ? 'negative'
                : r.status === 'CANCELLED'
                  ? 'neutral'
                  : 'warning'
          }
        >
          {r.status}
        </Badge>
      ),
    },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) =>
        r.status === 'PENDING' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {canHrManage ? (
              <>
                <Button variant="primary" size="sm" onClick={() => approveLeaveMutation.mutate(r.id)}>
                  Approve
                </Button>
                <Button variant="danger" size="sm" onClick={() => setRejectLeaveRow(r)}>
                  Reject
                </Button>
              </>
            ) : null}
            {canLeaveRequest ? (
              <Button variant="outline" size="sm" onClick={() => cancelLeaveMutation.mutate(r.id)}>
                Cancel
              </Button>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const runCols: DataTableColumn<PayrollRunRow>[] = [
    { id: 'num', header: 'Run #', accessor: (r) => <span className="font-mono text-xs">{r.runNumber}</span> },
    { id: 'period', header: 'Period', accessor: (r) => <span className="tabular-nums">{formatDate(r.periodStart)} → {formatDate(r.periodEnd)}</span> },
    { id: 'net', header: 'Total Net (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.totalNet} className="tabular-nums font-semibold" /> },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge variant={r.status === 'PAID' || r.status === 'APPROVED' ? 'positive' : 'warning'}>
          {r.status}
        </Badge>
      ),
    },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setSelectedRunId(r.id)}>
            Payslips
          </Button>
          {canPayrollApprove && r.status === 'CALCULATED' ? (
            <Button variant="primary" size="sm" onClick={() => setApproveRunId(r.id)}>
              Approve
            </Button>
          ) : null}
          {canPayrollApprove && (r.status === 'APPROVED' || r.status === 'POSTED') ? (
            <Button variant="primary" size="sm" onClick={() => setMarkPaidRunId(r.id)}>
              Mark Paid
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const totalPayrollPoisha = runs.reduce(
    (acc, r) => acc + (isValidDecimalString(r.totalNet) ? parseBdtToPoisha(r.totalNet) : 0n),
    0n,
  );

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            HR &amp; Payroll
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Confidential employee, attendance, workforce scheduling &amp; payroll workspace.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary" className="tabular-nums">
            {runs.length} Payroll Runs
          </Badge>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print Payroll Summary
          </Button>
        </div>
      </div>

      {canPayrollManage || canHrManage ? (
        <div className="no-print grid grid-cols-1 gap-4 sm:grid-cols-3">
          {canHrManage ? (
            <MetricCard
              label="Active Staff"
              value={employees.length}
              helperText={`${leaves.filter((l) => l.status === 'PENDING').length} pending leaves`}
              tone="info"
              isLoading={employeesQuery.isLoading}
            />
          ) : null}
          {canPayrollManage ? (
            <MetricCard
              label="Total Payroll Runs Net"
              value={formatPoishaAsBdt(totalPayrollPoisha)}
              helperText={`${runs.length} payroll cycles`}
              tone="secondary"
              privacyMask
              isLoading={runsQuery.isLoading}
            />
          ) : null}
          <MetricCard
            label="My Payslips"
            value={payslips.length}
            helperText="SELF-scoped statements"
            tone="positive"
            isLoading={payslipsQuery.isLoading}
          />
        </div>
      ) : null}

      <div className="no-print">
        <Tabs
          activeTab={tab}
          onChange={setTab}
          items={[
            { id: 'payslips', label: 'My Payslips', badge: payslips.length },
            ...(canHrManage ? [{ id: 'employees', label: 'Employees', badge: employees.length }] : []),
            ...(canHrManage ? [{ id: 'departments', label: 'Departments', badge: departments.length }] : []),
            ...(canHrManage ? [{ id: 'leave-types', label: 'Leave Types', badge: leaveTypes.length }] : []),
            ...(canHrManage || canLeaveRequest ? [{ id: 'leaves', label: 'Leave Queue', badge: leaves.length }] : []),
            ...(canHrManage ? [{ id: 'attendance', label: 'Attendance' }] : []),
            ...(canHrManage ? [{ id: 'workforce', label: 'Positions / Shifts / Rosters' }] : []),
            ...(canPayrollManage ? [{ id: 'components', label: 'Payroll Components', badge: payrollComponents.length }] : []),
            ...(canPayrollManage ? [{ id: 'payroll', label: 'Payroll Runs', badge: runs.length }] : []),
          ]}
        />
      </div>

      {tab === 'payslips' ? (
        <Card className="print-sheet">
          <CardHeader>
            <CardTitle>My Payslips (SELF Scope)</CardTitle>
            <CardDescription className="font-mono">GET /api/v1/hr/me/payslips — zero browser caching.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {payslipsQuery.isLoading ? (
              <Skeleton className="h-20 w-full rounded-xl" />
            ) : payslips.length === 0 ? (
              <EmptyState title="No payslips available" description="Your approved payslips will appear here." />
            ) : (
              payslips.map((p) => (
                <div
                  key={p.id}
                  className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="tabular-nums font-semibold text-[var(--text-primary)]">
                        {formatDate(p.periodStart)} → {formatDate(p.periodEnd)}
                      </span>
                      <p className="mt-0.5 tabular-nums text-[11px] text-[var(--text-secondary)]">
                        Gross: <MoneyDisplay amount={p.grossPay || '0.00'} /> • Deductions:{' '}
                        <MoneyDisplay amount={p.totalDeductions || '0.00'} />
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <MoneyDisplay amount={p.netPay || p.netAmount || '0.00'} className="tabular-nums text-sm font-bold" />
                      <Button variant="outline" size="sm" className="no-print" onClick={() => setPrintablePayslip(p)}>
                        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                        Payslip
                      </Button>
                    </div>
                  </div>
                  {Array.isArray(p.breakdown) && p.breakdown.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 border-t border-[var(--border-subtle)] pt-2">
                      {p.breakdown.map((b, i) => (
                        <Badge key={`${b.code}-${i}`} variant={b.type === 'EARNING' ? 'positive' : 'warning'}>
                          {b.code}: {hideAmounts ? '•••' : `৳ ${b.amount}`}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </CardContent>
        </Card>
      ) : null}

      {tab === 'employees' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="print-sheet lg:col-span-2">
            <DataTable
              columns={empCols}
              rows={empSlice.pageRows}
              getRowId={(r) => r.id}
              isLoading={employeesQuery.isLoading}
              searchValue={empPag.search}
              onSearchChange={empPag.setSearch}
              searchPlaceholder="Search employee code, name, dept…"
              page={empSlice.safePage}
              totalPages={empSlice.totalPages}
              totalItems={empSlice.totalItems}
              onPageChange={empPag.setPage}
              toolbarExtra={
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Filter employee status"
                    value={empPag.status}
                    onChange={(e) => empPag.setStatus(e.target.value)}
                    options={[
                      { value: '', label: 'All Statuses' },
                      { value: 'ACTIVE', label: 'Active' },
                      { value: 'PROBATION', label: 'Probation' },
                      { value: 'ON_LEAVE', label: 'On Leave' },
                      { value: 'TERMINATED', label: 'Terminated' },
                    ]}
                    className="w-36"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={filteredEmps.length === 0}
                    onClick={() =>
                      downloadCsv(
                        'hr-employees.csv',
                        ['Code', 'Full Name', 'Department', 'Base Salary (BDT)', 'Status', 'Hire Date'],
                        filteredEmps.map((e) => [
                          e.employeeCode,
                          e.fullName,
                          e.departmentName ?? '',
                          e.baseSalary,
                          e.employmentStatus,
                          e.hireDate,
                        ]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    CSV
                  </Button>
                </div>
              }
              emptyTitle="No employees registered yet"
            />
          </div>
          <Card className="no-print h-fit lg:sticky lg:top-20">
            <CardHeader><CardTitle>Create Employee</CardTitle></CardHeader>
            <CardContent className="space-y-2.5">
              <FormField id="ce-org" label="Organization" required>
                <EntitySelect id="ce-org" endpoint="/organizations" value={newEmpOrgId} onChange={(val) => setNewEmpOrgId(val)} placeholder="Select organization…" />
              </FormField>
              <FormField id="ce-code" label="Employee Code" required><Input id="ce-code" className="font-mono" placeholder="EMP-001" value={newEmpCode} onChange={(e) => setNewEmpCode(e.target.value)} /></FormField>
              <FormField id="ce-name" label="Full Name" required><Input id="ce-name" value={newEmpName} onChange={(e) => setNewEmpName(e.target.value)} /></FormField>
              <FormField id="ce-hire" label="Hire Date" required><Input id="ce-hire" type="date" value={newEmpHireDate} onChange={(e) => setNewEmpHireDate(e.target.value)} /></FormField>
              <FormField id="ce-sal" label="Base Salary (BDT)" required><Input id="ce-sal" className="tabular-nums" placeholder="35000.00" value={newEmpSalary} onChange={(e) => setNewEmpSalary(e.target.value)} /></FormField>
              <Button variant="primary" className="w-full" disabled={!newEmpOrgId || !newEmpCode || !newEmpName || !newEmpHireDate || !newEmpSalary} onClick={() => createEmpMutation.mutate()} isLoading={createEmpMutation.isPending}>
                Create Employee
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === 'departments' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DataTable columns={deptCols} rows={departments} getRowId={(r) => r.id} isLoading={departmentsQuery.isLoading} emptyTitle="No departments configured yet" />
          </div>
          <Card className="no-print h-fit lg:sticky lg:top-20">
            <CardHeader><CardTitle>Create Department</CardTitle></CardHeader>
            <CardContent className="space-y-2.5">
              <FormField id="cd-org" label="Organization" required>
                <EntitySelect id="cd-org" endpoint="/organizations" value={newDeptOrgId} onChange={(val) => setNewDeptOrgId(val)} placeholder="Select organization…" />
              </FormField>
              <FormField id="cd-code" label="Code" required><Input id="cd-code" className="font-mono" placeholder="PHARMACY_OPS" value={newDeptCode} onChange={(e) => setNewDeptCode(e.target.value)} /></FormField>
              <FormField id="cd-name" label="Department Name" required><Input id="cd-name" value={newDeptName} onChange={(e) => setNewDeptName(e.target.value)} /></FormField>
              <Button variant="primary" className="w-full" disabled={!newDeptOrgId || !newDeptCode || !newDeptName} onClick={() => createDeptMutation.mutate()} isLoading={createDeptMutation.isPending}>
                Create Department
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === 'leave-types' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DataTable columns={leaveTypeCols} rows={leaveTypes} getRowId={(r) => r.id} isLoading={leaveTypesQuery.isLoading} emptyTitle="No leave types configured yet" />
          </div>
          <Card className="no-print h-fit lg:sticky lg:top-20">
            <CardHeader><CardTitle>Create Leave Type</CardTitle></CardHeader>
            <CardContent className="space-y-2.5">
              <FormField id="clt-code" label="Code" required><Input id="clt-code" className="font-mono" placeholder="CASUAL" value={newLtCode} onChange={(e) => setNewLtCode(e.target.value)} /></FormField>
              <FormField id="clt-name" label="Name" required><Input id="clt-name" placeholder="Casual Leave" value={newLtName} onChange={(e) => setNewLtName(e.target.value)} /></FormField>
              <FormField id="clt-days" label="Annual Allowance Days" required><Input id="clt-days" type="number" min={0} value={newLtDays} onChange={(e) => setNewLtDays(e.target.value)} /></FormField>
              <Button variant="primary" className="w-full" disabled={!newLtCode || !newLtName} onClick={() => createLeaveTypeMutation.mutate()} isLoading={createLeaveTypeMutation.isPending}>
                Create Leave Type
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === 'leaves' ? (
        <div className={canLeaveRequest ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canLeaveRequest ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={leaveCols}
              rows={leaveSlice.pageRows}
              getRowId={(r) => r.id}
              isLoading={leavesQuery.isLoading}
              searchValue={leavePag.search}
              onSearchChange={leavePag.setSearch}
              searchPlaceholder="Search employee or leave type…"
              page={leaveSlice.safePage}
              totalPages={leaveSlice.totalPages}
              totalItems={leaveSlice.totalItems}
              onPageChange={leavePag.setPage}
              toolbarExtra={
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Filter leave status"
                    value={leavePag.status}
                    onChange={(e) => leavePag.setStatus(e.target.value)}
                    options={[
                      { value: '', label: 'All Statuses' },
                      { value: 'PENDING', label: 'Pending' },
                      { value: 'APPROVED', label: 'Approved' },
                      { value: 'REJECTED', label: 'Rejected' },
                      { value: 'CANCELLED', label: 'Cancelled' },
                    ]}
                    className="w-36"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={filteredLeaves.length === 0}
                    onClick={() =>
                      downloadCsv(
                        'hr-leave-requests.csv',
                        ['Employee', 'Leave Type', 'Start Date', 'End Date', 'Days', 'Status'],
                        filteredLeaves.map((l) => [
                          l.employeeName ?? '',
                          l.leaveTypeName ?? '',
                          l.startDate,
                          l.endDate,
                          l.daysCount,
                          l.status,
                        ]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    CSV
                  </Button>
                </div>
              }
              emptyTitle="No leave requests submitted"
            />
          </div>
          {canLeaveRequest ? (
            <Card className="no-print h-fit lg:sticky lg:top-20">
              <CardHeader><CardTitle>Submit Leave Request</CardTitle></CardHeader>
              <CardContent className="space-y-2.5">
                <FormField id="lr-emp" label="Employee" required>
                  <EntitySelect
                    id="lr-emp"
                    endpoint="/hr/employees"
                    value={lrEmpId}
                    onChange={(val) => setLrEmpId(val)}
                    placeholder="Select employee…"
                    mapItem={(item: Record<string, unknown>) => ({
                      value: String(item.id ?? ''),
                      label: String(item.fullName ?? item.id ?? ''),
                      sublabel: String(item.employeeCode ?? ''),
                    })}
                  />
                </FormField>
                <FormField id="lr-type" label="Leave Type" required>
                  <EntitySelect
                    id="lr-type"
                    endpoint="/hr/leave-types"
                    value={lrTypeId}
                    onChange={(val) => setLrTypeId(val)}
                    placeholder="Select leave type…"
                  />
                </FormField>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id="lr-start" label="Start" required><Input id="lr-start" type="date" value={lrStart} onChange={(e) => setLrStart(e.target.value)} /></FormField>
                  <FormField id="lr-end" label="End" required><Input id="lr-end" type="date" value={lrEnd} onChange={(e) => setLrEnd(e.target.value)} /></FormField>
                </div>
                <FormField id="lr-days" label="Days Count" required><Input id="lr-days" className="tabular-nums" value={lrDays} onChange={(e) => setLrDays(e.target.value)} /></FormField>
                <FormField id="lr-reason" label="Reason"><Input id="lr-reason" value={lrReason} onChange={(e) => setLrReason(e.target.value)} /></FormField>
                <Button variant="primary" className="w-full" disabled={!lrEmpId || !lrTypeId || !lrStart || !lrEnd || !lrDays} onClick={() => submitLeaveMutation.mutate()} isLoading={submitLeaveMutation.isPending}>
                  Submit Leave Request
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'attendance' ? <HrAttendancePanel /> : null}
      {tab === 'workforce' ? <HrWorkforceSetupPanel /> : null}

      {tab === 'components' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DataTable columns={compCols} rows={payrollComponents} getRowId={(r) => r.id} isLoading={payrollComponentsQuery.isLoading} emptyTitle="No payroll components configured yet" />
          </div>
          <Card className="no-print h-fit lg:sticky lg:top-20">
            <CardHeader><CardTitle>Configure Payroll Component</CardTitle></CardHeader>
            <CardContent className="space-y-2.5">
              <FormField id="nc-code" label="Code" required><Input id="nc-code" className="font-mono" placeholder="MEDICAL_ALLOWANCE" value={newCompCode} onChange={(e) => setNewCompCode(e.target.value)} /></FormField>
              <FormField id="nc-name" label="Name" required><Input id="nc-name" placeholder="Medical Allowance" value={newCompName} onChange={(e) => setNewCompName(e.target.value)} /></FormField>
              <div className="grid grid-cols-2 gap-2">
                <FormField id="nc-type" label="Type">
                  <Select id="nc-type" value={newCompType} onChange={(e) => setNewCompType(e.target.value as 'EARNING' | 'DEDUCTION')} options={[{ value: 'EARNING', label: 'Earning' }, { value: 'DEDUCTION', label: 'Deduction' }]} />
                </FormField>
                <FormField id="nc-mode" label="Mode">
                  <Select id="nc-mode" value={newCompMode} onChange={(e) => setNewCompMode(e.target.value as 'FIXED' | 'PCT_OF_BASE')} options={[{ value: 'FIXED', label: 'Fixed BDT' }, { value: 'PCT_OF_BASE', label: '% of Base' }]} />
                </FormField>
              </div>
              <FormField id="nc-val" label="Default Value" required><Input id="nc-val" className="tabular-nums" value={newCompVal} onChange={(e) => setNewCompVal(e.target.value)} /></FormField>
              <Button variant="primary" className="w-full" disabled={!newCompCode || !newCompName || !newCompVal} onClick={() => createCompMutation.mutate()} isLoading={createCompMutation.isPending}>
                Create Component
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === 'payroll' ? (
        <div className={canPayrollManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={`print-sheet ${canPayrollManage ? 'lg:col-span-2' : ''}`}>
            <div className="hidden print:mb-4 print:block">
              <h2 className="text-lg font-bold">CareGrid Pharmacy ERP — Payroll Run Summary</h2>
              <p className="text-xs">
                Total Net Payroll: {hideAmounts ? '•••••' : formatPoishaAsBdt(totalPayrollPoisha)} ({runs.length} runs)
              </p>
            </div>
            <DataTable
              columns={runCols}
              rows={runSlice.pageRows}
              getRowId={(r) => r.id}
              isLoading={runsQuery.isLoading}
              searchValue={runPag.search}
              onSearchChange={runPag.setSearch}
              searchPlaceholder="Search payroll run #…"
              page={runSlice.safePage}
              totalPages={runSlice.totalPages}
              totalItems={runSlice.totalItems}
              onPageChange={runPag.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  disabled={filteredRuns.length === 0}
                  onClick={() =>
                    downloadCsv(
                      'hr-payroll-runs.csv',
                      ['Run #', 'Period Start', 'Period End', 'Total Net (BDT)', 'Status'],
                      filteredRuns.map((r) => [
                        r.runNumber,
                        r.periodStart,
                        r.periodEnd,
                        r.totalNet,
                        r.status,
                      ]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  CSV
                </Button>
              }
              emptyTitle="No payroll runs generated yet"
            />
          </div>
          {canPayrollManage ? (
            <Card className="no-print h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Generate Configurable Payroll Run</CardTitle>
                <CardDescription>
                  Uses configurable statutory/deduction components (Bangladesh tax/labor rules require
                  accountant configuration).
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="hr-org" label="Organization" required>
                  <EntitySelect id="hr-org" endpoint="/organizations" value={orgId} onChange={(val) => setOrgId(val)} placeholder="Select organization…" />
                </FormField>
                <FormField id="hr-start" label="Period Start" required>
                  <Input id="hr-start" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
                </FormField>
                <FormField id="hr-end" label="Period End" required>
                  <Input id="hr-end" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!orgId || !periodStart || !periodEnd}
                  onClick={() => runPayrollMutation.mutate()}
                  isLoading={runPayrollMutation.isPending}
                >
                  Create Payroll Run
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* Printable Payslip Dialog */}
      <Dialog
        open={Boolean(printablePayslip)}
        onClose={() => setPrintablePayslip(null)}
        title="Itemized Employee Payslip"
        description={
          printablePayslip
            ? `Pay Period: ${formatDate(printablePayslip.periodStart)} → ${formatDate(printablePayslip.periodEnd)}`
            : undefined
        }
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setPrintablePayslip(null)}>Close</Button>
            <Button variant="primary" size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              Print Payslip
            </Button>
          </>
        }
      >
        {printablePayslip ? (
          <div className="print-sheet space-y-3 text-xs">
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div>
                <p className="text-[11px] text-[var(--text-secondary)]">Gross Pay</p>
                <MoneyDisplay amount={printablePayslip.grossPay || '0.00'} className="font-semibold tabular-nums" />
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-secondary)]">Deductions</p>
                <MoneyDisplay amount={printablePayslip.totalDeductions || '0.00'} className="font-semibold tabular-nums" />
              </div>
              <div>
                <p className="text-[11px] text-[var(--text-secondary)]">Net Pay</p>
                <MoneyDisplay amount={printablePayslip.netPay || printablePayslip.netAmount || '0.00'} className="font-bold tabular-nums" />
              </div>
            </div>
            {Array.isArray(printablePayslip.breakdown) && printablePayslip.breakdown.length > 0 ? (
              <div className="space-y-1.5">
                <p className="font-semibold text-[var(--text-primary)]">Component Breakdown</p>
                {printablePayslip.breakdown.map((b, idx) => (
                  <div
                    key={`${b.code}-${idx}`}
                    className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-1.5"
                  >
                    <span className="font-mono">{b.code} ({b.type})</span>
                    <MoneyDisplay amount={b.amount} className="tabular-nums font-medium" />
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </Dialog>

      {/* Payroll Run Detail Drawer */}
      <Drawer
        open={Boolean(selectedRunId)}
        onClose={() => setSelectedRunId(null)}
        title={runDetail ? `Payroll Run ${runDetail.runNumber}` : 'Payroll Run Payslips'}
        side="right"
        className="w-full max-w-xl"
      >
        {runDetailQuery.isLoading ? (
          <Skeleton className="h-32 w-full rounded-xl" />
        ) : runDetail ? (
          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <p className="font-semibold">
                {formatDate(runDetail.periodStart)} → {formatDate(runDetail.periodEnd)}
              </p>
              <p className="mt-1 text-[var(--text-secondary)]">
                Status: <Badge variant={runDetail.status === 'PAID' || runDetail.status === 'APPROVED' ? 'positive' : 'warning'}>{runDetail.status}</Badge> • Net:{' '}
                <MoneyDisplay amount={runDetail.totalNet} className="font-bold tabular-nums" />
              </p>
            </div>
            {(runDetail.payslips ?? []).map((ps) => (
              <div
                key={ps.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
              >
                <div>
                  <p className="font-semibold text-[var(--text-primary)]">{ps.employeeName || 'Employee'}</p>
                  <p className="font-mono text-[11px] text-[var(--text-secondary)]">{ps.employeeCode || ''}</p>
                </div>
                <div className="text-right tabular-nums">
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Gross <MoneyDisplay amount={ps.grossPay || '0.00'} /> • Ded <MoneyDisplay amount={ps.totalDeductions || '0.00'} />
                  </p>
                  <p className="font-bold">
                    Net <MoneyDisplay amount={ps.netPay || '0.00'} />
                  </p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[var(--text-secondary)]">Unable to load payslips.</p>
        )}
      </Drawer>

      {/* Edit Employee Dialog */}
      <Dialog
        open={Boolean(editingEmp)}
        onClose={() => setEditingEmp(null)}
        title={`Edit Employee ${editingEmp?.employeeCode ?? ''}`}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setEditingEmp(null)}>Cancel</Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!empFullName.trim() || !empBaseSalary.trim() || updateEmpMutation.isPending}
              isLoading={updateEmpMutation.isPending}
              onClick={() => {
                if (editingEmp) updateEmpMutation.mutate(editingEmp.id);
              }}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="edit-emp-name" label="Full Name" required>
            <Input id="edit-emp-name" value={empFullName} onChange={(e) => setEmpFullName(e.target.value)} />
          </FormField>
          <FormField id="edit-emp-sal" label="Base Salary (BDT)" required>
            <Input id="edit-emp-sal" className="tabular-nums" value={empBaseSalary} onChange={(e) => setEmpBaseSalary(e.target.value)} />
          </FormField>
          <FormField id="edit-emp-status" label="Employment Status">
            <Select
              id="edit-emp-status"
              value={empStatus}
              onChange={(e) => setEmpStatus(e.target.value)}
              options={[
                { value: 'PROBATION', label: 'Probation' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'ON_LEAVE', label: 'On Leave' },
                { value: 'TERMINATED', label: 'Terminated' },
                { value: 'RESIGNED', label: 'Resigned' },
              ]}
            />
          </FormField>
        </div>
      </Dialog>

      {/* Edit Department Dialog */}
      <Dialog
        open={Boolean(editingDept)}
        onClose={() => setEditingDept(null)}
        title={`Edit Department ${editingDept?.code ?? ''}`}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setEditingDept(null)}>Cancel</Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!deptCode.trim() || !deptName.trim() || updateDeptMutation.isPending}
              isLoading={updateDeptMutation.isPending}
              onClick={() => {
                if (editingDept) updateDeptMutation.mutate(editingDept.id);
              }}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="edit-dept-code" label="Code" required>
            <Input id="edit-dept-code" className="font-mono" value={deptCode} onChange={(e) => setDeptCode(e.target.value)} />
          </FormField>
          <FormField id="edit-dept-name" label="Department Name" required>
            <Input id="edit-dept-name" value={deptName} onChange={(e) => setDeptName(e.target.value)} />
          </FormField>
          <FormField id="edit-dept-active" label="Status">
            <Select
              id="edit-dept-active"
              value={deptIsActive}
              onChange={(e) => setDeptIsActive(e.target.value)}
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ]}
            />
          </FormField>
        </div>
      </Dialog>

      {/* Edit Leave Type Dialog */}
      <Dialog
        open={Boolean(editingLeaveType)}
        onClose={() => setEditingLeaveType(null)}
        title={`Edit Leave Type ${editingLeaveType?.code ?? ''}`}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setEditingLeaveType(null)}>Cancel</Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!ltName.trim() || updateLeaveTypeMutation.isPending}
              isLoading={updateLeaveTypeMutation.isPending}
              onClick={() => {
                if (editingLeaveType) updateLeaveTypeMutation.mutate(editingLeaveType.id);
              }}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="edit-lt-name" label="Name" required>
            <Input id="edit-lt-name" value={ltName} onChange={(e) => setLtName(e.target.value)} />
          </FormField>
          <FormField id="edit-lt-days" label="Annual Allowance (Days)" required>
            <Input id="edit-lt-days" type="number" min={0} value={ltDays} onChange={(e) => setLtDays(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="edit-lt-paid" label="Paid Leave">
              <Select id="edit-lt-paid" value={ltIsPaid} onChange={(e) => setLtIsPaid(e.target.value)} options={[{ value: 'true', label: 'Paid' }, { value: 'false', label: 'Unpaid' }]} />
            </FormField>
            <FormField id="edit-lt-active" label="Status">
              <Select id="edit-lt-active" value={ltIsActive} onChange={(e) => setLtIsActive(e.target.value)} options={[{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }]} />
            </FormField>
          </div>
        </div>
      </Dialog>

      {/* Edit Payroll Component Dialog */}
      <Dialog
        open={Boolean(editingComp)}
        onClose={() => setEditingComp(null)}
        title={`Edit Payroll Component ${editingComp?.code ?? ''}`}
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setEditingComp(null)}>Cancel</Button>
            <Button
              variant="primary"
              size="sm"
              disabled={!compName.trim() || !compValue.trim() || updateCompMutation.isPending}
              isLoading={updateCompMutation.isPending}
              onClick={() => {
                if (editingComp) updateCompMutation.mutate(editingComp.id);
              }}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="edit-comp-name" label="Component Name" required>
            <Input id="edit-comp-name" value={compName} onChange={(e) => setCompName(e.target.value)} />
          </FormField>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="edit-comp-type" label="Type">
              <Select id="edit-comp-type" value={compType} onChange={(e) => setCompType(e.target.value as 'EARNING' | 'DEDUCTION')} options={[{ value: 'EARNING', label: 'Earning' }, { value: 'DEDUCTION', label: 'Deduction' }]} />
            </FormField>
            <FormField id="edit-comp-mode" label="Calculation Mode">
              <Select id="edit-comp-mode" value={compMode} onChange={(e) => setCompMode(e.target.value as 'FIXED' | 'PCT_OF_BASE')} options={[{ value: 'FIXED', label: 'Fixed BDT' }, { value: 'PCT_OF_BASE', label: '% of Base Salary' }]} />
            </FormField>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField id="edit-comp-val" label="Default Value" required>
              <Input id="edit-comp-val" className="tabular-nums" value={compValue} onChange={(e) => setCompValue(e.target.value)} />
            </FormField>
            <FormField id="edit-comp-active" label="Status">
              <Select id="edit-comp-active" value={compIsActive} onChange={(e) => setCompIsActive(e.target.value)} options={[{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }]} />
            </FormField>
          </div>
        </div>
      </Dialog>

      {/* Confirmation Dialogs */}
      <ConfirmationDialog
        open={Boolean(rejectLeaveRow)}
        onClose={() => setRejectLeaveRow(null)}
        title={`Reject Leave Request for ${rejectLeaveRow?.employeeName ?? ''}?`}
        description="Marks this pending leave request as REJECTED."
        confirmLabel="Reject Leave"
        destructive
        requireReason
        reasonLabel="Rejection reason"
        isSubmitting={rejectLeaveMutation.isPending}
        onConfirm={(reason) => {
          if (rejectLeaveRow) rejectLeaveMutation.mutate({ id: rejectLeaveRow.id, reason: reason || 'Rejected' });
        }}
      />

      <ConfirmationDialog
        open={Boolean(deactivatingEmp)}
        onClose={() => setDeactivatingEmp(null)}
        title={`Deactivate Employee ${deactivatingEmp?.fullName ?? ''}?`}
        description="Sets employment status to TERMINATED. Historical payslips and attendance remain preserved."
        confirmLabel="Deactivate Employee"
        destructive
        isSubmitting={deactivateEmpMutation.isPending}
        onConfirm={() => {
          if (deactivatingEmp) deactivateEmpMutation.mutate(deactivatingEmp.id);
        }}
      />

      <ConfirmationDialog
        open={Boolean(deactivatingDept)}
        onClose={() => setDeactivatingDept(null)}
        title={`Deactivate Department ${deactivatingDept?.name ?? ''}?`}
        description="Soft-deactivates this department. Blocked (409) if active employees are assigned."
        confirmLabel="Deactivate Department"
        destructive
        isSubmitting={deactivateDeptMutation.isPending}
        onConfirm={() => {
          if (deactivatingDept) deactivateDeptMutation.mutate(deactivatingDept.id);
        }}
      />

      <ConfirmationDialog
        open={Boolean(deactivatingLeaveType)}
        onClose={() => setDeactivatingLeaveType(null)}
        title={`Deactivate Leave Type ${deactivatingLeaveType?.name ?? ''}?`}
        description="Soft-deactivates this leave type. Blocked (409) if pending leave requests reference it."
        confirmLabel="Deactivate Leave Type"
        destructive
        isSubmitting={deactivateLeaveTypeMutation.isPending}
        onConfirm={() => {
          if (deactivatingLeaveType) deactivateLeaveTypeMutation.mutate(deactivatingLeaveType.id);
        }}
      />

      <ConfirmationDialog
        open={Boolean(deactivatingComp)}
        onClose={() => setDeactivatingComp(null)}
        title={`Deactivate Payroll Component ${deactivatingComp?.name ?? ''}?`}
        description="Soft-deactivates this payroll component so future payroll runs exclude it."
        confirmLabel="Deactivate Component"
        destructive
        isSubmitting={deactivateCompMutation.isPending}
        onConfirm={() => {
          if (deactivatingComp) deactivateCompMutation.mutate(deactivatingComp.id);
        }}
      />

      <ConfirmationDialog
        open={Boolean(approveRunId)}
        onClose={() => setApproveRunId(null)}
        title="Approve Payroll Run?"
        description="Approving finalizes employee payslips and triggers payroll accounting entries."
        confirmLabel="Confirm Payroll Approval"
        isSubmitting={approvePayrollMutation.isPending}
        onConfirm={() => {
          if (approveRunId) approvePayrollMutation.mutate(approveRunId);
        }}
      />

      <ConfirmationDialog
        open={Boolean(markPaidRunId)}
        onClose={() => setMarkPaidRunId(null)}
        title="Mark Payroll Run as PAID?"
        description="Records disbursement completion for this approved payroll cycle."
        confirmLabel="Mark Paid"
        isSubmitting={markPaidPayrollMutation.isPending}
        onConfirm={() => {
          if (markPaidRunId) markPaidPayrollMutation.mutate(markPaidRunId);
        }}
      />
    </div>
  );
}

export default function ErpHrPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          anyOf: [
            CAPABILITIES.HR_MANAGE,
            CAPABILITIES.HR_LEAVE_REQUEST,
            CAPABILITIES.HR_PAYROLL_MANAGE,
            CAPABILITIES.HR_PAYROLL_APPROVE,
            CAPABILITIES.HR_PAYSLIPS_SELF,
          ],
        },
        allowedScopes: ['SELF', 'ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="hr:manage OR hr:leave:request OR hr:payroll:* OR hr:payslips:self (no admin bypass)"
    >
      <ErpHrContent />
    </RouteGuard>
  );
}
