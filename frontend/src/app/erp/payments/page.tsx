'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MetricCard } from '@/components/data-display/metric-card';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { EntitySelect } from '@/components/forms/entity-select';
import { formatPoishaAsBdt, isValidDecimalString, parseBdtToPoisha } from '@/lib/formatting/money';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { apiRequest } from '@/lib/api/client';
import { ApiClientError } from '@/lib/api/errors';
import { IdempotencyIntentController } from '@/lib/api/idempotency';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';
import { slicePaginated } from '@/features/finance-hr/table-utils';

interface PaymentIntentRow {
  id: string;
  intentNumber: string;
  orderId: string;
  paymentMethod: string;
  collectionSource: string;
  amount: string;
  capturedAmount: string;
  refundedAmount: string;
  status: string;
  createdAt?: string;
}

interface GatewayStatusRow {
  provider: string;
  configured: boolean;
  status: 'CONFIGURED' | 'NOT_CONFIGURED';
  message: string;
}

function ErpPaymentsContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const intentIdem = React.useRef(new IdempotencyIntentController());
  const captureIdem = React.useRef(new IdempotencyIntentController());

  // Intent form
  const [orderId, setOrderId] = React.useState('');
  const [paymentMethod, setPaymentMethod] = React.useState('CASH_ON_DELIVERY');
  const [collectionSource, setCollectionSource] = React.useState('PLATFORM');
  const [collectingOrgId, setCollectingOrgId] = React.useState('');
  const [amount, setAmount] = React.useState('');

  // Capture & Cancel forms
  const [captureIntentId, setCaptureIntentId] = React.useState('');
  const [providerRef, setProviderRef] = React.useState('');
  const [capturedAmount, setCapturedAmount] = React.useState('');
  const [confirmCaptureOpen, setConfirmCaptureOpen] = React.useState(false);
  const [cancelIntentRow, setCancelIntentRow] = React.useState<PaymentIntentRow | null>(null);
  const intentsPag = usePaginated({ initialLimit: 10 });

  const intentsQuery = useQuery({
    queryKey: ['payments', 'intents', activeScope] as const,
    queryFn: () => apiRequest<PaymentIntentRow[]>('/payments/intents', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: hasPermission(CAPABILITIES.PAYMENTS_MANAGE),
  });

  const gatewaysQuery = useQuery({
    queryKey: ['payments', 'gateways-status'] as const,
    queryFn: () => apiRequest<GatewayStatusRow[]>('/payments/gateways/status', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: hasPermission(CAPABILITIES.PAYMENTS_MANAGE),
  });

  const cancelIntentMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiRequest(`/payments/intents/${id}/cancel`, {
        method: 'POST',
        body: { reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setCancelIntentRow(null);
      void queryClient.invalidateQueries({ queryKey: ['payments', 'intents'] });
      toast({ variant: 'success', title: 'Payment intent cancelled' });
    },
    onError: (err) =>
      toast({
        variant: 'error',
        title: 'Cancel failed',
        description: err instanceof Error ? err.message : '',
      }),
  });

  const createIntentMutation = useMutation({
    mutationFn: () => {
      const payload = {
        orderId: orderId.trim(),
        paymentMethod,
        collectionSource,
        collectingOrganizationId: collectingOrgId.trim(),
        amount: amount.trim(),
      };
      return apiRequest('/payments/intents', {
        method: 'POST',
        body: payload,
        idempotencyKey: intentIdem.current.getKeyForPayload(payload),
        scope: activeScope,
      });
    },
    onSuccess: () => {
      intentIdem.current.markSucceeded();
      void queryClient.invalidateQueries({ queryKey: ['payments', 'intents'] });
      toast({ variant: 'success', title: 'Payment intent recorded by backend' });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && (err.status === 400 || err.status === 422)) {
        intentIdem.current.markTerminalRejection();
      }
      toast({ variant: 'error', title: 'Payment intent failed', description: err instanceof Error ? err.message : '' });
    },
  });

  const captureMutation = useMutation({
    mutationFn: () => {
      const payload = {
        providerReference: providerRef.trim(),
        capturedAmount: capturedAmount.trim(),
      };
      return apiRequest(`/payments/intents/${captureIntentId.trim()}/capture`, {
        method: 'POST',
        body: payload,
        idempotencyKey: captureIdem.current.getKeyForPayload(payload),
        scope: activeScope,
      });
    },
    onSuccess: () => {
      captureIdem.current.markSucceeded();
      setConfirmCaptureOpen(false);
      setProviderRef('');
      void queryClient.invalidateQueries({ queryKey: ['payments', 'intents'] });
      toast({ variant: 'success', title: 'Payment capture confirmed by backend' });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && (err.status === 400 || err.status === 422)) {
        captureIdem.current.markTerminalRejection();
      }
      toast({ variant: 'error', title: 'Payment capture failed', description: err instanceof Error ? err.message : '' });
    },
  });

  const intents = Array.isArray(intentsQuery.data?.data) ? intentsQuery.data.data : [];
  const gateways = Array.isArray(gatewaysQuery.data?.data) ? gatewaysQuery.data.data : [];
  const filteredIntents = intents.filter((r) => {
    if (intentsPag.status && r.status !== intentsPag.status) return false;
    const q = intentsPag.search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.intentNumber.toLowerCase().includes(q) ||
      r.paymentMethod.toLowerCase().includes(q) ||
      r.status.toLowerCase().includes(q)
    );
  });
  const intentSlice = slicePaginated(filteredIntents, intentsPag.page, intentsPag.limit);

  const cols: DataTableColumn<PaymentIntentRow>[] = [
    { id: 'num', header: 'Intent #', accessor: (r) => <span className="font-mono text-xs">{r.intentNumber}</span> },
    { id: 'method', header: 'Method / Source', accessor: (r) => `${r.paymentMethod} (${r.collectionSource})` },
    { id: 'amt', header: 'Amount (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.amount} className="tabular-nums" /> },
    { id: 'cap', header: 'Captured', align: 'right', accessor: (r) => <MoneyDisplay amount={r.capturedAmount} className="tabular-nums font-semibold" /> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'CAPTURED' ? 'positive' : r.status === 'CANCELLED' ? 'neutral' : 'warning'}>{r.status}</Badge> },
    { id: 'date', header: 'Created', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {hasPermission(CAPABILITIES.PAYMENTS_CAPTURE) && (r.status === 'PENDING' || r.status === 'AUTHORIZED') ? (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setCaptureIntentId(r.id);
                setCapturedAmount(r.amount);
              }}
            >
              Capture
            </Button>
          ) : null}
          {hasPermission(CAPABILITIES.PAYMENTS_MANAGE) && (r.status === 'PENDING' || r.status === 'AUTHORIZED') ? (
            <Button variant="danger" size="sm" onClick={() => setCancelIntentRow(r)}>
              Void
            </Button>
          ) : null}
          {r.status !== 'PENDING' && r.status !== 'AUTHORIZED' ? (
            <span className="text-xs text-[var(--text-secondary)]">—</span>
          ) : null}
        </div>
      ),
    },
  ];

  const canManage = hasPermission(CAPABILITIES.PAYMENTS_MANAGE);
  const canCreate = hasPermission(CAPABILITIES.PAYMENTS_CREATE);
  const canCapture = hasPermission(CAPABILITIES.PAYMENTS_CAPTURE);
  const hasForms = canCreate || canCapture;

  const totalIntentPoisha = intents.reduce(
    (acc, r) => acc + (isValidDecimalString(r.amount) ? parseBdtToPoisha(r.amount) : 0n),
    0n,
  );
  const totalCapturedPoisha = intents.reduce(
    (acc, r) => acc + (isValidDecimalString(r.capturedAmount) ? parseBdtToPoisha(r.capturedAmount) : 0n),
    0n,
  );
  const totalRefundedPoisha = intents.reduce(
    (acc, r) => acc + (isValidDecimalString(r.refundedAmount) ? parseBdtToPoisha(r.refundedAmount) : 0n),
    0n,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Payments &amp; Collection Reconciliation
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            High-risk financial operations require explicit capabilities (no global-admin bypass) and
            per-intent Idempotency-Keys. Never collects raw card numbers or payment secrets.
          </p>
        </div>
        <Badge variant="brand" className="tabular-nums">
          {intents.length} Payment Intents
        </Badge>
      </div>

      {canManage ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <MetricCard
            label="Total Intents Volume"
            value={formatPoishaAsBdt(totalIntentPoisha)}
            helperText={`${intents.length} payment intents`}
            tone="info"
            privacyMask
            isLoading={intentsQuery.isLoading}
          />
          <MetricCard
            label="Captured Collections"
            value={formatPoishaAsBdt(totalCapturedPoisha)}
            helperText="Verified & reconciled"
            tone="positive"
            privacyMask
            isLoading={intentsQuery.isLoading}
          />
          <MetricCard
            label="Refunded Volume"
            value={formatPoishaAsBdt(totalRefundedPoisha)}
            helperText="Cumulative refunds"
            tone="negative"
            privacyMask
            isLoading={intentsQuery.isLoading}
          />
        </div>
      ) : null}

      {canManage && gateways.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {gateways.map((gw) => (
            <div
              key={gw.provider}
              className="flex items-start justify-between gap-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3"
            >
              <div>
                <p className="font-mono text-xs font-semibold text-[var(--text-primary)]">{gw.provider}</p>
                <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{gw.message}</p>
              </div>
              <Badge variant={gw.configured ? 'positive' : 'warning'}>
                {gw.configured ? 'Configured' : 'Not Configured'}
              </Badge>
            </div>
          ))}
        </div>
      ) : null}

      <div className={canManage && hasForms ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-5'}>
        {canManage ? (
          <div className={hasForms ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={cols}
              rows={intentSlice.pageRows}
              getRowId={(r) => r.id}
              isLoading={intentsQuery.isLoading}
              searchValue={intentsPag.search}
              onSearchChange={intentsPag.setSearch}
              searchPlaceholder="Search intent #, method…"
              page={intentSlice.safePage}
              totalPages={intentSlice.totalPages}
              totalItems={intentSlice.totalItems}
              onPageChange={intentsPag.setPage}
              toolbarExtra={
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Filter payment status"
                    value={intentsPag.status}
                    onChange={(e) => intentsPag.setStatus(e.target.value)}
                    options={[
                      { value: '', label: 'All Statuses' },
                      { value: 'PENDING', label: 'Pending' },
                      { value: 'CAPTURED', label: 'Captured' },
                      { value: 'CANCELLED', label: 'Cancelled' },
                      { value: 'PARTIALLY_REFUNDED', label: 'Partially Refunded' },
                      { value: 'REFUNDED', label: 'Refunded' },
                    ]}
                    className="w-40"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={filteredIntents.length === 0}
                    onClick={() =>
                      downloadCsv(
                        'payment-intents.csv',
                        ['Intent #', 'Method', 'Source', 'Amount (BDT)', 'Captured (BDT)', 'Status', 'Created'],
                        filteredIntents.map((r) => [
                          r.intentNumber,
                          r.paymentMethod,
                          r.collectionSource,
                          r.amount,
                          r.capturedAmount,
                          r.status,
                          r.createdAt ?? '',
                        ]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    CSV
                  </Button>
                </div>
              }
              emptyTitle="No payment intents recorded yet"
            />
          </div>
        ) : null}

        {hasForms ? (
          <div className="space-y-5 lg:sticky lg:top-20 lg:h-fit">
            {canCreate ? (
              <Card>
                <CardHeader>
                  <CardTitle>Create Payment Intent (Idempotent)</CardTitle>
                  <CardDescription className="font-mono">POST /api/v1/payments/intents</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <FormField id="pay-order" label="Order" required>
                    <EntitySelect
                      id="pay-order"
                      endpoint="/orders"
                      serverSearch
                      value={orderId}
                      onChange={(val) => setOrderId(val)}
                      placeholder="Select order…"
                      searchPlaceholder="Search orders…"
                      mapItem={(item: Record<string, unknown>) => ({
                        value: String(item.id ?? ''),
                        label: String(item.orderNumber ?? item.id ?? ''),
                        sublabel: item.totalAmount ? `৳ ${String(item.totalAmount)}` : undefined,
                      })}
                    />
                  </FormField>
                  <FormField id="pay-org" label="Collecting Organization" required>
                    <EntitySelect
                      id="pay-org"
                      endpoint="/organizations"
                      value={collectingOrgId}
                      onChange={(val) => setCollectingOrgId(val)}
                      placeholder="Select collecting organization…"
                    />
                  </FormField>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <FormField id="pay-method" label="Payment Method" required>
                      <Select
                        id="pay-method"
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value)}
                        options={[
                          { value: 'CASH_ON_DELIVERY', label: 'Cash on Delivery' },
                          { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
                          { value: 'BKASH', label: 'bKash' },
                          { value: 'NAGAD', label: 'Nagad' },
                          { value: 'SSLCOMMERZ_CARD', label: 'SSLCommerz Card' },
                          { value: 'WALLET', label: 'Wallet' },
                        ]}
                      />
                    </FormField>
                    <FormField id="pay-src" label="Collection Source" required>
                      <Select
                        id="pay-src"
                        value={collectionSource}
                        onChange={(e) => setCollectionSource(e.target.value)}
                        options={[
                          { value: 'PLATFORM', label: 'Platform Collection' },
                          { value: 'FULFILLMENT_SOURCE', label: 'Fulfillment Source' },
                        ]}
                      />
                    </FormField>
                  </div>
                  <FormField id="pay-amt" label="Amount (BDT Decimal String)" required>
                    <Input id="pay-amt" className="tabular-nums" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="450.00" />
                  </FormField>
                  <Button
                    variant="primary"
                    className="w-full"
                    disabled={!orderId || !collectingOrgId || !amount}
                    onClick={() => createIntentMutation.mutate()}
                    isLoading={createIntentMutation.isPending}
                  >
                    Create Payment Intent
                  </Button>
                </CardContent>
              </Card>
            ) : null}

            {canCapture ? (
              <Card>
                <CardHeader>
                  <CardTitle>Capture Verified Payment</CardTitle>
                  <CardDescription>
                    <span className="font-mono">POST /api/v1/payments/intents/:id/capture</span> — requires confirmation and Idempotency-Key.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <FormField id="cap-id" label="Payment Intent" required>
                    <EntitySelect
                      id="cap-id"
                      options={intents
                        .filter((i) => i.status === 'PENDING' || i.status === 'AUTHORIZED')
                        .map((i) => ({
                          value: i.id,
                          label: i.intentNumber,
                          sublabel: `${i.paymentMethod} · ৳ ${i.amount}`,
                        }))}
                      value={captureIntentId}
                      onChange={(val) => {
                        setCaptureIntentId(val);
                        const hit = intents.find((i) => i.id === val);
                        if (hit) setCapturedAmount(hit.amount);
                      }}
                      placeholder="Select pending intent…"
                    />
                  </FormField>
                  <FormField id="cap-ref" label="Gateway / Receipt Reference" required>
                    <Input id="cap-ref" className="font-mono" value={providerRef} onChange={(e) => setProviderRef(e.target.value)} />
                  </FormField>
                  <FormField id="cap-amt" label="Captured Amount (BDT)" required>
                    <Input id="cap-amt" className="tabular-nums" value={capturedAmount} onChange={(e) => setCapturedAmount(e.target.value)} placeholder="450.00" />
                  </FormField>
                  <Button
                    variant="primary"
                    className="w-full"
                    disabled={!captureIntentId || !providerRef || !capturedAmount}
                    onClick={() => setConfirmCaptureOpen(true)}
                  >
                    Capture Payment
                  </Button>
                </CardContent>
              </Card>
            ) : null}
          </div>
        ) : null}
      </div>

      <ConfirmationDialog
        open={confirmCaptureOpen}
        onClose={() => setConfirmCaptureOpen(false)}
        title="Confirm Payment Capture?"
        description="Capturing records collected funds and triggers idempotent accounting journal posting. Never retried automatically on timeout."
        confirmLabel="Confirm Capture"
        isSubmitting={captureMutation.isPending}
        onConfirm={() => captureMutation.mutate()}
      />

      <ConfirmationDialog
        open={Boolean(cancelIntentRow)}
        onClose={() => setCancelIntentRow(null)}
        title={`Void Payment Intent ${cancelIntentRow?.intentNumber ?? ''}?`}
        description="Cancels this pending payment intent so it can no longer be captured."
        confirmLabel="Void Intent"
        destructive
        requireReason
        reasonLabel="Cancellation reason"
        isSubmitting={cancelIntentMutation.isPending}
        onConfirm={(reason) => {
          if (cancelIntentRow) {
            cancelIntentMutation.mutate({ id: cancelIntentRow.id, reason: reason || 'Voided by operator' });
          }
        }}
      />
    </div>
  );
}

export default function ErpPaymentsPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          anyOf: [
            CAPABILITIES.PAYMENTS_CREATE,
            CAPABILITIES.PAYMENTS_MANAGE,
            CAPABILITIES.PAYMENTS_CAPTURE,
            CAPABILITIES.PAYMENTS_REFUND,
          ],
        },
        allowedScopes: ['ORGANIZATION', 'PARTNER', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="payments:create OR payments:manage OR payments:capture OR payments:refund (no admin bypass)"
    >
      <ErpPaymentsContent />
    </RouteGuard>
  );
}
