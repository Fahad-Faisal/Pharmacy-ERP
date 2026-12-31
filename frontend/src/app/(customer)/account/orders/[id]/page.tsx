'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CreditCard, RotateCcw } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { FormField } from '@/components/ui/form-field';
import { Dialog } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/feedback/error-state';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { OrderTimeline } from '@/components/data-display/order-timeline';
import { apiRequest } from '@/lib/api/client';
import { IdempotencyIntentController } from '@/lib/api/idempotency';
import type { OrderRecord } from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { formatDateTime } from '@/lib/formatting/date';
import { useToast } from '@/components/ui/toast';

interface OrderDetailExtended extends Omit<OrderRecord, 'lines'> {
  lines?: Array<{
    id: string;
    productId: string;
    brandName?: string;
    sku?: string;
    quantity?: string | number;
    requestedQuantity?: string | number;
    allocatedQuantity?: string | number;
    unitSellingPrice?: string;
    lineTotal?: string;
    status?: string;
  }>;
  fulfillments?: Array<{
    id: string;
    fulfillmentNumber?: string;
    status: string;
    locationName?: string;
  }>;
  availabilityProposals?: Array<{
    id: string;
    proposalVersion: number;
    status: string;
    summary?: string;
  }>;
}

function CustomerOrderDetailContent() {
  const params = useParams<{ id: string }>();
  const orderId = params.id;
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [returnOpen, setReturnOpen] = React.useState(false);
  const [returnReason, setReturnReason] = React.useState('');
  const [paymentMethod, setPaymentMethod] = React.useState<'CASH_ON_DELIVERY' | 'BKASH' | 'NAGAD' | 'SSLCOMMERZ_CARD'>('CASH_ON_DELIVERY');
  const [assignmentId, setAssignmentId] = React.useState('');
  const confirmIdem = React.useRef(new IdempotencyIntentController());
  const payIdem = React.useRef(new IdempotencyIntentController());

  const orderQuery = useQuery({
    queryKey: queryKeys.orders.detail(orderId),
    queryFn: () => apiRequest<OrderDetailExtended>(`/orders/${orderId}`),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: Boolean(orderId),
  });

  const trackingQuery = useQuery({
    queryKey: queryKeys.logistics.tracking(assignmentId),
    queryFn: () => apiRequest<Record<string, unknown>>(`/logistics/assignments/${assignmentId}/tracking`),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: Boolean(assignmentId.trim()),
  });

  const confirmAvailabilityMutation = useMutation({
    mutationFn: () => {
      const key = confirmIdem.current.getKeyForPayload({ orderId, action: 'confirm-availability' });
      return apiRequest(`/orders/${orderId}/confirm-availability`, {
        method: 'POST',
        idempotencyKey: key,
      });
    },
    onSuccess: () => {
      confirmIdem.current.markSucceeded();
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
      toast({ variant: 'success', title: 'Availability check completed' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Availability confirmation failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const decisionMutation = useMutation({
    mutationFn: (decision: 'PROCEED_WITH_AVAILABLE' | 'WAIT' | 'CANCEL') =>
      apiRequest(`/orders/${orderId}/availability-decision`, {
        method: 'POST',
        body: {
          proposalVersion: orderQuery.data?.data?.availabilityProposalVersion ?? 1,
          decision,
        },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
      toast({ variant: 'success', title: 'Partial availability decision recorded' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Failed to submit decision',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const createPaymentIntentMutation = useMutation({
    mutationFn: () => {
      const payload = { orderId, paymentMethod };
      const key = payIdem.current.getKeyForPayload(payload);
      return apiRequest('/payments/intents', {
        method: 'POST',
        body: payload,
        idempotencyKey: key,
      });
    },
    onSuccess: () => {
      payIdem.current.markSucceeded();
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
      toast({ variant: 'success', title: 'Payment intent created', description: `Method: ${paymentMethod}` });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Payment initiation failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const requestReturnMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/orders/${orderId}/returns`, {
        method: 'POST',
        body: {
          reason: returnReason.trim(),
        },
      }),
    onSuccess: () => {
      setReturnOpen(false);
      setReturnReason('');
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
      toast({ variant: 'success', title: 'Return request submitted' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Return request failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (reason: string) =>
      apiRequest(`/orders/${orderId}/cancel`, {
        method: 'POST',
        body: { reason },
      }),
    onSuccess: () => {
      setCancelOpen(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
      toast({ variant: 'success', title: 'Order cancelled' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Cancellation failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  if (orderQuery.isLoading) {
    return <Skeleton className="h-64 w-full" />;
  }

  if (orderQuery.isError || !orderQuery.data?.data) {
    return (
      <ErrorState
        title="Order details unavailable"
        description={orderQuery.error instanceof Error ? orderQuery.error.message : 'Load failed.'}
        onRetry={() => void orderQuery.refetch()}
      />
    );
  }

  const order = orderQuery.data.data;
  const lines = Array.isArray(order.lines) ? order.lines : [];
  const fulfillments = Array.isArray(order.fulfillments) ? order.fulfillments : [];
  const proposals = Array.isArray(order.availabilityProposals) ? order.availabilityProposals : [];

  return (
    <div className="space-y-6">
      <Link
        href="/account/orders"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-primary)] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Orders
      </Link>

      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="font-mono text-lg text-[var(--text-primary)]">
                Order {order.orderNumber || order.id.slice(0, 8)}
              </CardTitle>
              <CardDescription className="text-xs text-[var(--text-secondary)]">
                Placed {formatDateTime(order.createdAt)} • Mode: {order.deliveryMode}
              </CardDescription>
            </div>
            <Badge variant="brand" className="rounded-full">
              {order.status}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <OrderTimeline
            steps={[
              { id: 'created', title: 'Order Created', status: 'completed' },
              {
                id: 'availability',
                title: 'Availability & FEFO Allocation',
                status:
                  order.status === 'PENDING_AVAILABILITY' || order.status === 'PARTIAL_PROPOSED'
                    ? 'current'
                    : 'completed',
              },
              {
                id: 'fulfillment',
                title: 'Fulfillment & Dispatch',
                status:
                  order.status === 'DELIVERED' || order.status === 'COMPLETED'
                    ? 'completed'
                    : order.status === 'DISPATCHED'
                      ? 'current'
                      : 'upcoming',
              },
            ]}
          />

          {/* Order Lines */}
          {lines.length > 0 ? (
            <div className="space-y-2">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Ordered Medicines</h2>
              <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs">
                {lines.map((line) => (
                  <div key={line.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div>
                      <p className="font-semibold text-[var(--text-primary)]">{line.brandName || line.productId.slice(0, 8)}</p>
                      <p className="text-[var(--text-secondary)]">
                        Requested: <span className="tabular-nums font-mono">{String(line.requestedQuantity ?? 0)}</span>
                        {line.allocatedQuantity !== undefined ? ` • Allocated: ${String(line.allocatedQuantity)}` : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      {line.lineTotal ? <MoneyDisplay amount={line.lineTotal} className="tabular-nums font-bold" /> : null}
                      {line.status ? <div><Badge variant="neutral">{line.status}</Badge></div> : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* Fulfillments & Proposals */}
          {fulfillments.length > 0 ? (
            <div className="space-y-2">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Fulfillment Shipments</h2>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {fulfillments.map((f) => (
                  <div key={f.id} className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs">
                    <div>
                      <p className="font-mono font-semibold text-[var(--text-primary)]">{f.fulfillmentNumber || f.id.slice(0, 8)}</p>
                      {f.locationName ? <p className="text-[var(--text-secondary)]">{f.locationName}</p> : null}
                    </div>
                    <Badge variant="brand">{f.status}</Badge>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {proposals.length > 0 ? (
            <div className="space-y-2">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">Availability Proposals</h2>
              {proposals.map((p) => (
                <div key={p.id} className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs">
                  <span>Proposal v{p.proposalVersion} {p.summary ? `— ${p.summary}` : ''}</span>
                  <Badge variant="warning">{p.status}</Badge>
                </div>
              ))}
            </div>
          ) : null}

          {/* Authoritative Totals & Payment */}
          <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-sm">
            <div className="flex items-center justify-between font-bold text-[var(--text-primary)]">
              <span>Authoritative Payable Total</span>
              <MoneyDisplay
                amount={order.totalAmount}
                currency={order.currency || 'BDT'}
                className="tabular-nums text-base"
              />
            </div>
            {order.status !== 'CANCELLED' && order.status !== 'DELIVERED' && order.status !== 'COMPLETED' ? (
              <div className="flex flex-wrap items-end gap-2 border-t border-[var(--border-subtle)] pt-3">
                <div className="min-w-[200px] flex-1">
                  <FormField id="cust-pay-method" label="Payment Method">
                    <Select
                      id="cust-pay-method"
                      value={paymentMethod}
                      onChange={(e) =>
                        setPaymentMethod(
                          e.target.value as 'CASH_ON_DELIVERY' | 'BKASH' | 'NAGAD' | 'SSLCOMMERZ_CARD',
                        )
                      }
                      options={[
                        { value: 'CASH_ON_DELIVERY', label: 'Cash on Delivery (COD)' },
                        { value: 'BKASH', label: 'bKash' },
                        { value: 'NAGAD', label: 'Nagad' },
                        { value: 'SSLCOMMERZ_CARD', label: 'SSLCommerz Card' },
                      ]}
                    />
                  </FormField>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  className="rounded-full"
                  onClick={() => createPaymentIntentMutation.mutate()}
                  isLoading={createPaymentIntentMutation.isPending}
                >
                  <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                  Create Payment Intent
                </Button>
              </div>
            ) : null}
          </div>

          {/* Partial Order Decision & Return Panel */}
          <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Availability, Cancellation &amp; Return Actions
            </h2>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                size="sm"
                className="rounded-full bg-[var(--brand-primary)] px-4 text-white hover:bg-[var(--brand-primary-dark)]"
                onClick={() => confirmAvailabilityMutation.mutate()}
                isLoading={confirmAvailabilityMutation.isPending}
              >
                Confirm Live Availability
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => decisionMutation.mutate('PROCEED_WITH_AVAILABLE')}
                isLoading={decisionMutation.isPending}
              >
                Proceed with Available Items
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => decisionMutation.mutate('WAIT')}
                isLoading={decisionMutation.isPending}
              >
                Wait for Restock
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => setReturnOpen(true)}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                Request Return
              </Button>
              <Button
                variant="danger"
                size="sm"
                className="rounded-full"
                onClick={() => setCancelOpen(true)}
              >
                Cancel Order
              </Button>
            </div>
          </div>

          {/* Delivery Assignment Tracking */}
          <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
            <h2 className="text-sm font-bold text-[var(--text-primary)]">
              Delivery Assignment Tracking
            </h2>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                aria-label="Delivery assignment ID"
                className="font-mono text-xs"
                value={assignmentId}
                onChange={(e) => setAssignmentId(e.target.value)}
                placeholder="Enter assigned delivery UUID..."
              />
            </div>
            {trackingQuery.data?.data ? (
              <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs sm:grid-cols-2">
                {Object.entries(trackingQuery.data.data).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-2">
                    <span className="font-medium text-[var(--text-secondary)]">{k}</span>
                    <span className="font-mono text-[var(--text-primary)]">
                      {typeof v === 'object' ? JSON.stringify(v) : String(v ?? '—')}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Dialog open={returnOpen} onClose={() => setReturnOpen(false)} title="Request Order Return">
        <div className="space-y-3">
          <FormField id="ret-reason" label="Reason for return" required>
            <Input
              id="ret-reason"
              className="text-xs"
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="e.g. Damaged packaging or wrong strength delivered"
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setReturnOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              size="sm"
              disabled={returnReason.trim().length < 3}
              isLoading={requestReturnMutation.isPending}
              onClick={() => requestReturnMutation.mutate()}
            >
              Submit Return Request
            </Button>
          </div>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this order?"
        description="Cancelling releases reserved inventory batches and cannot be undone."
        confirmLabel="Confirm Cancellation"
        destructive
        requireReason
        reasonLabel="Cancellation reason"
        isSubmitting={cancelMutation.isPending}
        onConfirm={(reason) => cancelMutation.mutate(reason || 'Customer requested cancellation')}
      />
    </div>
  );
}

export default function CustomerOrderDetailPage() {
  return (
    <RouteGuard
      predicate={{
        capability: { allOf: [CAPABILITIES.ORDERS_READ, CAPABILITIES.ORDERS_CREATE] },
        allowedScopes: ['SELF'],
      }}
      requiredLabel="orders:read AND orders:create (SELF scope)"
    >
      <CustomerOrderDetailContent />
    </RouteGuard>
  );
}
