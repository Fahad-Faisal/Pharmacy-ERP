'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { EntitySelect } from '@/components/forms/entity-select';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { Dialog } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { Tabs } from '@/components/ui/tabs';
import { apiRequest } from '@/lib/api/client';
import { IdempotencyIntentController } from '@/lib/api/idempotency';
import type { OrderRecord } from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { extractMeta } from '@/features/ops-supply/table-helpers';
import { formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface OrderDetail extends Omit<OrderRecord, 'lines'> {
  prescriptionId?: string | null;
  requiresPrescription?: boolean;
  lines?: Array<{
    id: string;
    skuSnapshot?: string;
    productNameSnapshot?: string;
    requestedQty: string;
    confirmedQty?: string;
    allocatedQty?: string;
    unitPriceSnapshot: string;
    lineTotal: string;
  }>;
  fulfillments?: Array<{
    id: string;
    fulfillmentNumber: string;
    sourceType: string;
    status: string;
    subtotalAmount: string;
  }>;
  statusHistory?: Array<{
    id: string;
    fromStatus?: string | null;
    toStatus: string;
    reason?: string | null;
    createdAt?: string;
  }>;
  deliveryAssignments?: Array<{
    id: string;
    deliveryNumber: string;
    riderCode?: string | null;
    deliveryMode: string;
    status: string;
  }>;
}

interface OrderReturnRow {
  id: string;
  returnNumber: string;
  orderId: string;
  orderNumber?: string;
  status: string;
  reason: string;
  refundAmount: string;
  currency?: string;
  createdAt?: string;
}

function ErpOrdersContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const scopeKey = { orgId: activeScope.organizationId, locId: activeScope.locationId };
  const [tab, setTab] = React.useState('orders');
  const [cancelOrderId, setCancelOrderId] = React.useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = React.useState<string | null>(null);
  const [attachRxId, setAttachRxId] = React.useState('');
  const ordersPager = usePaginated({ initialLimit: 20 });
  const returnsPager = usePaginated({ initialLimit: 20 });
  const [rejectReturnId, setRejectReturnId] = React.useState<string | null>(null);
  const confirmIdem = React.useRef(new IdempotencyIntentController());

  const ordersQuery = useQuery({
    queryKey: queryKeys.orders.list(scopeKey, ordersPager.queryParams),
    queryFn: () =>
      apiRequest<{ items?: OrderRecord[]; meta?: { totalItems?: number; totalPages?: number } } | OrderRecord[]>('/orders', {
        query: ordersPager.queryParams,
        scope: activeScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const detailQuery = useQuery({
    queryKey: ['orders', 'detail', selectedOrderId, activeScope] as const,
    queryFn: () => apiRequest<OrderDetail>(`/orders/${selectedOrderId}`, { scope: activeScope }),
    enabled: Boolean(selectedOrderId),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const returnsQuery = useQuery({
    queryKey: ['orders', 'returns', activeScope, returnsPager.queryParams] as const,
    queryFn: () =>
      apiRequest<{ items?: OrderReturnRow[]; meta?: { totalItems?: number; totalPages?: number } } | OrderReturnRow[]>('/orders/returns', {
        query: returnsPager.queryParams,
        scope: activeScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const confirmMutation = useMutation({
    mutationFn: (orderId: string) =>
      apiRequest(`/orders/${orderId}/confirm-availability`, {
        method: 'POST',
        idempotencyKey: confirmIdem.current.getKeyForPayload({ orderId }),
        scope: activeScope,
      }),
    onSuccess: () => {
      confirmIdem.current.markSucceeded();
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast({ variant: 'success', title: 'FEFO availability & split allocation confirmed' });
    },
    onError: (e) =>
      toast({ variant: 'error', title: 'Confirmation failed', description: e instanceof Error ? e.message : '' }),
  });

  const cancelMutation = useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) =>
      apiRequest(`/orders/${orderId}/cancel`, {
        method: 'POST',
        body: { reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setCancelOrderId(null);
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast({ variant: 'success', title: 'Order cancelled and reservations released' });
    },
    onError: (e) =>
      toast({ variant: 'error', title: 'Cancel failed', description: e instanceof Error ? e.message : '' }),
  });

  const attachRxMutation = useMutation({
    mutationFn: () => {
      if (!selectedOrderId) throw new Error('No order selected');
      return apiRequest(`/orders/${selectedOrderId}/attach-prescription`, {
        method: 'POST',
        body: { prescriptionId: attachRxId.trim() },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setAttachRxId('');
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      toast({ variant: 'success', title: 'Prescription attached to order' });
    },
    onError: (e) =>
      toast({ variant: 'error', title: 'Attach failed', description: e instanceof Error ? e.message : '' }),
  });

  const approveReturnMutation = useMutation({
    mutationFn: (returnId: string) =>
      apiRequest(`/orders/returns/${returnId}/approve`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders', 'returns'] });
      toast({ variant: 'success', title: 'Order return approved' });
    },
    onError: (e) =>
      toast({ variant: 'error', title: 'Approve failed', description: e instanceof Error ? e.message : '' }),
  });

  const rejectReturnMutation = useMutation({
    mutationFn: ({ returnId, reason }: { returnId: string; reason?: string }) =>
      apiRequest(`/orders/returns/${returnId}/reject`, {
        method: 'POST',
        body: { reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRejectReturnId(null);
      void queryClient.invalidateQueries({ queryKey: ['orders', 'returns'] });
      toast({ variant: 'success', title: 'Order return rejected' });
    },
    onError: (e) =>
      toast({ variant: 'error', title: 'Reject failed', description: e instanceof Error ? e.message : '' }),
  });

  const receiveRestockMutation = useMutation({
    mutationFn: (returnId: string) =>
      apiRequest(`/orders/returns/${returnId}/receive-restock`, {
        method: 'POST',
        body: { restock: true },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['orders', 'returns'] });
      toast({ variant: 'success', title: 'Return received at warehouse for restock' });
    },
    onError: (e) =>
      toast({ variant: 'error', title: 'Restock failed', description: e instanceof Error ? e.message : '' }),
  });

  const orders: OrderRecord[] = Array.isArray(ordersQuery.data?.data)
    ? ordersQuery.data.data
    : (ordersQuery.data?.data?.items ?? []);

  const returns: OrderReturnRow[] = Array.isArray(returnsQuery.data?.data)
    ? returnsQuery.data.data
    : (returnsQuery.data?.data?.items ?? []);

  const detail = detailQuery.data?.data;

  const canAllocate = hasPermission(CAPABILITIES.ORDERS_ALLOCATE);
  const canCancel = hasPermission(CAPABILITIES.ORDERS_CANCEL);
  const canManage = hasPermission(CAPABILITIES.ORDERS_MANAGE);

  const columns: DataTableColumn<OrderRecord>[] = [
    {
      id: 'num',
      header: 'Order #',
      accessor: (r) => <span className="font-mono text-xs">{r.orderNumber || r.id.slice(0, 8)}</span>,
    },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant="brand">{r.status}</Badge> },
    { id: 'mode', header: 'Mode', accessor: (r) => r.deliveryMode },
    {
      id: 'total',
      header: 'Total (BDT)',
      align: 'right',
      accessor: (r) => (
        <MoneyDisplay
          amount={r.totalAmount}
          currency={r.currency || 'BDT'}
          className="tabular-nums font-semibold"
        />
      ),
    },
    {
      id: 'created',
      header: 'Created',
      accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span>,
    },
    {
      id: 'actions',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setSelectedOrderId(r.id)}>
            Details
          </Button>
          {canAllocate ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => confirmMutation.mutate(r.id)}
              isLoading={confirmMutation.isPending}
            >
              Confirm FEFO
            </Button>
          ) : null}
          {canCancel ? (
            <Button variant="danger" size="sm" onClick={() => setCancelOrderId(r.id)}>
              Cancel
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const returnCols: DataTableColumn<OrderReturnRow>[] = [
    { id: 'num', header: 'Return #', accessor: (r) => <span className="font-mono text-xs">{r.returnNumber}</span> },
    { id: 'ord', header: 'Order #', accessor: (r) => <span className="font-mono text-xs">{r.orderNumber || r.orderId.slice(0, 8)}</span> },
    { id: 'reason', header: 'Reason', accessor: (r) => <span className="text-xs">{r.reason}</span> },
    {
      id: 'amt',
      header: 'Refund (BDT)',
      align: 'right',
      accessor: (r) => <MoneyDisplay amount={r.refundAmount} currency={r.currency || 'BDT'} className="tabular-nums font-semibold" />,
    },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge
          variant={
            r.status === 'RECEIVED_AT_WAREHOUSE' || r.status === 'REFUNDED'
              ? 'positive'
              : r.status === 'REJECTED'
                ? 'danger'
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
        canManage ? (
          <div className="flex flex-wrap gap-1.5">
            {r.status === 'REQUESTED' ? (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => approveReturnMutation.mutate(r.id)}
                  isLoading={approveReturnMutation.isPending}
                >
                  Approve
                </Button>
                <Button variant="danger" size="sm" onClick={() => setRejectReturnId(r.id)}>
                  Reject
                </Button>
              </>
            ) : null}
            {r.status === 'APPROVED' ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => receiveRestockMutation.mutate(r.id)}
                isLoading={receiveRestockMutation.isPending}
              >
                Receive &amp; Restock
              </Button>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            ERP Order Management &amp; Returns
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Manage customer orders, split fulfillment allocations, prescription attachments, and
            return restocking workflows.
          </p>
        </div>
        <Badge variant="brand" className="tabular-nums">
          {orders.length} Orders • {returns.length} Returns
        </Badge>
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'orders', label: 'Orders', badge: orders.length },
          { id: 'returns', label: 'Order Returns', badge: returns.length },
        ]}
      />

      {tab === 'orders' ? (
        <DataTable
          columns={columns}
          rows={orders}
          getRowId={(r) => r.id}
          isLoading={ordersQuery.isLoading}
          searchValue={ordersPager.search}
          onSearchChange={ordersPager.setSearch}
          searchPlaceholder="Search order #, customer, phone..."
          page={ordersPager.page}
          totalPages={extractMeta(ordersQuery.data?.data)?.totalPages ?? 1}
          totalItems={extractMeta(ordersQuery.data?.data)?.totalItems ?? orders.length}
          onPageChange={ordersPager.setPage}
          toolbarExtra={
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-48">
                <Select
                  aria-label="Filter by status"
                  value={ordersPager.status}
                  onChange={(e) => ordersPager.setStatus(e.target.value)}
                  options={[
                    { value: '', label: 'All Statuses' },
                    { value: 'DRAFT', label: 'Draft' },
                    { value: 'PENDING_PRESCRIPTION', label: 'Pending Prescription' },
                    { value: 'PENDING_AVAILABILITY_DECISION', label: 'Pending Availability' },
                    { value: 'ALLOCATED', label: 'Allocated' },
                    { value: 'OUT_FOR_DELIVERY', label: 'Out for Delivery' },
                    { value: 'DELIVERED', label: 'Delivered' },
                    { value: 'COMPLETED', label: 'Completed' },
                    { value: 'CANCELLED', label: 'Cancelled' },
                  ]}
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadCsv(
                    'orders.csv',
                    ['Order #', 'Status', 'Delivery Mode', 'Total (BDT)', 'Created'],
                    orders.map((o) => [o.orderNumber || o.id, o.status, o.deliveryMode, o.totalAmount, o.createdAt]),
                  )
                }
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
              </Button>
            </div>
          }
          emptyTitle="No orders in current scope"
          emptyDescription="Orders placed by customers appear here once submitted."
        />
      ) : (
        <DataTable
          columns={returnCols}
          rows={returns}
          getRowId={(r) => r.id}
          isLoading={returnsQuery.isLoading}
          page={returnsPager.page}
          totalPages={extractMeta(returnsQuery.data?.data)?.totalPages ?? 1}
          totalItems={extractMeta(returnsQuery.data?.data)?.totalItems ?? returns.length}
          onPageChange={returnsPager.setPage}
          toolbarExtra={
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-48">
                <Select
                  aria-label="Filter returns by status"
                  value={returnsPager.status}
                  onChange={(e) => returnsPager.setStatus(e.target.value)}
                  options={[
                    { value: '', label: 'All Return Statuses' },
                    { value: 'REQUESTED', label: 'Requested' },
                    { value: 'APPROVED', label: 'Approved' },
                    { value: 'RECEIVED_AT_WAREHOUSE', label: 'Received at Warehouse' },
                    { value: 'REFUNDED', label: 'Refunded' },
                    { value: 'REJECTED', label: 'Rejected' },
                  ]}
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  downloadCsv(
                    'order-returns.csv',
                    ['Return #', 'Order #', 'Status', 'Refund (BDT)', 'Reason'],
                    returns.map((r) => [r.returnNumber, r.orderNumber || r.orderId, r.status, r.refundAmount, r.reason]),
                  )
                }
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
              </Button>
            </div>
          }
          emptyTitle="No order returns yet"
          emptyDescription="Customer return requests appear here for maker-checker approval."
        />
      )}

      <Dialog
        open={Boolean(selectedOrderId)}
        onClose={() => setSelectedOrderId(null)}
        title={`Order Details — ${detail?.orderNumber ?? selectedOrderId?.slice(0, 8) ?? ''}`}
        description="Line items, split fulfillments, delivery assignments, and status timeline."
        className="max-w-2xl"
      >
        {detailQuery.isLoading ? (
          <p className="text-xs text-[var(--text-secondary)]">Loading order details...</p>
        ) : detail ? (
          <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <div>
                <p className="font-mono font-semibold text-[var(--text-primary)]">{detail.orderNumber}</p>
                <p className="text-[var(--text-secondary)]">
                  Mode: {detail.deliveryMode} • Rx Required: {detail.requiresPrescription ? 'Yes' : 'No'}
                </p>
              </div>
              <Badge variant="brand">{detail.status}</Badge>
            </div>

            {detail.requiresPrescription ? (
              <div className="space-y-2 rounded-xl border border-[var(--border-subtle)] p-3">
                <p className="font-semibold text-[var(--text-primary)]">
                  Prescription Attachment ({detail.prescriptionId ? detail.prescriptionId.slice(0, 8) : 'Not attached'})
                </p>
                <div className="flex gap-2">
                  <FormField id="ord-rx" label="Approved Prescription" className="flex-1">
                    <EntitySelect<{ id: string; prescriptionNumber?: string; prescriberName?: string; status?: string }>
                      id="ord-rx"
                      endpoint="/prescriptions"
                      queryParams={{ status: 'APPROVED' }}
                      serverSearch
                      value={attachRxId}
                      onChange={setAttachRxId}
                      placeholder="Select approved prescription..."
                      mapItem={(p) => ({
                        value: p.id,
                        label: p.prescriptionNumber || p.id.slice(0, 8),
                        sublabel: [p.prescriberName, p.status].filter(Boolean).join(' · '),
                      })}
                    />
                  </FormField>
                  <Button
                    variant="primary"
                    size="sm"
                    className="self-end"
                    disabled={!attachRxId.trim()}
                    onClick={() => attachRxMutation.mutate()}
                    isLoading={attachRxMutation.isPending}
                  >
                    Attach
                  </Button>
                </div>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <p className="font-semibold text-[var(--text-primary)]">Order Lines ({detail.lines?.length ?? 0})</p>
              {(detail.lines ?? []).map((line) => (
                <div
                  key={line.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2"
                >
                  <div>
                    <p className="font-semibold text-[var(--text-primary)]">{line.productNameSnapshot || line.skuSnapshot}</p>
                    <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                      Req: {line.requestedQty} • Alloc: {line.allocatedQty ?? '0'}
                    </p>
                  </div>
                  <MoneyDisplay amount={line.lineTotal} className="tabular-nums font-semibold" />
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <p className="font-semibold text-[var(--text-primary)]">
                Split Fulfillments ({detail.fulfillments?.length ?? 0})
              </p>
              {(detail.fulfillments ?? []).map((ff) => (
                <div
                  key={ff.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2"
                >
                  <span className="font-mono">{ff.fulfillmentNumber} ({ff.sourceType})</span>
                  <Badge variant="neutral">{ff.status}</Badge>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <p className="font-semibold text-[var(--text-primary)]">
                Delivery Assignments ({detail.deliveryAssignments?.length ?? 0})
              </p>
              {(detail.deliveryAssignments ?? []).map((da) => (
                <div
                  key={da.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2"
                >
                  <span className="font-mono">
                    {da.deliveryNumber} • Rider: {da.riderCode || 'Unassigned'}
                  </span>
                  <Badge variant="info">{da.status}</Badge>
                </div>
              ))}
            </div>

            <div className="space-y-1.5">
              <p className="font-semibold text-[var(--text-primary)]">
                Status History ({detail.statusHistory?.length ?? 0})
              </p>
              {(detail.statusHistory ?? []).map((h) => (
                <div
                  key={h.id}
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-1.5"
                >
                  <span>
                    {h.fromStatus ? `${h.fromStatus} → ` : ''}
                    <strong>{h.toStatus}</strong>
                    {h.reason ? ` — ${h.reason}` : ''}
                  </span>
                  <span className="tabular-nums text-[var(--text-secondary)]">{formatDateTime(h.createdAt)}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Dialog>

      <ConfirmationDialog
        open={Boolean(cancelOrderId)}
        onClose={() => setCancelOrderId(null)}
        title="Cancel Customer Order?"
        description="Cancelling releases all active inventory reservations and logs an audit entry."
        confirmLabel="Cancel Order"
        destructive
        requireReason
        reasonLabel="Operational cancellation reason"
        isSubmitting={cancelMutation.isPending}
        onConfirm={(reason) => {
          if (cancelOrderId) {
            cancelMutation.mutate({ orderId: cancelOrderId, reason: reason || 'Staff cancelled' });
          }
        }}
      />

      <ConfirmationDialog
        open={Boolean(rejectReturnId)}
        onClose={() => setRejectReturnId(null)}
        title="Reject Order Return?"
        description="Rejecting closes the return request without restocking or refund."
        confirmLabel="Reject Return"
        destructive
        requireReason
        reasonLabel="Rejection reason"
        isSubmitting={rejectReturnMutation.isPending}
        onConfirm={(reason) => {
          if (rejectReturnId) {
            rejectReturnMutation.mutate({ returnId: rejectReturnId, reason });
          }
        }}
      />
    </div>
  );
}

export default function ErpOrdersPage() {
  return (
    <RouteGuard
      predicate={{
        capability: { anyOf: [CAPABILITIES.ORDERS_READ_ALL, CAPABILITIES.ORDERS_MANAGE] },
        allowedScopes: ['ORGANIZATION', 'LOCATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="orders:read:all OR orders:manage"
    >
      <ErpOrdersContent />
    </RouteGuard>
  );
}
