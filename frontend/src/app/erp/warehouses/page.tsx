'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { EntitySelect } from '@/components/forms/entity-select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs } from '@/components/ui/tabs';
import { apiRequest } from '@/lib/api/client';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { paginateRows } from '@/features/ops-supply/table-helpers';
import { formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface WarehouseTaskRow {
  id: string;
  taskNumber: string;
  locationName?: string;
  taskType: string;
  referenceType: string;
  referenceId: string;
  status: string;
  priority?: string;
  createdAt?: string;
}

interface CycleCountRow {
  id: string;
  countNumber: string;
  locationName?: string;
  status: string;
  lineCount?: number;
  createdAt?: string;
}

function ErpWarehousesContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('tasks');
  const taskPager = usePaginated({ initialLimit: 15 });
  const ccPager = usePaginated({ initialLimit: 15 });

  // Task creation
  const [taskLocId, setTaskLocId] = React.useState('');
  const [taskType, setTaskType] = React.useState('PUT_AWAY');
  const [refType, setRefType] = React.useState('GRN');
  const [refId, setRefId] = React.useState('');

  // Cycle count
  const [ccLocId, setCcLocId] = React.useState('');
  const [ccBalId, setCcBalId] = React.useState('');
  const [ccQty, setCcQty] = React.useState('');

  const canManage = hasPermission(CAPABILITIES.WAREHOUSE_MANAGE);
  const canPick = hasPermission(CAPABILITIES.WAREHOUSE_PICK) || canManage;
  const canCount = hasPermission(CAPABILITIES.WAREHOUSE_COUNT) || canManage;

  const tasksQuery = useQuery({
    queryKey: ['warehouse-ops', 'tasks', activeScope] as const,
    queryFn: () => apiRequest<WarehouseTaskRow[]>('/warehouse-ops/tasks', { scope: activeScope }),
  });

  const cycleCountsQuery = useQuery({
    queryKey: ['warehouse-ops', 'cycle-counts', activeScope] as const,
    queryFn: () => apiRequest<CycleCountRow[]>('/warehouse-ops/cycle-counts', { scope: activeScope }),
    enabled: canCount,
  });

  const taskMutation = useMutation({
    mutationFn: () =>
      apiRequest('/warehouse-ops/tasks', {
        method: 'POST',
        body: {
          locationId: taskLocId.trim(),
          taskType,
          referenceType: refType,
          referenceId: refId.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRefId('');
      void queryClient.invalidateQueries({ queryKey: ['warehouse-ops', 'tasks'] });
      toast({ variant: 'success', title: 'Warehouse task created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateTaskMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' }) =>
      apiRequest(`/warehouse-ops/tasks/${id}`, {
        method: 'PATCH',
        body: { status },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['warehouse-ops', 'tasks'] });
      toast({ variant: 'success', title: 'Warehouse task updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const cycleCountMutation = useMutation({
    mutationFn: () =>
      apiRequest('/warehouse-ops/cycle-counts', {
        method: 'POST',
        body: {
          locationId: ccLocId.trim(),
          inventoryBalanceId: ccBalId.trim(),
          countedQty: ccQty.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setCcQty('');
      void queryClient.invalidateQueries({ queryKey: ['warehouse-ops', 'cycle-counts'] });
      toast({ variant: 'success', title: 'Cycle count submitted' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Cycle count failed', description: e instanceof Error ? e.message : '' }),
  });

  const reconcileMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/warehouse-ops/cycle-counts/${id}/reconcile`, {
        method: 'POST',
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['warehouse-ops', 'cycle-counts'] });
      toast({ variant: 'success', title: 'Cycle count reconciled into stock adjustments' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Reconcile failed', description: e instanceof Error ? e.message : '' }),
  });

  const tasks = Array.isArray(tasksQuery.data?.data) ? tasksQuery.data.data : [];
  const cycleCounts = Array.isArray(cycleCountsQuery.data?.data) ? cycleCountsQuery.data.data : [];

  const taskCols: DataTableColumn<WarehouseTaskRow>[] = [
    { id: 'num', header: 'Task #', accessor: (r) => <span className="font-mono text-xs">{r.taskNumber}</span> },
    { id: 'loc', header: 'Location', accessor: (r) => r.locationName || '—' },
    { id: 'type', header: 'Task Type', accessor: (r) => <Badge variant="brand">{r.taskType}</Badge> },
    { id: 'ref', header: 'Reference', accessor: (r) => <span className="font-mono text-xs">{r.referenceType} ({r.referenceId.slice(0, 8)})</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'COMPLETED' ? 'positive' : r.status === 'CANCELLED' ? 'danger' : 'neutral'}>{r.status}</Badge> },
    { id: 'created', header: 'Created', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) =>
        canPick && (r.status === 'OPEN' || r.status === 'IN_PROGRESS') ? (
          <div className="flex flex-wrap gap-1.5">
            {r.status === 'OPEN' ? (
              <Button variant="outline" size="sm" onClick={() => updateTaskMutation.mutate({ id: r.id, status: 'IN_PROGRESS' })}>
                Start
              </Button>
            ) : null}
            <Button variant="primary" size="sm" onClick={() => updateTaskMutation.mutate({ id: r.id, status: 'COMPLETED' })}>
              Complete
            </Button>
            <Button variant="danger" size="sm" onClick={() => updateTaskMutation.mutate({ id: r.id, status: 'CANCELLED' })}>
              Cancel
            </Button>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const ccCols: DataTableColumn<CycleCountRow>[] = [
    { id: 'num', header: 'Count #', accessor: (r) => <span className="font-mono text-xs">{r.countNumber}</span> },
    { id: 'loc', header: 'Location', accessor: (r) => r.locationName || '—' },
    { id: 'lines', header: 'Lines', accessor: (r) => <span className="tabular-nums">{r.lineCount ?? 0}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'RECONCILED' ? 'positive' : 'warning'}>{r.status}</Badge> },
    { id: 'created', header: 'Created', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) =>
        canManage && r.status === 'COUNTED' ? (
          <Button variant="primary" size="sm" onClick={() => reconcileMutation.mutate(r.id)} isLoading={reconcileMutation.isPending}>
            Reconcile
          </Button>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const pagedTasks = paginateRows(
    tasks,
    taskPager.page,
    taskPager.limit,
    taskPager.search,
    (r) => `${r.taskNumber} ${r.locationName ?? ''} ${r.taskType} ${r.status}`,
  );
  const pagedCycleCounts = paginateRows(
    cycleCounts,
    ccPager.page,
    ccPager.limit,
    ccPager.search,
    (r) => `${r.countNumber} ${r.locationName ?? ''} ${r.status}`,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Warehouse Operations &amp; Cycle Counting
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Manage warehouse tasks and reconcile physical cycle-count variances into stock
            adjustments.
          </p>
        </div>
        <Badge variant="brand" className="tabular-nums">
          {tasks.length} Tasks • {cycleCounts.length} Cycle Counts
        </Badge>
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'tasks', label: 'Warehouse Tasks', badge: tasks.length },
          ...(canCount ? [{ id: 'cycle-counts', label: 'Cycle Counts', badge: cycleCounts.length }] : []),
        ]}
      />

      {tab === 'tasks' ? (
        <div className={canManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManage ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={taskCols}
              rows={pagedTasks.pageRows}
              getRowId={(r) => r.id}
              isLoading={tasksQuery.isLoading}
              searchValue={taskPager.search}
              onSearchChange={taskPager.setSearch}
              searchPlaceholder="Search task #, location, type..."
              page={taskPager.page}
              totalPages={pagedTasks.totalPages}
              totalItems={pagedTasks.totalItems}
              onPageChange={taskPager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'warehouse-tasks.csv',
                      ['Task #', 'Location', 'Type', 'Reference', 'Status', 'Created'],
                      tasks.map((r) => [r.taskNumber, r.locationName || '', r.taskType, r.referenceId, r.status, r.createdAt]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No warehouse tasks in queue"
            />
          </div>
          {canManage ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Create Warehouse Task</CardTitle>
                <CardDescription className="font-mono">POST /api/v1/warehouse-ops/tasks</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="wh-loc" label="Warehouse Location" required>
                  <EntitySelect
                    id="wh-loc"
                    endpoint="/organizations/locations"
                    value={taskLocId}
                    onChange={setTaskLocId}
                    placeholder="Select warehouse location..."
                  />
                </FormField>
                <FormField id="wh-type" label="Task Type" required>
                  <Select
                    id="wh-type"
                    value={taskType}
                    onChange={(e) => setTaskType(e.target.value)}
                    options={[
                      { value: 'PUT_AWAY', label: 'Put Away' },
                      { value: 'FEFO_PICK', label: 'FEFO Picking' },
                      { value: 'PACK', label: 'Packing' },
                      { value: 'QUALITY_CHECK', label: 'Quality Check' },
                      { value: 'TRANSFER_PREP', label: 'Transfer Prep' },
                      { value: 'CYCLE_COUNT', label: 'Cycle Count' },
                      { value: 'RECALL_QUARANTINE', label: 'Recall Quarantine' },
                    ]}
                  />
                </FormField>
                <FormField id="wh-reftype" label="Reference Type" required>
                  <Input id="wh-reftype" value={refType} onChange={(e) => setRefType(e.target.value)} />
                </FormField>
                <FormField id="wh-refid" label="Reference UUID" required>
                  <Input id="wh-refid" className="font-mono" value={refId} onChange={(e) => setRefId(e.target.value)} />
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!taskLocId || !refId}
                  onClick={() => taskMutation.mutate()}
                  isLoading={taskMutation.isPending}
                >
                  Assign Task
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : (
        <div className={canCount ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canCount ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={ccCols}
              rows={pagedCycleCounts.pageRows}
              getRowId={(r) => r.id}
              isLoading={cycleCountsQuery.isLoading}
              searchValue={ccPager.search}
              onSearchChange={ccPager.setSearch}
              searchPlaceholder="Search count #, location, status..."
              page={ccPager.page}
              totalPages={pagedCycleCounts.totalPages}
              totalItems={pagedCycleCounts.totalItems}
              onPageChange={ccPager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'cycle-counts.csv',
                      ['Count #', 'Location', 'Lines', 'Status', 'Created'],
                      cycleCounts.map((r) => [r.countNumber, r.locationName || '', r.lineCount ?? 0, r.status, r.createdAt]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No cycle count sessions yet"
            />
          </div>
          {canCount ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Record Physical Cycle Count</CardTitle>
                <CardDescription className="font-mono">POST /api/v1/warehouse-ops/cycle-counts</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="cc-loc" label="Warehouse Location" required>
                  <EntitySelect
                    id="cc-loc"
                    endpoint="/organizations/locations"
                    value={ccLocId}
                    onChange={setCcLocId}
                    placeholder="Select warehouse location..."
                  />
                </FormField>
                <FormField id="cc-bal" label="Inventory Balance" required>
                  <EntitySelect<{ id: string; brandName?: string; batchNumber?: string; availableQty?: string }>
                    id="cc-bal"
                    endpoint="/inventory"
                    queryParams={ccLocId ? { locationId: ccLocId } : undefined}
                    value={ccBalId}
                    onChange={setCcBalId}
                    placeholder="Select inventory balance..."
                    mapItem={(b) => ({
                      value: b.id,
                      label: `${b.brandName || b.id.slice(0, 8)} (${b.batchNumber || '—'})`,
                      sublabel: b.availableQty ? `Avail: ${b.availableQty}` : undefined,
                    })}
                  />
                </FormField>
                <FormField id="cc-qty" label="Counted Quantity" required>
                  <Input id="cc-qty" className="tabular-nums" value={ccQty} onChange={(e) => setCcQty(e.target.value)} />
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!ccLocId || !ccBalId || !ccQty}
                  onClick={() => cycleCountMutation.mutate()}
                  isLoading={cycleCountMutation.isPending}
                >
                  Submit Cycle Count
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </div>
  );
}

export default function ErpWarehousesPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          anyOf: [CAPABILITIES.WAREHOUSE_MANAGE, CAPABILITIES.WAREHOUSE_PICK, CAPABILITIES.WAREHOUSE_COUNT],
        },
        allowedScopes: ['LOCATION', 'ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="warehouse:manage OR warehouse:pick OR warehouse:count"
    >
      <ErpWarehousesContent />
    </RouteGuard>
  );
}
