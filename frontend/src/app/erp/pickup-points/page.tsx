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
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs } from '@/components/ui/tabs';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { apiRequest } from '@/lib/api/client';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { paginateRows } from '@/features/ops-supply/table-helpers';
import { formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface PickupPointRow {
  id: string;
  locationId: string;
  locationCode?: string;
  locationName?: string;
  city?: string;
  area?: string;
  maxDailyCapacity: number;
  currentHeldCount: number;
  pickupExpiryHours: number;
  isAcceptingOrders: boolean;
}

interface PickupAssignmentRow {
  id: string;
  deliveryNumber: string;
  orderNumber?: string;
  pickupLocationName?: string | null;
  status: string;
  createdAt?: string;
}

function ErpPickupPointsContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('assignments');
  const assignPager = usePaginated({ initialLimit: 15 });
  const pointsPager = usePaginated({ initialLimit: 15 });

  // Configure pickup point
  const [locationId, setLocationId] = React.useState('');
  const [maxDailyCapacity, setMaxDailyCapacity] = React.useState('50');
  const [pickupExpiryHours, setPickupExpiryHours] = React.useState('72');

  // Arrive / Handover / Return Expired
  const [assignmentId, setAssignmentId] = React.useState('');
  const [verificationCode, setVerificationCode] = React.useState('');
  const [returnExpiredId, setReturnExpiredId] = React.useState<string | null>(null);

  const canManagePickup = hasPermission(CAPABILITIES.PICKUP_MANAGE);
  const canConfigureLoc = hasPermission(CAPABILITIES.LOCATIONS_MANAGE);

  const pointsQuery = useQuery({
    queryKey: ['pickup-points', 'list', activeScope] as const,
    queryFn: () => apiRequest<PickupPointRow[]>('/pickup-points', { scope: activeScope }),
    enabled: canManagePickup,
  });

  const assignmentsQuery = useQuery({
    queryKey: ['pickup-points', 'assignments', activeScope] as const,
    queryFn: () =>
      apiRequest<PickupAssignmentRow[]>('/pickup-points/assignments', { scope: activeScope }),
    enabled: canManagePickup,
  });

  const configMutation = useMutation({
    mutationFn: () =>
      apiRequest('/pickup-points/configure', {
        method: 'POST',
        body: {
          locationId: locationId.trim(),
          maxDailyCapacity: Number(maxDailyCapacity),
          pickupExpiryHours: Number(pickupExpiryHours),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pickup-points'] });
      toast({ variant: 'success', title: 'Pickup point configured' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Configuration failed', description: e instanceof Error ? e.message : '' }),
  });

  const arriveMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/pickup-points/assignments/${id.trim()}/arrive`, {
        method: 'POST',
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pickup-points'] });
      toast({ variant: 'success', title: 'Parcel marked arrived at pickup hub' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const handoverMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/pickup-points/assignments/${assignmentId.trim()}/handover`, {
        method: 'POST',
        body: { verificationCode: verificationCode.trim() },
        scope: activeScope,
      }),
    onSuccess: () => {
      setVerificationCode('');
      void queryClient.invalidateQueries({ queryKey: ['pickup-points'] });
      toast({ variant: 'success', title: 'Customer pickup handover verified and recorded' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Handover failed', description: e instanceof Error ? e.message : '' }),
  });

  const returnExpiredMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/pickup-points/assignments/${id}/return-expired`, {
        method: 'POST',
        scope: activeScope,
      }),
    onSuccess: () => {
      setReturnExpiredId(null);
      void queryClient.invalidateQueries({ queryKey: ['pickup-points'] });
      toast({ variant: 'success', title: 'Expired parcel returned to warehouse' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Return failed', description: e instanceof Error ? e.message : '' }),
  });

  const points = Array.isArray(pointsQuery.data?.data) ? pointsQuery.data.data : [];
  const assignments = Array.isArray(assignmentsQuery.data?.data) ? assignmentsQuery.data.data : [];

  const assignmentCols: DataTableColumn<PickupAssignmentRow>[] = [
    { id: 'num', header: 'Delivery #', accessor: (r) => <span className="font-mono text-xs">{r.deliveryNumber}</span> },
    { id: 'ord', header: 'Order #', accessor: (r) => <span className="font-mono text-xs">{r.orderNumber || '—'}</span> },
    { id: 'hub', header: 'Pickup Hub', accessor: (r) => r.pickupLocationName || '—' },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge
          variant={
            r.status === 'DELIVERED'
              ? 'positive'
              : r.status === 'RETURNED_TO_WAREHOUSE'
                ? 'danger'
                : 'brand'
          }
        >
          {r.status}
        </Badge>
      ),
    },
    { id: 'time', header: 'Created', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setAssignmentId(r.id)}>
            Select
          </Button>
          {canManagePickup && ['ASSIGNED', 'OUT_FOR_DELIVERY', 'PENDING_DISPATCH'].includes(r.status) ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => arriveMutation.mutate(r.id)}
              isLoading={arriveMutation.isPending}
            >
              Arrive
            </Button>
          ) : null}
          {canManagePickup && r.status === 'ARRIVED_AT_PICKUP_POINT' ? (
            <Button variant="danger" size="sm" onClick={() => setReturnExpiredId(r.id)}>
              Return Expired
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const pointCols: DataTableColumn<PickupPointRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.locationCode || r.locationId.slice(0, 8)}</span> },
    { id: 'name', header: 'Location', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.locationName || '—'}</span> },
    { id: 'area', header: 'Area / City', accessor: (r) => [r.area, r.city].filter(Boolean).join(', ') || '—' },
    { id: 'cap', header: 'Held / Cap', align: 'right', accessor: (r) => <span className="tabular-nums font-mono">{r.currentHeldCount} / {r.maxDailyCapacity}</span> },
    { id: 'exp', header: 'Expiry Window', accessor: (r) => <span className="tabular-nums">{r.pickupExpiryHours}h</span> },
    {
      id: 'accept',
      header: 'Status',
      accessor: (r) => <Badge variant={r.isAcceptingOrders ? 'positive' : 'danger'}>{r.isAcceptingOrders ? 'ACCEPTING' : 'PAUSED'}</Badge>,
    },
  ];

  const pagedAssignments = paginateRows(
    assignments,
    assignPager.page,
    assignPager.limit,
    assignPager.search,
    (r) => `${r.deliveryNumber} ${r.orderNumber ?? ''} ${r.pickupLocationName ?? ''} ${r.status}`,
  );
  const pagedPoints = paginateRows(
    points,
    pointsPager.page,
    pointsPager.limit,
    pointsPager.search,
    (r) => `${r.locationCode ?? ''} ${r.locationName ?? ''} ${r.area ?? ''} ${r.city ?? ''}`,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Pickup Point Operations &amp; Handover
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Configure daily capacity and expiry windows, check in arriving parcels, complete
            customer-verified handovers, and return expired parcels.
          </p>
        </div>
        <Badge variant="info" className="tabular-nums">
          {points.length} Pickup Points • {assignments.length} Parcels
        </Badge>
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'assignments', label: 'Pickup Parcels', badge: assignments.length },
          { id: 'points', label: 'Configured Pickup Points', badge: points.length },
        ]}
      />

      {tab === 'assignments' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DataTable
              columns={assignmentCols}
              rows={pagedAssignments.pageRows}
              getRowId={(r) => r.id}
              isLoading={assignmentsQuery.isLoading}
              searchValue={assignPager.search}
              onSearchChange={assignPager.setSearch}
              searchPlaceholder="Search delivery #, order #, hub..."
              page={assignPager.page}
              totalPages={pagedAssignments.totalPages}
              totalItems={pagedAssignments.totalItems}
              onPageChange={assignPager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'pickup-assignments.csv',
                      ['Delivery #', 'Order #', 'Pickup Hub', 'Status', 'Created'],
                      assignments.map((r) => [r.deliveryNumber, r.orderNumber || '', r.pickupLocationName || '', r.status, r.createdAt]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No pickup-point parcels in scope"
            />
          </div>
          {canManagePickup ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Parcel Arrival &amp; Customer Handover</CardTitle>
                <CardDescription>Audited customer verification before parcel release.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="pk-asgn" label="Pickup Assignment" required>
                  <EntitySelect<PickupAssignmentRow>
                    id="pk-asgn"
                    endpoint="/pickup-points/assignments"
                    value={assignmentId}
                    onChange={setAssignmentId}
                    placeholder="Select pickup assignment..."
                    mapItem={(a) => ({
                      value: a.id,
                      label: a.deliveryNumber,
                      sublabel: [a.orderNumber, a.status].filter(Boolean).join(' · '),
                    })}
                  />
                </FormField>
                <Button
                  variant="outline"
                  className="w-full"
                  disabled={!assignmentId.trim()}
                  onClick={() => arriveMutation.mutate(assignmentId)}
                  isLoading={arriveMutation.isPending}
                >
                  Mark Arrived at Pickup Point
                </Button>
                <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                  <FormField id="pk-code" label="Customer Verification Code" required>
                    <Input id="pk-code" className="font-mono" value={verificationCode} onChange={(e) => setVerificationCode(e.target.value)} />
                  </FormField>
                  <Button
                    variant="primary"
                    className="w-full"
                    disabled={!assignmentId.trim() || !verificationCode.trim()}
                    onClick={() => handoverMutation.mutate()}
                    isLoading={handoverMutation.isPending}
                  >
                    Verify &amp; Complete Handover
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : (
        <div className={canConfigureLoc ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canConfigureLoc ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={pointCols}
              rows={pagedPoints.pageRows}
              getRowId={(r) => r.id}
              isLoading={pointsQuery.isLoading}
              searchValue={pointsPager.search}
              onSearchChange={pointsPager.setSearch}
              searchPlaceholder="Search pickup point, city, area..."
              page={pointsPager.page}
              totalPages={pagedPoints.totalPages}
              totalItems={pagedPoints.totalItems}
              onPageChange={pointsPager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'pickup-points.csv',
                      ['Code', 'Location', 'City', 'Held', 'Max Capacity', 'Expiry Hours'],
                      points.map((r) => [r.locationCode || '', r.locationName || '', r.city || '', r.currentHeldCount, r.maxDailyCapacity, r.pickupExpiryHours]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No pickup points configured yet"
            />
          </div>
          {canConfigureLoc ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Configure Pickup Point</CardTitle>
                <CardDescription className="font-mono">POST /api/v1/pickup-points/configure</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="pk-loc" label="Location" required>
                  <EntitySelect
                    id="pk-loc"
                    endpoint="/organizations/locations"
                    value={locationId}
                    onChange={setLocationId}
                    placeholder="Select location..."
                  />
                </FormField>
                <div className="grid grid-cols-2 gap-3">
                  <FormField id="pk-cap" label="Max Daily Capacity" required>
                    <Input id="pk-cap" type="number" className="tabular-nums" value={maxDailyCapacity} onChange={(e) => setMaxDailyCapacity(e.target.value)} />
                  </FormField>
                  <FormField id="pk-exp" label="Pickup Expiry (Hours)">
                    <Input id="pk-exp" type="number" className="tabular-nums" value={pickupExpiryHours} onChange={(e) => setPickupExpiryHours(e.target.value)} />
                  </FormField>
                </div>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!locationId.trim()}
                  onClick={() => configMutation.mutate()}
                  isLoading={configMutation.isPending}
                >
                  Save Pickup Configuration
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}

      <ConfirmationDialog
        open={Boolean(returnExpiredId)}
        onClose={() => setReturnExpiredId(null)}
        title="Return Expired Parcel to Warehouse?"
        description="Marks the unclaimed pickup parcel as RETURNED_TO_WAREHOUSE and decrements held capacity."
        confirmLabel="Return to Warehouse"
        destructive
        isSubmitting={returnExpiredMutation.isPending}
        onConfirm={() => {
          if (returnExpiredId) returnExpiredMutation.mutate(returnExpiredId);
        }}
      />
    </div>
  );
}

export default function ErpPickupPointsPage() {
  return (
    <RouteGuard
      predicate={{
        capability: { anyOf: [CAPABILITIES.PICKUP_MANAGE, CAPABILITIES.LOCATIONS_MANAGE] },
        allowedScopes: ['LOCATION', 'ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="pickup:manage OR locations:manage"
    >
      <ErpPickupPointsContent />
    </RouteGuard>
  );
}
