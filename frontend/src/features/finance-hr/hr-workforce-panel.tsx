'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { EntitySelect } from '@/components/forms/entity-select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { apiRequest } from '@/lib/api/client';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { formatDate, formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';
import { slicePaginated } from '@/features/finance-hr/table-utils';

interface AttendanceRow {
  id: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  attendanceDate: string;
  checkInAt?: string | null;
  checkOutAt?: string | null;
  status: string;
}

interface PositionRow {
  id: string;
  departmentId: string;
  departmentName: string;
  code: string;
  title: string;
  baseSalaryMin: string;
  baseSalaryMax: string;
  isActive: boolean;
}

interface ShiftRow {
  id: string;
  locationId: string;
  locationName: string;
  name: string;
  startTime: string;
  endTime: string;
  isActive: boolean;
}

interface RosterRow {
  id: string;
  employeeId: string;
  employeeName: string;
  shiftId: string;
  shiftName: string;
  rosterDate: string;
  isActive: boolean;
}

export function HrAttendancePanel() {
  const { activeScope } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [empId, setEmpId] = React.useState('');
  const [attDate, setAttDate] = React.useState('');
  const [attStatus, setAttStatus] = React.useState('PRESENT');
  const attPag = usePaginated({ initialLimit: 10 });

  const attendanceQuery = useQuery({
    queryKey: ['hr', 'attendance', activeScope] as const,
    queryFn: () => apiRequest<AttendanceRow[]>('/hr/attendance', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const recordMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hr/attendance', {
        method: 'POST',
        body: { employeeId: empId.trim(), attendanceDate: attDate, status: attStatus },
        scope: activeScope,
      }),
    onSuccess: () => {
      setEmpId('');
      void queryClient.invalidateQueries({ queryKey: ['hr', 'attendance'] });
      toast({ variant: 'success', title: 'Attendance check-in recorded' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const checkoutMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/hr/attendance/${id}/checkout`, {
        method: 'PATCH',
        body: {},
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr', 'attendance'] });
      toast({ variant: 'success', title: 'Check-out timestamp recorded' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Checkout failed', description: e instanceof Error ? e.message : '' }),
  });

  const rows = Array.isArray(attendanceQuery.data?.data) ? attendanceQuery.data.data : [];
  const filteredRows = rows.filter((r) => {
    if (attPag.status && r.status !== attPag.status) return false;
    const q = attPag.search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.employeeName.toLowerCase().includes(q) ||
      r.employeeCode.toLowerCase().includes(q)
    );
  });
  const attSlice = slicePaginated(filteredRows, attPag.page, attPag.limit);

  const cols: DataTableColumn<AttendanceRow>[] = [
    { id: 'emp', header: 'Employee', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.employeeName} ({r.employeeCode})</span> },
    { id: 'date', header: 'Date', accessor: (r) => <span className="tabular-nums">{formatDate(r.attendanceDate)}</span> },
    { id: 'in', header: 'Check-In', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.checkInAt)}</span> },
    { id: 'out', header: 'Check-Out', accessor: (r) => <span className="tabular-nums">{r.checkOutAt ? formatDateTime(r.checkOutAt) : '—'}</span> },
    { id: 'st', header: 'Status', accessor: (r) => <Badge variant={r.status === 'PRESENT' ? 'positive' : 'warning'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) =>
        !r.checkOutAt ? (
          <Button variant="outline" size="sm" onClick={() => checkoutMutation.mutate(r.id)}>
            Check Out
          </Button>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">Done</span>
        ),
    },
  ];

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <DataTable
          columns={cols}
          rows={attSlice.pageRows}
          getRowId={(r) => r.id}
          isLoading={attendanceQuery.isLoading}
          searchValue={attPag.search}
          onSearchChange={attPag.setSearch}
          searchPlaceholder="Search employee name or code…"
          page={attSlice.safePage}
          totalPages={attSlice.totalPages}
          totalItems={attSlice.totalItems}
          onPageChange={attPag.setPage}
          toolbarExtra={
            <Button
              variant="outline"
              size="sm"
              disabled={filteredRows.length === 0}
              onClick={() =>
                downloadCsv(
                  'hr-attendance.csv',
                  ['Employee Code', 'Employee Name', 'Date', 'Check-In', 'Check-Out', 'Status'],
                  filteredRows.map((r) => [
                    r.employeeCode,
                    r.employeeName,
                    r.attendanceDate,
                    r.checkInAt ?? '',
                    r.checkOutAt ?? '',
                    r.status,
                  ]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              CSV
            </Button>
          }
          emptyTitle="No attendance logs recorded"
        />
      </div>
      <Card className="h-fit lg:sticky lg:top-20">
        <CardHeader>
          <CardTitle>Record Attendance</CardTitle>
          <CardDescription>Logs daily check-in status for an employee.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <FormField id="att-emp" label="Employee" required>
            <EntitySelect
              id="att-emp"
              endpoint="/hr/employees"
              value={empId}
              onChange={(val) => setEmpId(val)}
              placeholder="Select employee…"
              mapItem={(item: Record<string, unknown>) => ({
                value: String(item.id ?? ''),
                label: String(item.fullName ?? item.id ?? ''),
                sublabel: String(item.employeeCode ?? ''),
              })}
            />
          </FormField>
          <FormField id="att-date" label="Attendance Date" required>
            <Input id="att-date" type="date" value={attDate} onChange={(e) => setAttDate(e.target.value)} />
          </FormField>
          <FormField id="att-status" label="Status" required>
            <Select
              id="att-status"
              value={attStatus}
              onChange={(e) => setAttStatus(e.target.value)}
              options={[
                { value: 'PRESENT', label: 'Present' },
                { value: 'LATE', label: 'Late' },
                { value: 'HALF_DAY', label: 'Half Day' },
                { value: 'ON_LEAVE', label: 'On Leave' },
                { value: 'ABSENT', label: 'Absent' },
              ]}
            />
          </FormField>
          <Button
            variant="primary"
            className="w-full"
            disabled={!empId.trim() || !attDate}
            onClick={() => recordMutation.mutate()}
            isLoading={recordMutation.isPending}
          >
            Record Attendance
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

export function HrWorkforceSetupPanel() {
  const { activeScope } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  // Position form
  const [posDeptId, setPosDeptId] = React.useState('');
  const [posCode, setPosCode] = React.useState('');
  const [posTitle, setPosTitle] = React.useState('');
  const [posMin, setPosMin] = React.useState('');
  const [posMax, setPosMax] = React.useState('');

  // Shift form
  const [shiftLocId, setShiftLocId] = React.useState('');
  const [shiftName, setShiftName] = React.useState('');
  const [shiftStart, setShiftStart] = React.useState('08:00:00');
  const [shiftEnd, setShiftEnd] = React.useState('16:00:00');

  // Roster form
  const [rosterEmpId, setRosterEmpId] = React.useState('');
  const [rosterShiftId, setRosterShiftId] = React.useState('');
  const [rosterDate, setRosterDate] = React.useState('');

  const positionsQuery = useQuery({
    queryKey: ['hr', 'positions', activeScope] as const,
    queryFn: () => apiRequest<PositionRow[]>('/hr/positions', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const shiftsQuery = useQuery({
    queryKey: ['hr', 'shifts', activeScope] as const,
    queryFn: () => apiRequest<ShiftRow[]>('/hr/shifts', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const rostersQuery = useQuery({
    queryKey: ['hr', 'rosters', activeScope] as const,
    queryFn: () => apiRequest<RosterRow[]>('/hr/rosters', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const createPosMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hr/positions', {
        method: 'POST',
        body: {
          departmentId: posDeptId.trim(),
          code: posCode.trim(),
          title: posTitle.trim(),
          baseSalaryMin: posMin.trim() || undefined,
          baseSalaryMax: posMax.trim() || undefined,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setPosCode('');
      setPosTitle('');
      void queryClient.invalidateQueries({ queryKey: ['hr', 'positions'] });
      toast({ variant: 'success', title: 'Position created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivatePosMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/hr/positions/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr', 'positions'] });
      toast({ variant: 'success', title: 'Position deactivated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Blocked', description: e instanceof Error ? e.message : '' }),
  });

  const createShiftMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hr/shifts', {
        method: 'POST',
        body: {
          locationId: shiftLocId.trim(),
          name: shiftName.trim(),
          startTime: shiftStart.trim(),
          endTime: shiftEnd.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setShiftName('');
      void queryClient.invalidateQueries({ queryKey: ['hr', 'shifts'] });
      toast({ variant: 'success', title: 'Shift created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateShiftMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/hr/shifts/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr', 'shifts'] });
      toast({ variant: 'success', title: 'Shift deactivated' });
    },
  });

  const createRosterMutation = useMutation({
    mutationFn: () =>
      apiRequest('/hr/rosters', {
        method: 'POST',
        body: {
          employeeId: rosterEmpId.trim(),
          shiftId: rosterShiftId.trim(),
          rosterDate,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRosterDate('');
      void queryClient.invalidateQueries({ queryKey: ['hr', 'rosters'] });
      toast({ variant: 'success', title: 'Roster assignment created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateRosterMutation = useMutation({
    mutationFn: (id: string) => apiRequest(`/hr/rosters/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr', 'rosters'] });
      toast({ variant: 'success', title: 'Roster deactivated' });
    },
  });

  const positions = Array.isArray(positionsQuery.data?.data) ? positionsQuery.data.data : [];
  const shifts = Array.isArray(shiftsQuery.data?.data) ? shiftsQuery.data.data : [];
  const rosters = Array.isArray(rostersQuery.data?.data) ? rostersQuery.data.data : [];

  const posCols: DataTableColumn<PositionRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'title', header: 'Title', accessor: (r) => <span className="font-semibold">{r.title}</span> },
    { id: 'dept', header: 'Department', accessor: (r) => r.departmentName },
    { id: 'band', header: 'Salary Band', accessor: (r) => <span className="tabular-nums text-xs"><MoneyDisplay amount={r.baseSalaryMin || '0'} /> – <MoneyDisplay amount={r.baseSalaryMax || '0'} /></span> },
    { id: 'st', header: 'Status', accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'neutral'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) =>
        r.isActive ? (
          <Button variant="danger" size="sm" onClick={() => deactivatePosMutation.mutate(r.id)}>Deactivate</Button>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const shiftCols: DataTableColumn<ShiftRow>[] = [
    { id: 'name', header: 'Shift', accessor: (r) => <span className="font-semibold">{r.name}</span> },
    { id: 'loc', header: 'Location', accessor: (r) => r.locationName },
    { id: 'time', header: 'Hours', accessor: (r) => <span className="tabular-nums font-mono text-xs">{r.startTime} → {r.endTime}</span> },
    { id: 'st', header: 'Status', accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'neutral'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) =>
        r.isActive ? (
          <Button variant="danger" size="sm" onClick={() => deactivateShiftMutation.mutate(r.id)}>Deactivate</Button>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const rosterCols: DataTableColumn<RosterRow>[] = [
    { id: 'date', header: 'Date', accessor: (r) => <span className="tabular-nums">{formatDate(r.rosterDate)}</span> },
    { id: 'emp', header: 'Employee', accessor: (r) => <span className="font-semibold">{r.employeeName}</span> },
    { id: 'shift', header: 'Shift', accessor: (r) => r.shiftName },
    { id: 'st', header: 'Status', accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'neutral'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) =>
        r.isActive ? (
          <Button variant="danger" size="sm" onClick={() => deactivateRosterMutation.mutate(r.id)}>Deactivate</Button>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <DataTable columns={posCols} rows={positions} getRowId={(r) => r.id} isLoading={positionsQuery.isLoading} emptyTitle="No HR positions configured" />
        </div>
        <Card className="h-fit">
          <CardHeader><CardTitle>Create Position</CardTitle></CardHeader>
          <CardContent className="space-y-2.5">
            <FormField id="pos-dept" label="Department" required>
              <EntitySelect
                id="pos-dept"
                endpoint="/hr/departments"
                value={posDeptId}
                onChange={(val) => setPosDeptId(val)}
                placeholder="Select department…"
              />
            </FormField>
            <FormField id="pos-code" label="Code" required><Input id="pos-code" className="font-mono" value={posCode} onChange={(e) => setPosCode(e.target.value)} /></FormField>
            <FormField id="pos-title" label="Title" required><Input id="pos-title" value={posTitle} onChange={(e) => setPosTitle(e.target.value)} /></FormField>
            <div className="grid grid-cols-2 gap-2">
              <FormField id="pos-min" label="Min BDT"><Input id="pos-min" className="tabular-nums" value={posMin} onChange={(e) => setPosMin(e.target.value)} /></FormField>
              <FormField id="pos-max" label="Max BDT"><Input id="pos-max" className="tabular-nums" value={posMax} onChange={(e) => setPosMax(e.target.value)} /></FormField>
            </div>
            <Button variant="primary" className="w-full" disabled={!posDeptId || !posCode || !posTitle} onClick={() => createPosMutation.mutate()} isLoading={createPosMutation.isPending}>
              Create Position
            </Button>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <DataTable columns={shiftCols} rows={shifts} getRowId={(r) => r.id} isLoading={shiftsQuery.isLoading} emptyTitle="No shifts configured" />
        </div>
        <Card className="h-fit">
          <CardHeader><CardTitle>Create Shift</CardTitle></CardHeader>
          <CardContent className="space-y-2.5">
            <FormField id="sh-loc" label="Location" required>
              <EntitySelect
                id="sh-loc"
                endpoint="/organizations/locations"
                value={shiftLocId}
                onChange={(val) => setShiftLocId(val)}
                placeholder="Select location…"
              />
            </FormField>
            <FormField id="sh-name" label="Shift Name" required><Input id="sh-name" value={shiftName} onChange={(e) => setShiftName(e.target.value)} /></FormField>
            <div className="grid grid-cols-2 gap-2">
              <FormField id="sh-start" label="Start (HH:MM:SS)" required><Input id="sh-start" className="font-mono" value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} /></FormField>
              <FormField id="sh-end" label="End (HH:MM:SS)" required><Input id="sh-end" className="font-mono" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} /></FormField>
            </div>
            <Button variant="primary" className="w-full" disabled={!shiftLocId || !shiftName} onClick={() => createShiftMutation.mutate()} isLoading={createShiftMutation.isPending}>
              Create Shift
            </Button>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <DataTable columns={rosterCols} rows={rosters} getRowId={(r) => r.id} isLoading={rostersQuery.isLoading} emptyTitle="No roster assignments yet" />
        </div>
        <Card className="h-fit">
          <CardHeader><CardTitle>Assign Roster</CardTitle></CardHeader>
          <CardContent className="space-y-2.5">
            <FormField id="ro-emp" label="Employee" required>
              <EntitySelect
                id="ro-emp"
                endpoint="/hr/employees"
                value={rosterEmpId}
                onChange={(val) => setRosterEmpId(val)}
                placeholder="Select employee…"
                mapItem={(item: Record<string, unknown>) => ({
                  value: String(item.id ?? ''),
                  label: String(item.fullName ?? item.id ?? ''),
                  sublabel: String(item.employeeCode ?? ''),
                })}
              />
            </FormField>
            <FormField id="ro-sh" label="Shift" required>
              <EntitySelect
                id="ro-sh"
                endpoint="/hr/shifts"
                value={rosterShiftId}
                onChange={(val) => setRosterShiftId(val)}
                placeholder="Select shift…"
              />
            </FormField>
            <FormField id="ro-date" label="Roster Date" required><Input id="ro-date" type="date" value={rosterDate} onChange={(e) => setRosterDate(e.target.value)} /></FormField>
            <Button variant="primary" className="w-full" disabled={!rosterEmpId || !rosterShiftId || !rosterDate} onClick={() => createRosterMutation.mutate()} isLoading={createRosterMutation.isPending}>
              Assign Roster
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
