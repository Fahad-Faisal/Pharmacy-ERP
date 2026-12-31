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
import { Dialog } from '@/components/ui/dialog';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { apiRequest } from '@/lib/api/client';
import { IdempotencyIntentController } from '@/lib/api/idempotency';
import type { InventoryBalanceRecord } from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { extractMeta, paginateRows } from '@/features/ops-supply/table-helpers';
import { formatDate, formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface BinRow {
  id: string;
  locationName?: string;
  binCode: string;
  zoneType: string;
  isActive: boolean;
}

interface BatchRow {
  id: string;
  sku?: string;
  brandName?: string;
  batchNumber: string;
  expiryDate: string;
  unitCost: string;
  recallStatus: string;
}

interface ReservationRow {
  id: string;
  brandName?: string;
  batchNumber?: string;
  locationName?: string;
  reservedQty: string;
  status: string;
  expiresAt?: string;
}

interface TransferRow {
  id: string;
  transferNumber: string;
  fromLocationName?: string;
  toLocationName?: string;
  status: string;
  createdAt?: string;
}

interface AdjustmentRow {
  id: string;
  adjustmentNumber: string;
  locationName?: string;
  adjustmentType: string;
  qtyDelta: string;
  reason: string;
  status: string;
  createdAt?: string;
}

interface LedgerRow {
  id: string;
  brandName?: string;
  batchNumber?: string;
  locationName?: string;
  movementType: string;
  qtyDeltaAvailable: string;
  qtyDeltaReserved?: string;
  referenceType: string;
  createdAt?: string;
}

interface ReconcileResult {
  balanceId: string;
  reconciled: boolean;
  availableQty?: string;
  ledgerAvailable?: string;
  reservedQty?: string;
  ledgerReserved?: string;
  quarantinedQty?: string;
  ledgerQuarantined?: string;
}

function ErpInventoryContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const scopeKey = { orgId: activeScope.organizationId, locId: activeScope.locationId };
  const receiptIdem = React.useRef(new IdempotencyIntentController());

  const [tab, setTab] = React.useState('balances');
  const [expiringDays, setExpiringDays] = React.useState('');
  const balPager = usePaginated({ initialLimit: 20 });
  const ledgerPager = usePaginated({ initialLimit: 25 });
  const subPager = usePaginated({ initialLimit: 15 });
  const [quarantineBatchId, setQuarantineBatchId] = React.useState<string | null>(null);
  const [reconcileResult, setReconcileResult] = React.useState<ReconcileResult | null>(null);

  // Receive Stock form
  const [locationId, setLocationId] = React.useState('');
  const [productId, setProductId] = React.useState('');
  const [batchNumber, setBatchNumber] = React.useState('');
  const [expiryDate, setExpiryDate] = React.useState('');
  const [unitCost, setUnitCost] = React.useState('');
  const [quantity, setQuantity] = React.useState('');
  const [ownerOrganizationId, setOwnerOrganizationId] = React.useState('');
  const [ownershipType, setOwnershipType] = React.useState<'COMPANY_OWNED' | 'PARTNER_OWNED'>('COMPANY_OWNED');

  // Create Bin form
  const [binLocId, setBinLocId] = React.useState('');
  const [binCode, setBinCode] = React.useState('');
  const [binZone, setBinZone] = React.useState('STANDARD');

  // Create Transfer form
  const [trfFromLoc, setTrfFromLoc] = React.useState('');
  const [trfToLoc, setTrfToLoc] = React.useState('');
  const [trfProdId, setTrfProdId] = React.useState('');
  const [trfBatchId, setTrfBatchId] = React.useState('');
  const [trfOwnerOrg, setTrfOwnerOrg] = React.useState('');
  const [trfQty, setTrfQty] = React.useState('');

  // Request Adjustment form
  const [adjBalId, setAdjBalId] = React.useState('');
  const [adjType, setAdjType] = React.useState('CORRECTION');
  const [adjDelta, setAdjDelta] = React.useState('');
  const [adjReason, setAdjReason] = React.useState('');

  const canReceive = hasPermission(CAPABILITIES.INVENTORY_RECEIVE);
  const canManage = hasPermission(CAPABILITIES.INVENTORY_MANAGE);
  const canReserve = hasPermission(CAPABILITIES.INVENTORY_RESERVE);
  const canTransfer = hasPermission(CAPABILITIES.INVENTORY_TRANSFER);
  const canRequestAdj = hasPermission(CAPABILITIES.INVENTORY_ADJUST_REQUEST);
  const canApproveAdj = hasPermission(CAPABILITIES.INVENTORY_ADJUST_APPROVE);
  const canRecall = hasPermission(CAPABILITIES.INVENTORY_RECALL);

  const inventoryQuery = useQuery({
    queryKey: queryKeys.inventory.balances(scopeKey, {
      expiringWithinDays: expiringDays || undefined,
      page: balPager.page,
      limit: balPager.limit,
    }),
    queryFn: () =>
      apiRequest<{ items?: InventoryBalanceRecord[]; meta?: { totalItems?: number; totalPages?: number } } | InventoryBalanceRecord[]>('/inventory', {
        query: {
          expiringWithinDays: expiringDays ? Number(expiringDays) : undefined,
          page: balPager.page,
          limit: balPager.limit,
        },
        scope: activeScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const binsQuery = useQuery({
    queryKey: ['inventory', 'bins', activeScope] as const,
    queryFn: () => apiRequest<BinRow[]>('/inventory/bins', { scope: activeScope }),
    enabled: tab === 'bins',
  });

  const batchesQuery = useQuery({
    queryKey: ['inventory', 'batches', activeScope] as const,
    queryFn: () => apiRequest<BatchRow[]>('/inventory/batches', { scope: activeScope }),
    enabled: tab === 'batches',
  });

  const reservationsQuery = useQuery({
    queryKey: ['inventory', 'reservations', activeScope] as const,
    queryFn: () => apiRequest<ReservationRow[]>('/inventory/reservations', { scope: activeScope }),
    enabled: tab === 'reservations',
  });

  const transfersQuery = useQuery({
    queryKey: ['inventory', 'transfers', activeScope] as const,
    queryFn: () => apiRequest<TransferRow[]>('/inventory/transfers', { scope: activeScope }),
    enabled: tab === 'transfers',
  });

  const adjustmentsQuery = useQuery({
    queryKey: ['inventory', 'adjustments', activeScope] as const,
    queryFn: () => apiRequest<AdjustmentRow[]>('/inventory/adjustments', { scope: activeScope }),
    enabled: tab === 'adjustments',
  });

  const ledgerQuery = useQuery({
    queryKey: ['inventory', 'ledger', activeScope, ledgerPager.page, ledgerPager.limit] as const,
    queryFn: () =>
      apiRequest<{ items?: LedgerRow[]; meta?: { totalItems?: number; totalPages?: number } } | LedgerRow[]>('/inventory/ledger', {
        query: { page: ledgerPager.page, limit: ledgerPager.limit },
        scope: activeScope,
      }),
    enabled: tab === 'ledger',
  });

  const receiveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        locationId: locationId.trim(),
        productId: productId.trim(),
        batchNumber: batchNumber.trim(),
        expiryDate,
        unitCost: unitCost.trim(),
        quantity: quantity.trim(),
        ownerOrganizationId: ownerOrganizationId.trim(),
        ownershipType,
        referenceType: 'MANUAL_RECEIPT',
        referenceId: crypto.randomUUID(),
      };
      return apiRequest('/inventory/receipts', {
        method: 'POST',
        body: payload,
        idempotencyKey: receiptIdem.current.getKeyForPayload(payload),
        scope: activeScope,
      });
    },
    onSuccess: () => {
      receiptIdem.current.markSucceeded();
      setBatchNumber('');
      setQuantity('');
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      toast({ variant: 'success', title: 'Stock receipt posted to append-only ledger' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Receipt failed', description: e instanceof Error ? e.message : '' }),
  });

  const reconcileMutation = useMutation({
    mutationFn: (balanceId: string) =>
      apiRequest<ReconcileResult>(`/inventory/balances/${balanceId}/reconcile`, {
        scope: activeScope,
      }),
    onSuccess: (res) => {
      if (res.data) setReconcileResult(res.data);
    },
    onError: (e) => toast({ variant: 'error', title: 'Reconciliation failed', description: e instanceof Error ? e.message : '' }),
  });

  const createBinMutation = useMutation({
    mutationFn: () =>
      apiRequest('/inventory/bins', {
        method: 'POST',
        body: { locationId: binLocId.trim(), binCode: binCode.trim(), zoneType: binZone },
        scope: activeScope,
      }),
    onSuccess: () => {
      setBinCode('');
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'bins'] });
      toast({ variant: 'success', title: 'Warehouse bin created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const releaseReservationMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/inventory/reservations/${id}/release`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      toast({ variant: 'success', title: 'Stock reservation released' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Release failed', description: e instanceof Error ? e.message : '' }),
  });

  const releaseExpiredMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ releasedCount: number }>('/inventory/reservations/release-expired', {
        method: 'POST',
        scope: activeScope,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      toast({
        variant: 'success',
        title: `Released ${res.data?.releasedCount ?? 0} expired reservations`,
      });
    },
    onError: (e) => toast({ variant: 'error', title: 'Release failed', description: e instanceof Error ? e.message : '' }),
  });

  const createTransferMutation = useMutation({
    mutationFn: () =>
      apiRequest('/inventory/transfers', {
        method: 'POST',
        body: {
          fromLocationId: trfFromLoc.trim(),
          toLocationId: trfToLoc.trim(),
          productId: trfProdId.trim(),
          batchId: trfBatchId.trim(),
          ownerOrganizationId: trfOwnerOrg.trim(),
          quantity: trfQty.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setTrfQty('');
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      toast({ variant: 'success', title: 'Stock transfer dispatched' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Transfer failed', description: e instanceof Error ? e.message : '' }),
  });

  const receiveTransferMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/inventory/transfers/${id}/receive`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      toast({ variant: 'success', title: 'Stock transfer received' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Receive failed', description: e instanceof Error ? e.message : '' }),
  });

  const requestAdjMutation = useMutation({
    mutationFn: () =>
      apiRequest('/inventory/adjustments', {
        method: 'POST',
        body: {
          inventoryBalanceId: adjBalId.trim(),
          adjustmentType: adjType,
          qtyDelta: adjDelta.trim(),
          reason: adjReason.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setAdjDelta('');
      setAdjReason('');
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'adjustments'] });
      toast({ variant: 'success', title: 'Stock adjustment requested (pending maker-checker approval)' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Request failed', description: e instanceof Error ? e.message : '' }),
  });

  const approveAdjMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/inventory/adjustments/${id}/approve`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      toast({ variant: 'success', title: 'Stock adjustment approved and posted' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Approval failed', description: e instanceof Error ? e.message : '' }),
  });

  const rejectAdjMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/inventory/adjustments/${id}/reject`, {
        method: 'POST',
        body: { reason: 'Rejected by approver' },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'adjustments'] });
      toast({ variant: 'success', title: 'Stock adjustment rejected' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Reject failed', description: e instanceof Error ? e.message : '' }),
  });

  const quarantineMutation = useMutation({
    mutationFn: ({ batchId, reason }: { batchId: string; reason: string }) =>
      apiRequest(`/inventory/batches/${batchId}/quarantine`, {
        method: 'POST',
        body: { status: 'QUARANTINED', reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setQuarantineBatchId(null);
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
      toast({ variant: 'success', title: 'Batch quarantined from FEFO allocation' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Quarantine failed', description: e instanceof Error ? e.message : '' }),
  });

  const balances: InventoryBalanceRecord[] = Array.isArray(inventoryQuery.data?.data)
    ? inventoryQuery.data.data
    : (inventoryQuery.data?.data?.items ?? []);
  const bins = Array.isArray(binsQuery.data?.data) ? binsQuery.data.data : [];
  const batches = Array.isArray(batchesQuery.data?.data) ? batchesQuery.data.data : [];
  const reservations = Array.isArray(reservationsQuery.data?.data) ? reservationsQuery.data.data : [];
  const transfers = Array.isArray(transfersQuery.data?.data) ? transfersQuery.data.data : [];
  const adjustments = Array.isArray(adjustmentsQuery.data?.data) ? adjustmentsQuery.data.data : [];
  const ledger: LedgerRow[] = Array.isArray(ledgerQuery.data?.data)
    ? ledgerQuery.data.data
    : (ledgerQuery.data?.data?.items ?? []);

  const balanceCols: DataTableColumn<InventoryBalanceRecord>[] = [
    {
      id: 'prod',
      header: 'Product / Batch',
      accessor: (r) => (
        <div className="flex flex-col">
          <span className="font-semibold text-[var(--text-primary)]">{r.brandName || r.productId.slice(0, 8)}</span>
          <span className="font-mono text-[11px] text-[var(--text-secondary)]">{r.batchNumber || '—'}</span>
        </div>
      ),
    },
    {
      id: 'owner',
      header: 'Legal Ownership',
      accessor: (r) => (
        <Badge variant={r.ownershipType === 'PARTNER_OWNED' ? 'warning' : 'brand'}>
          {r.ownershipType || 'OWNED'}
        </Badge>
      ),
    },
    { id: 'avail', header: 'Available', align: 'right', accessor: (r) => <span className="tabular-nums font-mono font-semibold">{r.availableQty}</span> },
    { id: 'res', header: 'Reserved', align: 'right', accessor: (r) => <span className="tabular-nums font-mono">{r.reservedQty}</span> },
    { id: 'exp', header: 'Expiry', accessor: (r) => <span className="tabular-nums">{formatDate(r.expiryDate)}</span> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex flex-wrap gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => reconcileMutation.mutate(r.id)}
            isLoading={reconcileMutation.isPending}
          >
            Reconcile
          </Button>
          {canRecall && r.batchId ? (
            <Button variant="danger" size="sm" onClick={() => setQuarantineBatchId(r.batchId!)}>
              Quarantine
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const binCols: DataTableColumn<BinRow>[] = [
    { id: 'loc', header: 'Location', accessor: (r) => r.locationName || '—' },
    { id: 'code', header: 'Bin Code', accessor: (r) => <span className="font-mono text-xs">{r.binCode}</span> },
    { id: 'zone', header: 'Zone Type', accessor: (r) => <Badge variant="neutral">{r.zoneType}</Badge> },
    { id: 'act', header: 'Status', accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'danger'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
  ];

  const batchCols: DataTableColumn<BatchRow>[] = [
    { id: 'prod', header: 'Product', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.brandName || r.sku || '—'}</span> },
    { id: 'num', header: 'Batch #', accessor: (r) => <span className="font-mono text-xs">{r.batchNumber}</span> },
    { id: 'exp', header: 'Expiry', accessor: (r) => <span className="tabular-nums">{formatDate(r.expiryDate)}</span> },
    { id: 'status', header: 'Recall Status', accessor: (r) => <Badge variant={r.recallStatus === 'CLEAR' ? 'positive' : 'danger'}>{r.recallStatus}</Badge> },
    {
      id: 'act',
      header: 'Safety',
      accessor: (r) =>
        canRecall && r.recallStatus === 'CLEAR' ? (
          <Button variant="danger" size="sm" onClick={() => setQuarantineBatchId(r.id)}>
            Quarantine
          </Button>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const reservationCols: DataTableColumn<ReservationRow>[] = [
    { id: 'prod', header: 'Product / Batch', accessor: (r) => <span className="text-xs font-semibold">{r.brandName} ({r.batchNumber})</span> },
    { id: 'loc', header: 'Location', accessor: (r) => r.locationName || '—' },
    { id: 'qty', header: 'Qty', align: 'right', accessor: (r) => <span className="tabular-nums font-mono">{r.reservedQty}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'ACTIVE' ? 'warning' : 'neutral'}>{r.status}</Badge> },
    { id: 'exp', header: 'Expires', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.expiresAt)}</span> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) =>
        canReserve && r.status === 'ACTIVE' ? (
          <Button variant="outline" size="sm" onClick={() => releaseReservationMutation.mutate(r.id)}>
            Release
          </Button>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const transferCols: DataTableColumn<TransferRow>[] = [
    { id: 'num', header: 'Transfer #', accessor: (r) => <span className="font-mono text-xs">{r.transferNumber}</span> },
    { id: 'from', header: 'From', accessor: (r) => r.fromLocationName || '—' },
    { id: 'to', header: 'To', accessor: (r) => r.toLocationName || '—' },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'RECEIVED' ? 'positive' : 'brand'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) =>
        canTransfer && r.status === 'IN_TRANSIT' ? (
          <Button variant="primary" size="sm" onClick={() => receiveTransferMutation.mutate(r.id)}>
            Receive
          </Button>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const adjustmentCols: DataTableColumn<AdjustmentRow>[] = [
    { id: 'num', header: 'Adjustment #', accessor: (r) => <span className="font-mono text-xs">{r.adjustmentNumber}</span> },
    { id: 'loc', header: 'Location', accessor: (r) => r.locationName || '—' },
    { id: 'type', header: 'Type', accessor: (r) => <Badge variant="neutral">{r.adjustmentType}</Badge> },
    { id: 'delta', header: 'Delta', align: 'right', accessor: (r) => <span className="tabular-nums font-mono font-semibold">{r.qtyDelta}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'POSTED' ? 'positive' : r.status === 'REJECTED' ? 'danger' : 'warning'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) =>
        canApproveAdj && r.status === 'PENDING_APPROVAL' ? (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="primary" size="sm" onClick={() => approveAdjMutation.mutate(r.id)}>
              Approve
            </Button>
            <Button variant="danger" size="sm" onClick={() => rejectAdjMutation.mutate(r.id)}>
              Reject
            </Button>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const ledgerCols: DataTableColumn<LedgerRow>[] = [
    { id: 'time', header: 'Timestamp', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    { id: 'prod', header: 'Product / Batch', accessor: (r) => <span className="text-xs">{r.brandName} ({r.batchNumber})</span> },
    { id: 'loc', header: 'Location', accessor: (r) => r.locationName || '—' },
    { id: 'mv', header: 'Movement', accessor: (r) => <Badge variant="brand">{r.movementType}</Badge> },
    { id: 'avail', header: 'Δ Avail', align: 'right', accessor: (r) => <span className="tabular-nums font-mono">{r.qtyDeltaAvailable}</span> },
    { id: 'ref', header: 'Reference', accessor: (r) => <span className="font-mono text-xs">{r.referenceType}</span> },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Multi-Warehouse Inventory &amp; FEFO Balances
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Balances, bins, batches, reservations, inter-location transfers, maker-checker
            adjustments, and immutable stock ledger.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="info" className="tabular-nums">
            {balances.length} Batch Balances
          </Badge>
          {tab === 'balances' ? (
            <Select
              aria-label="Filter expiring stock"
              value={expiringDays}
              onChange={(e) => setExpiringDays(e.target.value)}
              options={[
                { value: '', label: 'All expiry horizons' },
                { value: '30', label: 'Expiring within 30 days' },
                { value: '90', label: 'Expiring within 90 days' },
                { value: '180', label: 'Expiring within 180 days' },
              ]}
              className="w-52"
            />
          ) : null}
        </div>
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'balances', label: 'Balances', badge: balances.length },
          { id: 'bins', label: 'Bins' },
          { id: 'batches', label: 'Batches' },
          { id: 'reservations', label: 'Reservations' },
          { id: 'transfers', label: 'Transfers' },
          { id: 'adjustments', label: 'Adjustments' },
          { id: 'ledger', label: 'Stock Ledger' },
        ]}
      />

      {tab === 'balances' ? (
        <div className={canReceive ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canReceive ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={balanceCols}
              rows={balances}
              getRowId={(r) => r.id}
              isLoading={inventoryQuery.isLoading}
              page={balPager.page}
              totalPages={extractMeta(inventoryQuery.data?.data)?.totalPages ?? 1}
              totalItems={extractMeta(inventoryQuery.data?.data)?.totalItems ?? balances.length}
              onPageChange={balPager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'inventory-balances.csv',
                      ['Product', 'Batch', 'Ownership', 'Available', 'Reserved', 'Expiry'],
                      balances.map((r) => [r.brandName || r.productId, r.batchNumber || '', r.ownershipType || '', r.availableQty, r.reservedQty, r.expiryDate]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No inventory balances in current scope"
            />
          </div>
          {canReceive ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Receive Batch Stock (Idempotent)</CardTitle>
                <CardDescription>Posts an atomic receipt into the append-only stock ledger.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="inv-loc" label="Warehouse Location" required>
                  <EntitySelect id="inv-loc" endpoint="/organizations/locations" value={locationId} onChange={setLocationId} placeholder="Select warehouse..." />
                </FormField>
                <FormField id="inv-prod" label="Product" required>
                  <EntitySelect id="inv-prod" endpoint="/catalog/products" serverSearch value={productId} onChange={setProductId} placeholder="Select product..." />
                </FormField>
                <FormField id="inv-owner" label="Legal Owner Organization" required>
                  <EntitySelect id="inv-owner" endpoint="/organizations" value={ownerOrganizationId} onChange={setOwnerOrganizationId} placeholder="Select owner organization..." />
                </FormField>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField id="inv-batch" label="Batch Number" required>
                    <Input id="inv-batch" className="font-mono" value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} />
                  </FormField>
                  <FormField id="inv-exp" label="Expiry Date" required>
                    <Input id="inv-exp" type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
                  </FormField>
                </div>
                <FormField id="inv-own-type" label="Ownership Type" required>
                  <Select
                    id="inv-own-type"
                    value={ownershipType}
                    onChange={(e) => setOwnershipType(e.target.value as 'COMPANY_OWNED' | 'PARTNER_OWNED')}
                    options={[
                      { value: 'COMPANY_OWNED', label: 'Company Owned' },
                      { value: 'PARTNER_OWNED', label: 'Partner Owned (Consignment)' },
                    ]}
                  />
                </FormField>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField id="inv-qty" label="Quantity" required>
                    <Input id="inv-qty" className="tabular-nums" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="100" />
                  </FormField>
                  <FormField id="inv-cost" label="Unit Cost (BDT)" required>
                    <Input id="inv-cost" className="tabular-nums" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} placeholder="45.50" />
                  </FormField>
                </div>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!locationId || !productId || !batchNumber || !expiryDate || !quantity || !unitCost || !ownerOrganizationId}
                  onClick={() => receiveMutation.mutate()}
                  isLoading={receiveMutation.isPending}
                >
                  Post Stock Receipt
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'bins' ? (
        <div className={canManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManage ? 'lg:col-span-2' : undefined}>
            {(() => {
              const p = paginateRows(bins, subPager.page, subPager.limit, subPager.search, (r) => `${r.binCode} ${r.locationName ?? ''} ${r.zoneType}`);
              return (
                <DataTable
                  columns={binCols}
                  rows={p.pageRows}
                  getRowId={(r) => r.id}
                  isLoading={binsQuery.isLoading}
                  searchValue={subPager.search}
                  onSearchChange={subPager.setSearch}
                  page={subPager.page}
                  totalPages={p.totalPages}
                  totalItems={p.totalItems}
                  onPageChange={subPager.setPage}
                  toolbarExtra={
                    <Button variant="outline" size="sm" onClick={() => downloadCsv('warehouse-bins.csv', ['Location', 'Bin Code', 'Zone', 'Active'], bins.map((r) => [r.locationName || '', r.binCode, r.zoneType, r.isActive ? 'ACTIVE' : 'INACTIVE']))}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                    </Button>
                  }
                  emptyTitle="No warehouse bins yet"
                />
              );
            })()}
          </div>
          {canManage ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader><CardTitle>Create Warehouse Bin</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="bin-loc" label="Location" required>
                  <EntitySelect id="bin-loc" endpoint="/organizations/locations" value={binLocId} onChange={setBinLocId} placeholder="Select location..." />
                </FormField>
                <FormField id="bin-code" label="Bin Code" required>
                  <Input id="bin-code" className="font-mono" value={binCode} onChange={(e) => setBinCode(e.target.value)} placeholder="A-01-R1" />
                </FormField>
                <FormField id="bin-zone" label="Zone Type" required>
                  <Select
                    id="bin-zone"
                    value={binZone}
                    onChange={(e) => setBinZone(e.target.value)}
                    options={[
                      { value: 'STANDARD', label: 'Standard' },
                      { value: 'COLD_CHAIN', label: 'Cold Chain' },
                      { value: 'CONTROLLED', label: 'Controlled' },
                      { value: 'QUARANTINE', label: 'Quarantine' },
                      { value: 'DAMAGED', label: 'Damaged' },
                      { value: 'DISPATCH_STAGING', label: 'Dispatch Staging' },
                    ]}
                  />
                </FormField>
                <Button variant="primary" className="w-full" disabled={!binLocId || !binCode} onClick={() => createBinMutation.mutate()} isLoading={createBinMutation.isPending}>
                  Create Bin
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'batches' ? (
        <DataTable columns={batchCols} rows={batches} getRowId={(r) => r.id} isLoading={batchesQuery.isLoading} emptyTitle="No product batches yet" />
      ) : null}

      {tab === 'reservations' ? (
        <div className="space-y-3">
          {canReserve ? (
            <div className="flex justify-end">
              <Button variant="outline" size="sm" onClick={() => releaseExpiredMutation.mutate()} isLoading={releaseExpiredMutation.isPending}>
                Release Expired Reservations
              </Button>
            </div>
          ) : null}
          <DataTable columns={reservationCols} rows={reservations} getRowId={(r) => r.id} isLoading={reservationsQuery.isLoading} emptyTitle="No stock reservations" />
        </div>
      ) : null}

      {tab === 'transfers' ? (
        <div className={canTransfer ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canTransfer ? 'lg:col-span-2' : undefined}>
            {(() => {
              const p = paginateRows(transfers, subPager.page, subPager.limit, subPager.search, (r) => `${r.transferNumber} ${r.fromLocationName ?? ''} ${r.toLocationName ?? ''} ${r.status}`);
              return (
                <DataTable
                  columns={transferCols}
                  rows={p.pageRows}
                  getRowId={(r) => r.id}
                  isLoading={transfersQuery.isLoading}
                  searchValue={subPager.search}
                  onSearchChange={subPager.setSearch}
                  page={subPager.page}
                  totalPages={p.totalPages}
                  totalItems={p.totalItems}
                  onPageChange={subPager.setPage}
                  toolbarExtra={
                    <Button variant="outline" size="sm" onClick={() => downloadCsv('stock-transfers.csv', ['Transfer #', 'From', 'To', 'Status'], transfers.map((r) => [r.transferNumber, r.fromLocationName || '', r.toLocationName || '', r.status]))}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                    </Button>
                  }
                  emptyTitle="No inter-location transfers"
                />
              );
            })()}
          </div>
          {canTransfer ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader><CardTitle>Create Stock Transfer</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="trf-from" label="From Location" required>
                  <EntitySelect id="trf-from" endpoint="/organizations/locations" value={trfFromLoc} onChange={setTrfFromLoc} placeholder="Select source location..." />
                </FormField>
                <FormField id="trf-to" label="To Location" required>
                  <EntitySelect id="trf-to" endpoint="/organizations/locations" value={trfToLoc} onChange={setTrfToLoc} placeholder="Select destination..." />
                </FormField>
                <FormField id="trf-prod" label="Product" required>
                  <EntitySelect id="trf-prod" endpoint="/catalog/products" serverSearch value={trfProdId} onChange={setTrfProdId} placeholder="Select product..." />
                </FormField>
                <FormField id="trf-batch" label="Batch" required>
                  <EntitySelect<BatchRow>
                    id="trf-batch"
                    endpoint="/inventory/batches"
                    value={trfBatchId}
                    onChange={setTrfBatchId}
                    placeholder="Select batch..."
                    mapItem={(b) => ({ value: b.id, label: b.batchNumber, sublabel: b.brandName })}
                  />
                </FormField>
                <FormField id="trf-owner" label="Owner Organization" required>
                  <EntitySelect id="trf-owner" endpoint="/organizations" value={trfOwnerOrg} onChange={setTrfOwnerOrg} placeholder="Select owner org..." />
                </FormField>
                <FormField id="trf-qty" label="Quantity" required>
                  <Input id="trf-qty" className="tabular-nums" value={trfQty} onChange={(e) => setTrfQty(e.target.value)} />
                </FormField>
                <Button variant="primary" className="w-full" disabled={!trfFromLoc || !trfToLoc || !trfProdId || !trfBatchId || !trfOwnerOrg || !trfQty} onClick={() => createTransferMutation.mutate()} isLoading={createTransferMutation.isPending}>
                  Dispatch Transfer
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'adjustments' ? (
        <div className={canRequestAdj ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canRequestAdj ? 'lg:col-span-2' : undefined}>
            {(() => {
              const p = paginateRows(adjustments, subPager.page, subPager.limit, subPager.search, (r) => `${r.adjustmentNumber} ${r.locationName ?? ''} ${r.adjustmentType} ${r.status}`);
              return (
                <DataTable
                  columns={adjustmentCols}
                  rows={p.pageRows}
                  getRowId={(r) => r.id}
                  isLoading={adjustmentsQuery.isLoading}
                  searchValue={subPager.search}
                  onSearchChange={subPager.setSearch}
                  page={subPager.page}
                  totalPages={p.totalPages}
                  totalItems={p.totalItems}
                  onPageChange={subPager.setPage}
                  toolbarExtra={
                    <Button variant="outline" size="sm" onClick={() => downloadCsv('stock-adjustments.csv', ['Adjustment #', 'Location', 'Type', 'Delta', 'Status'], adjustments.map((r) => [r.adjustmentNumber, r.locationName || '', r.adjustmentType, r.qtyDelta, r.status]))}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                    </Button>
                  }
                  emptyTitle="No stock adjustments"
                />
              );
            })()}
          </div>
          {canRequestAdj ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader><CardTitle>Request Stock Adjustment</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="adj-bal" label="Inventory Balance" required>
                  <EntitySelect<{ id: string; brandName?: string; batchNumber?: string; availableQty?: string }>
                    id="adj-bal"
                    endpoint="/inventory"
                    value={adjBalId}
                    onChange={setAdjBalId}
                    placeholder="Select inventory balance..."
                    mapItem={(b) => ({
                      value: b.id,
                      label: `${b.brandName || b.id.slice(0, 8)} (${b.batchNumber || '—'})`,
                      sublabel: b.availableQty ? `Avail: ${b.availableQty}` : undefined,
                    })}
                  />
                </FormField>
                <FormField id="adj-type" label="Adjustment Type" required>
                  <Select
                    id="adj-type"
                    value={adjType}
                    onChange={(e) => setAdjType(e.target.value)}
                    options={[
                      { value: 'CYCLE_COUNT_VARIANCE', label: 'Cycle Count Variance' },
                      { value: 'DAMAGE', label: 'Damage' },
                      { value: 'EXPIRY_WRITE_OFF', label: 'Expiry Write-Off' },
                      { value: 'CORRECTION', label: 'Correction' },
                    ]}
                  />
                </FormField>
                <FormField id="adj-delta" label="Qty Delta (e.g. -5 or +10)" required>
                  <Input id="adj-delta" className="tabular-nums" value={adjDelta} onChange={(e) => setAdjDelta(e.target.value)} />
                </FormField>
                <FormField id="adj-reason" label="Reason" required>
                  <Input id="adj-reason" value={adjReason} onChange={(e) => setAdjReason(e.target.value)} />
                </FormField>
                <Button variant="primary" className="w-full" disabled={!adjBalId || !adjDelta || !adjReason} onClick={() => requestAdjMutation.mutate()} isLoading={requestAdjMutation.isPending}>
                  Submit Adjustment Request
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'ledger' ? (
        <DataTable
          columns={ledgerCols}
          rows={ledger}
          getRowId={(r) => r.id}
          isLoading={ledgerQuery.isLoading}
          page={ledgerPager.page}
          totalPages={extractMeta(ledgerQuery.data?.data)?.totalPages ?? 1}
          totalItems={extractMeta(ledgerQuery.data?.data)?.totalItems ?? ledger.length}
          onPageChange={ledgerPager.setPage}
          toolbarExtra={
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                downloadCsv(
                  'stock-ledger.csv',
                  ['Timestamp', 'Product', 'Batch', 'Location', 'Movement', 'Delta Available', 'Reference'],
                  ledger.map((r) => [r.createdAt, r.brandName || '', r.batchNumber || '', r.locationName || '', r.movementType, r.qtyDeltaAvailable, r.referenceType]),
                )
              }
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
            </Button>
          }
          emptyTitle="No stock ledger entries"
        />
      ) : null}

      <Dialog
        open={Boolean(reconcileResult)}
        onClose={() => setReconcileResult(null)}
        title="Balance vs. Stock Ledger Reconciliation"
        description="Compares live inventory balance against the sum of immutable stock ledger deltas."
      >
        {reconcileResult ? (
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[var(--text-primary)]">Status</span>
              <Badge variant={reconcileResult.reconciled ? 'positive' : 'danger'}>
                {reconcileResult.reconciled ? 'RECONCILED' : 'DRIFT DETECTED'}
              </Badge>
            </div>
            <p className="font-mono text-[var(--text-secondary)]">
              Available: {reconcileResult.availableQty} (Ledger: {reconcileResult.ledgerAvailable})
            </p>
            <p className="font-mono text-[var(--text-secondary)]">
              Reserved: {reconcileResult.reservedQty} (Ledger: {reconcileResult.ledgerReserved})
            </p>
            <p className="font-mono text-[var(--text-secondary)]">
              Quarantined: {reconcileResult.quarantinedQty} (Ledger: {reconcileResult.ledgerQuarantined})
            </p>
          </div>
        ) : null}
      </Dialog>

      <ConfirmationDialog
        open={Boolean(quarantineBatchId)}
        onClose={() => setQuarantineBatchId(null)}
        title="Quarantine Medicine Batch?"
        description="Quarantining immediately blocks this batch from FEFO reservation and customer dispensing."
        confirmLabel="Confirm Quarantine"
        destructive
        requireReason
        reasonLabel="Quality / recall reason"
        isSubmitting={quarantineMutation.isPending}
        onConfirm={(reason) => {
          if (quarantineBatchId) {
            quarantineMutation.mutate({ batchId: quarantineBatchId, reason: reason || 'Quality hold' });
          }
        }}
      />
    </div>
  );
}

export default function ErpInventoryPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          anyOf: [CAPABILITIES.INVENTORY_READ, CAPABILITIES.INVENTORY_RECEIVE, CAPABILITIES.INVENTORY_MANAGE],
        },
        allowedScopes: ['ORGANIZATION', 'LOCATION', 'PARTNER', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="inventory:read OR inventory:receive OR inventory:manage"
    >
      <ErpInventoryContent />
    </RouteGuard>
  );
}
