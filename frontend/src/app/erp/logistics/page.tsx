'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, MapPin, Navigation } from 'lucide-react';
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
import { Dialog } from '@/components/ui/dialog';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { apiRequest } from '@/lib/api/client';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { paginateRows } from '@/features/ops-supply/table-helpers';
import { formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface RiderRow {
  id: string;
  riderCode: string;
  fullName?: string;
  phone?: string;
  vehicleType: string;
  vehicleRegNo?: string | null;
  homeLocationId?: string | null;
  availabilityStatus: string;
}

interface AssignmentRow {
  id: string;
  deliveryNumber: string;
  riderCode?: string | null;
  deliveryMode: string;
  status: string;
  createdAt?: string;
}

function ErpLogisticsContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('assignments');
  const assignPager = usePaginated({ initialLimit: 15 });
  const riderPager = usePaginated({ initialLimit: 15 });

  // Dispatcher assign delivery
  const [fulfillmentId, setFulfillmentId] = React.useState('');
  const [riderId, setRiderId] = React.useState('');
  const [deliveryMode, setDeliveryMode] = React.useState('STANDARD');

  // Register rider
  const [newRiderUserId, setNewRiderUserId] = React.useState('');
  const [newRiderCode, setNewRiderCode] = React.useState('');
  const [newRiderVehicle, setNewRiderVehicle] = React.useState('MOTORBIKE');
  const [newRiderHomeLoc, setNewRiderHomeLoc] = React.useState('');

  // Assignment detail & reassign
  const [detailAssignmentId, setDetailAssignmentId] = React.useState<string | null>(null);
  const [reassignAssignmentId, setReassignAssignmentId] = React.useState<string | null>(null);
  const [reassignRiderId, setReassignRiderId] = React.useState('');
  const [reassignReason, setReassignReason] = React.useState('');

  // Rider active assignment mobile workflow
  const [assignmentId, setAssignmentId] = React.useState('');
  const [proofType, setProofType] = React.useState<'OTP' | 'SIGNATURE' | 'PHOTO' | 'PICKUP_VERIFICATION'>('OTP');
  const [proofRef, setProofRef] = React.useState('');
  const [failReason, setFailReason] = React.useState('');
  const [locationSharingActive, setLocationSharingActive] = React.useState(false);

  // Edit / deactivate rider
  const [editRider, setEditRider] = React.useState<RiderRow | null>(null);
  const [editVehicleType, setEditVehicleType] = React.useState('MOTORBIKE');
  const [editVehicleRegNo, setEditVehicleRegNo] = React.useState('');
  const [editHomeLocId, setEditHomeLocId] = React.useState('');
  const [editAvailability, setEditAvailability] = React.useState('AVAILABLE');
  const [deactivateRiderId, setDeactivateRiderId] = React.useState<string | null>(null);

  const assignmentsQuery = useQuery({
    queryKey: ['logistics', 'assignments', activeScope] as const,
    queryFn: () => apiRequest<AssignmentRow[]>('/logistics/assignments', { scope: activeScope }),
  });

  const ridersQuery = useQuery({
    queryKey: ['logistics', 'riders', activeScope] as const,
    queryFn: () => apiRequest<RiderRow[]>('/logistics/riders', { scope: activeScope }),
    enabled: hasPermission(CAPABILITIES.LOGISTICS_DISPATCH),
  });

  const assignmentDetailQuery = useQuery({
    queryKey: ['logistics', 'assignment', detailAssignmentId, activeScope] as const,
    queryFn: () =>
      apiRequest<{
        id: string;
        deliveryNumber: string;
        status: string;
        deliveryMode: string;
        riderCode?: string | null;
        events?: Array<{ id: string; eventType: string; notes?: string | null; createdAt?: string }>;
      }>(`/logistics/assignments/${detailAssignmentId}`, { scope: activeScope }),
    enabled: Boolean(detailAssignmentId),
  });

  const createRiderMutation = useMutation({
    mutationFn: () =>
      apiRequest('/logistics/riders', {
        method: 'POST',
        body: {
          userId: newRiderUserId.trim(),
          riderCode: newRiderCode.trim(),
          vehicleType: newRiderVehicle,
          homeLocationId: newRiderHomeLoc.trim() || undefined,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setNewRiderUserId('');
      setNewRiderCode('');
      void queryClient.invalidateQueries({ queryKey: ['logistics', 'riders'] });
      toast({ variant: 'success', title: 'Rider profile registered' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Registration failed', description: e instanceof Error ? e.message : '' }),
  });

  const pickedUpMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/logistics/assignments/${assignmentId.trim()}/picked-up`, {
        method: 'POST',
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['logistics', 'assignments'] });
      toast({ variant: 'success', title: 'Parcel marked Picked Up from Source' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Action failed', description: e instanceof Error ? e.message : '' }),
  });

  const reassignMutation = useMutation({
    mutationFn: () => {
      if (!reassignAssignmentId) throw new Error('No assignment selected');
      return apiRequest(`/logistics/assignments/${reassignAssignmentId}/reassign`, {
        method: 'POST',
        body: {
          riderId: reassignRiderId.trim(),
          reason: reassignReason.trim() || undefined,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setReassignAssignmentId(null);
      setReassignRiderId('');
      setReassignReason('');
      void queryClient.invalidateQueries({ queryKey: ['logistics'] });
      toast({ variant: 'success', title: 'Delivery reassigned to rider' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Reassign failed', description: e instanceof Error ? e.message : '' }),
  });

  const assignMutation = useMutation({
    mutationFn: () =>
      apiRequest('/logistics/assignments', {
        method: 'POST',
        body: {
          fulfillmentId: fulfillmentId.trim(),
          riderId: riderId.trim() || undefined,
          deliveryMode,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setFulfillmentId('');
      void queryClient.invalidateQueries({ queryKey: ['logistics', 'assignments'] });
      toast({ variant: 'success', title: 'Delivery assignment created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Assignment failed', description: e instanceof Error ? e.message : '' }),
  });

  const outForDeliveryMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/logistics/assignments/${assignmentId.trim()}/out-for-delivery`, {
        method: 'POST',
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['logistics', 'assignments'] });
      toast({ variant: 'success', title: 'Marked Out for Delivery' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Action failed', description: e instanceof Error ? e.message : '' }),
  });

  const sendLocationMutation = useMutation({
    mutationFn: async () => {
      if (!assignmentId.trim()) throw new Error('Select or enter your active assignment ID first.');
      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        throw new Error('Browser geolocation is not available on this device.');
      }
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10_000,
        });
      });
      setLocationSharingActive(true);
      return apiRequest(`/logistics/assignments/${assignmentId.trim()}/location`, {
        method: 'POST',
        body: { latitude: pos.coords.latitude, longitude: pos.coords.longitude },
        scope: activeScope,
      });
    },
    onSuccess: () => toast({ variant: 'success', title: 'Active delivery GPS ping sent' }),
    onError: (e) => {
      setLocationSharingActive(false);
      toast({ variant: 'error', title: 'GPS update failed', description: e instanceof Error ? e.message : '' });
    },
  });

  const completeMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/logistics/assignments/${assignmentId.trim()}/complete`, {
        method: 'POST',
        body: { proofType, proofReference: proofRef.trim() },
        scope: activeScope,
      }),
    onSuccess: () => {
      setLocationSharingActive(false);
      setProofRef('');
      void queryClient.invalidateQueries({ queryKey: ['logistics', 'assignments'] });
      toast({ variant: 'success', title: 'Delivery completed — location sharing stopped' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Completion failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateRiderMutation = useMutation({
    mutationFn: () => {
      if (!editRider) throw new Error('No rider selected');
      return apiRequest(`/logistics/riders/${editRider.id}`, {
        method: 'PATCH',
        body: {
          vehicleType: editVehicleType,
          vehicleRegNo: editVehicleRegNo.trim() || undefined,
          homeLocationId: editHomeLocId.trim() || undefined,
          availabilityStatus: editAvailability,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditRider(null);
      void queryClient.invalidateQueries({ queryKey: ['logistics', 'riders'] });
      toast({ variant: 'success', title: 'Rider profile updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateRiderMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/logistics/riders/${id}`, {
        method: 'DELETE',
        scope: activeScope,
      }),
    onSuccess: () => {
      setDeactivateRiderId(null);
      void queryClient.invalidateQueries({ queryKey: ['logistics', 'riders'] });
      toast({ variant: 'success', title: 'Rider suspended' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Deactivation failed', description: e instanceof Error ? e.message : '' }),
  });

  const failMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/logistics/assignments/${assignmentId.trim()}/fail`, {
        method: 'POST',
        body: { reason: failReason.trim() },
        scope: activeScope,
      }),
    onSuccess: () => {
      setLocationSharingActive(false);
      setFailReason('');
      void queryClient.invalidateQueries({ queryKey: ['logistics', 'assignments'] });
      toast({ variant: 'success', title: 'Failed delivery recorded (return-to-warehouse)' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const assignments = Array.isArray(assignmentsQuery.data?.data) ? assignmentsQuery.data.data : [];
  const riders = Array.isArray(ridersQuery.data?.data) ? ridersQuery.data.data : [];

  const assignmentCols: DataTableColumn<AssignmentRow>[] = [
    { id: 'num', header: 'Delivery #', accessor: (r) => <span className="font-mono text-xs">{r.deliveryNumber}</span> },
    { id: 'rider', header: 'Rider', accessor: (r) => <span className="font-mono text-xs">{r.riderCode || 'Unassigned'}</span> },
    { id: 'mode', header: 'Mode', accessor: (r) => r.deliveryMode },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant="brand">{r.status}</Badge> },
    { id: 'time', header: 'Created', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setAssignmentId(r.id)}>
            Select
          </Button>
          <Button variant="outline" size="sm" onClick={() => setDetailAssignmentId(r.id)}>
            Events
          </Button>
          {canDispatch && !['DELIVERED', 'CANCELLED', 'RETURNED_TO_WAREHOUSE'].includes(r.status) ? (
            <Button variant="outline" size="sm" onClick={() => setReassignAssignmentId(r.id)}>
              Reassign
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const canDispatch = hasPermission(CAPABILITIES.LOGISTICS_DISPATCH);
  const canDeliver = hasPermission(CAPABILITIES.LOGISTICS_DELIVER);
  const hasActions = canDispatch || canDeliver;

  const riderCols: DataTableColumn<RiderRow>[] = [
    { id: 'code', header: 'Rider Code', accessor: (r) => <span className="font-mono text-xs">{r.riderCode}</span> },
    { id: 'name', header: 'Name', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.fullName || '—'}</span> },
    { id: 'veh', header: 'Vehicle', accessor: (r) => r.vehicleType },
    { id: 'status', header: 'Availability', accessor: (r) => <Badge variant={r.availabilityStatus === 'AVAILABLE' ? 'positive' : r.availabilityStatus === 'SUSPENDED' ? 'danger' : 'warning'}>{r.availabilityStatus}</Badge> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) =>
        canDispatch ? (
          <div className="flex flex-wrap gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditRider(r);
                setEditVehicleType(r.vehicleType);
                setEditVehicleRegNo(r.vehicleRegNo || '');
                setEditHomeLocId(r.homeLocationId || '');
                setEditAvailability(r.availabilityStatus);
              }}
            >
              Edit
            </Button>
            {r.availabilityStatus !== 'SUSPENDED' ? (
              <Button variant="danger" size="sm" onClick={() => setDeactivateRiderId(r.id)}>
                Suspend
              </Button>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const pagedAssignments = paginateRows(
    assignments,
    assignPager.page,
    assignPager.limit,
    assignPager.search,
    (r) => `${r.deliveryNumber} ${r.riderCode ?? ''} ${r.deliveryMode} ${r.status}`,
  );
  const pagedRiders = paginateRows(
    riders,
    riderPager.page,
    riderPager.limit,
    riderPager.search,
    (r) => `${r.riderCode} ${r.fullName ?? ''} ${r.vehicleType} ${r.availabilityStatus}`,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Logistics Dispatch &amp; Mobile Rider Console
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            GPS updates are strictly opt-in and active ONLY during an authorized active delivery
            assignment—never continuous background tracking.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="info" className="tabular-nums">
            {assignments.length} Assignments
          </Badge>
          {locationSharingActive ? (
            <Badge variant="brand">
              <Navigation className="mr-1 h-3 w-3" aria-hidden="true" />
              Active Delivery Tracking ON
            </Badge>
          ) : null}
        </div>
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'assignments', label: 'Delivery Assignments', badge: assignments.length },
          ...(canDispatch ? [{ id: 'riders', label: 'Rider Roster', badge: riders.length }] : []),
        ]}
      />

      <div className={hasActions ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
        <div className={hasActions ? 'lg:col-span-2' : undefined}>
          {tab === 'assignments' ? (
            <DataTable
              columns={assignmentCols}
              rows={pagedAssignments.pageRows}
              getRowId={(r) => r.id}
              isLoading={assignmentsQuery.isLoading}
              searchValue={assignPager.search}
              onSearchChange={assignPager.setSearch}
              searchPlaceholder="Search delivery #, rider, mode, status..."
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
                      'delivery-assignments.csv',
                      ['Delivery #', 'Rider', 'Mode', 'Status', 'Created'],
                      assignments.map((r) => [r.deliveryNumber, r.riderCode || 'Unassigned', r.deliveryMode, r.status, r.createdAt]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No delivery assignments yet"
            />
          ) : (
            <DataTable
              columns={riderCols}
              rows={pagedRiders.pageRows}
              getRowId={(r) => r.id}
              isLoading={ridersQuery.isLoading}
              searchValue={riderPager.search}
              onSearchChange={riderPager.setSearch}
              searchPlaceholder="Search rider code, name, vehicle..."
              page={riderPager.page}
              totalPages={pagedRiders.totalPages}
              totalItems={pagedRiders.totalItems}
              onPageChange={riderPager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'riders.csv',
                      ['Rider Code', 'Name', 'Vehicle', 'Availability'],
                      riders.map((r) => [r.riderCode, r.fullName || '', r.vehicleType, r.availabilityStatus]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No delivery riders registered yet"
            />
          )}
        </div>

        {hasActions ? (
          <div className="space-y-5 lg:sticky lg:top-20 lg:h-fit">
            {canDispatch && tab === 'riders' ? (
              <Card>
                <CardHeader>
                  <CardTitle>Register Rider Profile</CardTitle>
                  <CardDescription className="font-mono">POST /api/v1/logistics/riders</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <FormField id="nr-uid" label="Rider User UUID" required>
                    <Input id="nr-uid" className="font-mono" value={newRiderUserId} onChange={(e) => setNewRiderUserId(e.target.value)} />
                  </FormField>
                  <FormField id="nr-code" label="Rider Code" required>
                    <Input id="nr-code" className="font-mono" value={newRiderCode} onChange={(e) => setNewRiderCode(e.target.value)} placeholder="RDR-DHK-02" />
                  </FormField>
                  <FormField id="nr-veh" label="Vehicle Type" required>
                    <Select
                      id="nr-veh"
                      value={newRiderVehicle}
                      onChange={(e) => setNewRiderVehicle(e.target.value)}
                      options={[
                        { value: 'BICYCLE', label: 'Bicycle' },
                        { value: 'MOTORBIKE', label: 'Motorbike' },
                        { value: 'VAN', label: 'Van' },
                        { value: 'ON_FOOT', label: 'On Foot' },
                      ]}
                    />
                  </FormField>
                  <FormField id="nr-loc" label="Home Location">
                    <EntitySelect
                      id="nr-loc"
                      endpoint="/organizations/locations"
                      value={newRiderHomeLoc}
                      onChange={setNewRiderHomeLoc}
                      placeholder="Select home location..."
                    />
                  </FormField>
                  <Button
                    variant="primary"
                    className="w-full"
                    disabled={!newRiderUserId.trim() || !newRiderCode.trim()}
                    onClick={() => createRiderMutation.mutate()}
                    isLoading={createRiderMutation.isPending}
                  >
                    Register Rider
                  </Button>
                </CardContent>
              </Card>
            ) : null}

            {canDispatch && tab === 'assignments' ? (
              <Card>
                <CardHeader>
                  <CardTitle>Dispatch Assignment</CardTitle>
                  <CardDescription className="font-mono">POST /api/v1/logistics/assignments</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <FormField id="lg-ff" label="Fulfillment" required>
                    <EntitySelect<{ id: string; fulfillmentNumber: string; orderNumber?: string; status?: string }>
                      id="lg-ff"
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
                  <FormField id="lg-rider" label="Rider Profile">
                    <EntitySelect<RiderRow>
                      id="lg-rider"
                      endpoint="/logistics/riders"
                      value={riderId}
                      onChange={setRiderId}
                      placeholder="Select rider..."
                      mapItem={(r) => ({
                        value: r.id,
                        label: r.riderCode,
                        sublabel: [r.fullName, r.availabilityStatus].filter(Boolean).join(' · '),
                      })}
                    />
                  </FormField>
                  <FormField id="lg-mode" label="Delivery Mode" required>
                    <Select
                      id="lg-mode"
                      value={deliveryMode}
                      onChange={(e) => setDeliveryMode(e.target.value)}
                      options={[
                        { value: 'STANDARD', label: 'Standard' },
                        { value: 'EXPRESS', label: 'Express' },
                        { value: 'PICKUP_POINT', label: 'Pickup Point' },
                      ]}
                    />
                  </FormField>
                  <Button
                    variant="primary"
                    className="w-full"
                    disabled={!fulfillmentId.trim()}
                    onClick={() => assignMutation.mutate()}
                    isLoading={assignMutation.isPending}
                  >
                    Assign Delivery
                  </Button>
                </CardContent>
              </Card>
            ) : null}

            {canDeliver ? (
              <Card>
                <CardHeader>
                  <CardTitle>Rider Mobile Delivery Controls</CardTitle>
                  <CardDescription>
                    Large touch targets for active rider deliveries. Explicit click required for GPS ping.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <FormField id="rd-asgn" label="Assigned Delivery UUID" required>
                    <Input
                      id="rd-asgn"
                      className="font-mono"
                      value={assignmentId}
                      onChange={(e) => setAssignmentId(e.target.value)}
                      placeholder="Select from table or enter active delivery UUID"
                    />
                  </FormField>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <Button
                      size="touch"
                      variant="outline"
                      disabled={!assignmentId.trim()}
                      onClick={() => pickedUpMutation.mutate()}
                      isLoading={pickedUpMutation.isPending}
                    >
                      Picked Up
                    </Button>
                    <Button
                      size="touch"
                      variant="outline"
                      disabled={!assignmentId.trim()}
                      onClick={() => outForDeliveryMutation.mutate()}
                      isLoading={outForDeliveryMutation.isPending}
                    >
                      Out for Delivery
                    </Button>
                    <Button
                      size="touch"
                      variant="primary"
                      disabled={!assignmentId.trim()}
                      onClick={() => sendLocationMutation.mutate()}
                      isLoading={sendLocationMutation.isPending}
                    >
                      <MapPin className="h-4 w-4" aria-hidden="true" />
                      GPS Ping
                    </Button>
                  </div>

                  <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                    <FormField id="rd-proof-type" label="Proof Type" required>
                      <Select
                        id="rd-proof-type"
                        value={proofType}
                        onChange={(e) =>
                          setProofType(
                            e.target.value as 'OTP' | 'SIGNATURE' | 'PHOTO' | 'PICKUP_VERIFICATION',
                          )
                        }
                        options={[
                          { value: 'OTP', label: 'Customer OTP' },
                          { value: 'SIGNATURE', label: 'Recipient Signature' },
                          { value: 'PHOTO', label: 'Delivery Photo' },
                          { value: 'PICKUP_VERIFICATION', label: 'Pickup Verification' },
                        ]}
                      />
                    </FormField>
                    <FormField id="rd-proof" label="Proof of Delivery Reference (OTP / Photo Ref)">
                      <Input id="rd-proof" className="font-mono" value={proofRef} onChange={(e) => setProofRef(e.target.value)} />
                    </FormField>
                    <Button
                      size="touch"
                      variant="primary"
                      className="w-full"
                      disabled={!assignmentId.trim() || !proofRef.trim()}
                      onClick={() => completeMutation.mutate()}
                      isLoading={completeMutation.isPending}
                    >
                      Complete Delivery
                    </Button>
                  </div>

                  <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                    <FormField id="rd-fail" label="Failed Delivery Reason">
                      <Input id="rd-fail" value={failReason} onChange={(e) => setFailReason(e.target.value)} />
                    </FormField>
                    <Button
                      size="touch"
                      variant="danger"
                      className="w-full"
                      disabled={!assignmentId.trim() || !failReason.trim()}
                      onClick={() => failMutation.mutate()}
                      isLoading={failMutation.isPending}
                    >
                      Report Failed Delivery
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ) : null}
          </div>
        ) : null}
      </div>

      <Dialog
        open={Boolean(editRider)}
        onClose={() => setEditRider(null)}
        title={`Edit Rider — ${editRider?.riderCode ?? ''}`}
        description="Update vehicle details, home location, or availability status."
        footer={
          <>
            <Button variant="outline" onClick={() => setEditRider(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => updateRiderMutation.mutate()}
              isLoading={updateRiderMutation.isPending}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="er-veh" label="Vehicle Type" required>
            <Select
              id="er-veh"
              value={editVehicleType}
              onChange={(e) => setEditVehicleType(e.target.value)}
              options={[
                { value: 'BICYCLE', label: 'Bicycle' },
                { value: 'MOTORBIKE', label: 'Motorbike' },
                { value: 'VAN', label: 'Van' },
                { value: 'ON_FOOT', label: 'On Foot' },
              ]}
            />
          </FormField>
          <FormField id="er-reg" label="Vehicle Registration #">
            <Input id="er-reg" className="font-mono" value={editVehicleRegNo} onChange={(e) => setEditVehicleRegNo(e.target.value)} />
          </FormField>
          <FormField id="er-loc" label="Home Location">
            <EntitySelect
              id="er-loc"
              endpoint="/organizations/locations"
              value={editHomeLocId}
              onChange={setEditHomeLocId}
              placeholder="Select home location..."
            />
          </FormField>
          <FormField id="er-avail" label="Availability Status" required>
            <Select
              id="er-avail"
              value={editAvailability}
              onChange={(e) => setEditAvailability(e.target.value)}
              options={[
                { value: 'AVAILABLE', label: 'Available' },
                { value: 'OFFLINE', label: 'Offline' },
                { value: 'ON_DELIVERY', label: 'On Delivery' },
                { value: 'SUSPENDED', label: 'Suspended' },
              ]}
            />
          </FormField>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deactivateRiderId)}
        onClose={() => setDeactivateRiderId(null)}
        title="Suspend Rider Profile?"
        description="Suspending prevents new delivery assignments. Blocked if the rider has active deliveries."
        confirmLabel="Suspend Rider"
        destructive
        isSubmitting={deactivateRiderMutation.isPending}
        onConfirm={() => {
          if (deactivateRiderId) deactivateRiderMutation.mutate(deactivateRiderId);
        }}
      />

      <Dialog
        open={Boolean(detailAssignmentId)}
        onClose={() => setDetailAssignmentId(null)}
        title={`Delivery Events — ${assignmentDetailQuery.data?.data?.deliveryNumber ?? ''}`}
        description="Chronological delivery lifecycle audit trail."
      >
        {assignmentDetailQuery.isLoading ? (
          <p className="text-xs text-[var(--text-secondary)]">Loading delivery events...</p>
        ) : (
          <div className="space-y-2 text-xs">
            {(assignmentDetailQuery.data?.data?.events ?? []).map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2"
              >
                <div>
                  <Badge variant="brand">{ev.eventType}</Badge>
                  {ev.notes ? <p className="mt-1 text-[var(--text-secondary)]">{ev.notes}</p> : null}
                </div>
                <span className="tabular-nums text-[var(--text-secondary)]">{formatDateTime(ev.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      <Dialog
        open={Boolean(reassignAssignmentId)}
        onClose={() => setReassignAssignmentId(null)}
        title="Reassign Delivery to Rider"
        description="Frees the previous rider and assigns the selected rider."
        footer={
          <>
            <Button variant="outline" onClick={() => setReassignAssignmentId(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={!reassignRiderId.trim()}
              onClick={() => reassignMutation.mutate()}
              isLoading={reassignMutation.isPending}
            >
              Confirm Reassign
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="ra-rid" label="New Rider Profile" required>
            <EntitySelect<RiderRow>
              id="ra-rid"
              endpoint="/logistics/riders"
              value={reassignRiderId}
              onChange={setReassignRiderId}
              placeholder="Select rider..."
              mapItem={(r) => ({
                value: r.id,
                label: r.riderCode,
                sublabel: [r.fullName, r.availabilityStatus].filter(Boolean).join(' · '),
              })}
            />
          </FormField>
          <FormField id="ra-rsn" label="Reason">
            <Input id="ra-rsn" value={reassignReason} onChange={(e) => setReassignReason(e.target.value)} />
          </FormField>
        </div>
      </Dialog>
    </div>
  );
}

export default function ErpLogisticsPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          anyOf: [CAPABILITIES.LOGISTICS_DISPATCH, CAPABILITIES.LOGISTICS_DELIVER, CAPABILITIES.LOGISTICS_TRACK],
        },
        allowedScopes: ['LOCATION', 'ORGANIZATION', 'RIDER_ASSIGNED', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="logistics:dispatch OR logistics:deliver OR logistics:track"
    >
      <ErpLogisticsContent />
    </RouteGuard>
  );
}
