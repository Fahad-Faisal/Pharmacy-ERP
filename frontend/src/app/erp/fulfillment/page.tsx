'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { EntitySelect } from '@/components/forms/entity-select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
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

interface PickTaskRow {
  id: string;
  taskNumber: string;
  taskType: string;
  referenceId: string;
  status: string;
  createdAt?: string;
}

interface FulfillmentRow {
  id: string;
  fulfillmentNumber: string;
  orderNumber?: string;
  sourceType: string;
  locationName?: string;
  status: string;
  subtotalAmount: string;
  createdAt?: string;
}

function ErpFulfillmentContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('fulfillments');
  const [fulfillmentId, setFulfillmentId] = React.useState('');
  const ffPager = usePaginated({ initialLimit: 15 });
  const taskPager = usePaginated({ initialLimit: 15 });

  const fulfillmentsQuery = useQuery({
    queryKey: ['warehouse-ops', 'fulfillments', activeScope] as const,
    queryFn: () =>
      apiRequest<FulfillmentRow[]>('/warehouse-ops/fulfillments', { scope: activeScope }),
  });

  const tasksQuery = useQuery({
    queryKey: ['warehouse-ops', 'tasks', 'fulfillment', activeScope] as const,
    queryFn: () => apiRequest<PickTaskRow[]>('/warehouse-ops/tasks', { scope: activeScope }),
  });

  const pickPackMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/warehouse-ops/fulfillments/${id.trim()}/pick-and-pack`, {
        method: 'POST',
        scope: activeScope,
      }),
    onSuccess: () => {
      setFulfillmentId('');
      void queryClient.invalidateQueries({ queryKey: ['warehouse-ops'] });
      toast({ variant: 'success', title: 'Fulfillment picked, QC-checked, and packed for dispatch' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Pick & pack failed', description: e instanceof Error ? e.message : '' }),
  });

  const fulfillments = Array.isArray(fulfillmentsQuery.data?.data) ? fulfillmentsQuery.data.data : [];
  const tasks = (Array.isArray(tasksQuery.data?.data) ? tasksQuery.data.data : []).filter((t) =>
    ['FEFO_PICK', 'PACK', 'QUALITY_CHECK', 'TRANSFER_PREP'].includes(t.taskType),
  );

  const canPick =
    hasPermission(CAPABILITIES.WAREHOUSE_PICK) || hasPermission(CAPABILITIES.WAREHOUSE_MANAGE);

  const fulfillmentCols: DataTableColumn<FulfillmentRow>[] = [
    { id: 'num', header: 'Fulfillment #', accessor: (r) => <span className="font-mono text-xs">{r.fulfillmentNumber}</span> },
    { id: 'ord', header: 'Order #', accessor: (r) => <span className="font-mono text-xs">{r.orderNumber || '—'}</span> },
    { id: 'loc', header: 'Source', accessor: (r) => r.locationName || r.sourceType },
    { id: 'amt', header: 'Subtotal (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.subtotalAmount} className="tabular-nums font-semibold" /> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'READY_FOR_DISPATCH' || r.status === 'DELIVERED' ? 'positive' : 'brand'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) => (
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setFulfillmentId(r.id)}>
            Select
          </Button>
          {canPick && (r.status === 'ALLOCATED' || r.status === 'PICKING') ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => pickPackMutation.mutate(r.id)}
              isLoading={pickPackMutation.isPending}
            >
              Pick &amp; Pack
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const taskCols: DataTableColumn<PickTaskRow>[] = [
    { id: 'num', header: 'Task #', accessor: (r) => <span className="font-mono text-xs">{r.taskNumber}</span> },
    { id: 'type', header: 'Stage', accessor: (r) => <Badge variant="brand">{r.taskType}</Badge> },
    { id: 'ref', header: 'Fulfillment ID', accessor: (r) => <span className="font-mono text-xs">{r.referenceId}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant="neutral">{r.status}</Badge> },
    { id: 'time', header: 'Created', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) => (
        <Button variant="outline" size="sm" onClick={() => setFulfillmentId(r.referenceId)}>
          Select
        </Button>
      ),
    },
  ];

  const pagedFulfillments = paginateRows(
    fulfillments,
    ffPager.page,
    ffPager.limit,
    ffPager.search,
    (r) => `${r.fulfillmentNumber} ${r.orderNumber ?? ''} ${r.locationName ?? ''} ${r.status}`,
  );
  const pagedTasks = paginateRows(
    tasks,
    taskPager.page,
    taskPager.limit,
    taskPager.search,
    (r) => `${r.taskNumber} ${r.taskType} ${r.referenceId} ${r.status}`,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Fulfillment Pick &amp; Pack Console
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Execute split-fulfillment FEFO picking and packing transitions. Never displays private
            prescription clinical details to warehouse staff.
          </p>
        </div>
        <Badge variant="info" className="tabular-nums">
          {fulfillments.length} Fulfillments • {tasks.length} Tasks
        </Badge>
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'fulfillments', label: 'Fulfillment Queue', badge: fulfillments.length },
          { id: 'tasks', label: 'Pick/Pack Tasks', badge: tasks.length },
        ]}
      />

      <div className={canPick ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
        <div className={canPick ? 'lg:col-span-2' : undefined}>
          {tab === 'fulfillments' ? (
            <DataTable
              columns={fulfillmentCols}
              rows={pagedFulfillments.pageRows}
              getRowId={(r) => r.id}
              isLoading={fulfillmentsQuery.isLoading}
              searchValue={ffPager.search}
              onSearchChange={ffPager.setSearch}
              searchPlaceholder="Search fulfillment #, order #, source..."
              page={ffPager.page}
              totalPages={pagedFulfillments.totalPages}
              totalItems={pagedFulfillments.totalItems}
              onPageChange={ffPager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'fulfillments.csv',
                      ['Fulfillment #', 'Order #', 'Source', 'Subtotal (BDT)', 'Status'],
                      fulfillments.map((r) => [r.fulfillmentNumber, r.orderNumber || '', r.locationName || r.sourceType, r.subtotalAmount, r.status]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No split fulfillments in queue"
            />
          ) : (
            <DataTable
              columns={taskCols}
              rows={pagedTasks.pageRows}
              getRowId={(r) => r.id}
              isLoading={tasksQuery.isLoading}
              searchValue={taskPager.search}
              onSearchChange={taskPager.setSearch}
              searchPlaceholder="Search task #, stage, status..."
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
                      'fulfillment-tasks.csv',
                      ['Task #', 'Stage', 'Fulfillment ID', 'Status', 'Created'],
                      tasks.map((r) => [r.taskNumber, r.taskType, r.referenceId, r.status, r.createdAt]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No open pick/pack tasks"
              emptyDescription="Assigned FEFO_PICK, PACK, QUALITY_CHECK, and TRANSFER_PREP warehouse tasks appear here."
            />
          )}
        </div>

        {canPick ? (
          <Card className="h-fit lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle>Complete Pick &amp; Pack Transition</CardTitle>
              <CardDescription className="font-mono">
                POST /api/v1/warehouse-ops/fulfillments/:id/pick-and-pack
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <FormField id="ff-id" label="Fulfillment" required>
                <EntitySelect<FulfillmentRow>
                  id="ff-id"
                  endpoint="/warehouse-ops/fulfillments"
                  value={fulfillmentId}
                  onChange={setFulfillmentId}
                  placeholder="Select fulfillment..."
                  mapItem={(f) => ({
                    value: f.id,
                    label: f.fulfillmentNumber,
                    sublabel: [f.orderNumber, f.status].filter(Boolean).join(' · '),
                  })}
                />
              </FormField>
              <Button
                variant="primary"
                className="w-full"
                disabled={!fulfillmentId.trim()}
                onClick={() => pickPackMutation.mutate(fulfillmentId)}
                isLoading={pickPackMutation.isPending}
              >
                Confirm Pick &amp; Pack
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

export default function ErpFulfillmentPage() {
  return (
    <RouteGuard
      predicate={{
        capability: { anyOf: [CAPABILITIES.WAREHOUSE_MANAGE, CAPABILITIES.WAREHOUSE_PICK] },
        allowedScopes: ['LOCATION', 'ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="warehouse:manage OR warehouse:pick"
    >
      <ErpFulfillmentContent />
    </RouteGuard>
  );
}
