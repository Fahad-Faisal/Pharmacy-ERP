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

interface RefundRow {
  id: string;
  refundNumber: string;
  paymentIntentId: string;
  amount: string;
  reason: string;
  status: string;
  requestedBy?: string | null;
  approvedBy?: string | null;
  processedAt?: string;
}

function ErpRefundsContent() {
  const { activeScope, hasPermission, principal } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const refundIdem = React.useRef(new IdempotencyIntentController());
  const approveIdem = React.useRef(new IdempotencyIntentController());

  const [paymentIntentId, setPaymentIntentId] = React.useState('');
  const [orderReturnId, setOrderReturnId] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [approveRow, setApproveRow] = React.useState<RefundRow | null>(null);
  const [rejectRow, setRejectRow] = React.useState<RefundRow | null>(null);
  const refundsPag = usePaginated({ initialLimit: 10 });

  const refundsQuery = useQuery({
    queryKey: ['payments', 'refunds', activeScope] as const,
    queryFn: () => apiRequest<RefundRow[]>('/payments/refunds', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: hasPermission(CAPABILITIES.PAYMENTS_REFUND),
  });

  const refundMutation = useMutation({
    mutationFn: (reason: string) => {
      const payload = {
        paymentIntentId: paymentIntentId.trim(),
        orderReturnId: orderReturnId.trim() || undefined,
        amount: amount.trim(),
        reason,
      };
      return apiRequest('/payments/refunds', {
        method: 'POST',
        body: payload,
        idempotencyKey: refundIdem.current.getKeyForPayload(payload),
        scope: activeScope,
      });
    },
    onSuccess: () => {
      refundIdem.current.markSucceeded();
      setConfirmOpen(false);
      setAmount('');
      void queryClient.invalidateQueries({ queryKey: ['payments', 'refunds'] });
      toast({ variant: 'success', title: 'Refund issued and logged by backend' });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && (err.status === 400 || err.status === 422)) {
        refundIdem.current.markTerminalRejection();
      }
      toast({ variant: 'error', title: 'Refund failed', description: err instanceof Error ? err.message : '' });
    },
  });

  const approveRefundMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/payments/refunds/${id}/approve`, {
        method: 'POST',
        idempotencyKey: approveIdem.current.getKeyForPayload({ refundId: id }),
        scope: activeScope,
      }),
    onSuccess: () => {
      approveIdem.current.markSucceeded();
      setApproveRow(null);
      void queryClient.invalidateQueries({ queryKey: ['payments', 'refunds'] });
      toast({ variant: 'success', title: 'Refund approved & processed' });
    },
    onError: (err) => {
      if (err instanceof ApiClientError && (err.status === 400 || err.status === 409 || err.status === 422)) {
        approveIdem.current.markTerminalRejection();
      }
      toast({ variant: 'error', title: 'Approval failed', description: err instanceof Error ? err.message : '' });
    },
  });

  const rejectRefundMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiRequest(`/payments/refunds/${id}/reject`, {
        method: 'POST',
        body: { reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRejectRow(null);
      void queryClient.invalidateQueries({ queryKey: ['payments', 'refunds'] });
      toast({ variant: 'success', title: 'Refund request rejected' });
    },
    onError: (err) =>
      toast({ variant: 'error', title: 'Rejection failed', description: err instanceof Error ? err.message : '' }),
  });

  const refunds = Array.isArray(refundsQuery.data?.data) ? refundsQuery.data.data : [];
  const filteredRefunds = refunds.filter((r) => {
    if (refundsPag.status && r.status !== refundsPag.status) return false;
    const q = refundsPag.search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.refundNumber.toLowerCase().includes(q) ||
      r.reason.toLowerCase().includes(q) ||
      r.status.toLowerCase().includes(q)
    );
  });
  const refundSlice = slicePaginated(filteredRefunds, refundsPag.page, refundsPag.limit);

  const cols: DataTableColumn<RefundRow>[] = [
    { id: 'num', header: 'Refund #', accessor: (r) => <span className="font-mono text-xs">{r.refundNumber}</span> },
    { id: 'amt', header: 'Amount (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.amount} className="tabular-nums font-semibold" /> },
    { id: 'reason', header: 'Reason', accessor: (r) => r.reason },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge
          variant={
            r.status === 'PROCESSED'
              ? 'positive'
              : r.status === 'REJECTED'
                ? 'negative'
                : 'warning'
          }
        >
          {r.status}
        </Badge>
      ),
    },
    { id: 'date', header: 'Processed', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.processedAt)}</span> },
    {
      id: 'act',
      header: 'Maker-Checker',
      accessor: (r) =>
        r.status === 'PENDING' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="primary"
              size="sm"
              disabled={Boolean(principal?.userId && r.requestedBy === principal.userId)}
              onClick={() => setApproveRow(r)}
            >
              Approve
            </Button>
            <Button variant="danger" size="sm" onClick={() => setRejectRow(r)}>
              Reject
            </Button>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const canRefund = hasPermission(CAPABILITIES.PAYMENTS_REFUND);
  const totalRefundedPoisha = refunds.reduce(
    (acc, r) => acc + (isValidDecimalString(r.amount) ? parseBdtToPoisha(r.amount) : 0n),
    0n,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Customer Refunds
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Irreversible financial disbursement requiring explicit <code className="font-mono">payments:refund</code>{' '}
            capability, mandatory reason capture, and per-intent Idempotency-Key.
          </p>
        </div>
        <Badge variant="negative" className="tabular-nums">
          {refunds.length} Refunds Issued
        </Badge>
      </div>

      {canRefund ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <MetricCard
            label="Total Disbursed Refunds"
            value={formatPoishaAsBdt(totalRefundedPoisha)}
            helperText="Immutable ledger disbursements"
            tone="negative"
            privacyMask
            isLoading={refundsQuery.isLoading}
          />
          <MetricCard
            label="Refund Records"
            value={refunds.length}
            helperText="Audited with mandatory reason"
            tone="warning"
            isLoading={refundsQuery.isLoading}
          />
        </div>
      ) : null}

      {canRefund ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DataTable
              columns={cols}
              rows={refundSlice.pageRows}
              getRowId={(r) => r.id}
              isLoading={refundsQuery.isLoading}
              searchValue={refundsPag.search}
              onSearchChange={refundsPag.setSearch}
              searchPlaceholder="Search refund #, reason…"
              page={refundSlice.safePage}
              totalPages={refundSlice.totalPages}
              totalItems={refundSlice.totalItems}
              onPageChange={refundsPag.setPage}
              toolbarExtra={
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Filter refund status"
                    value={refundsPag.status}
                    onChange={(e) => refundsPag.setStatus(e.target.value)}
                    options={[
                      { value: '', label: 'All Statuses' },
                      { value: 'PENDING', label: 'Pending' },
                      { value: 'PROCESSED', label: 'Processed' },
                      { value: 'REJECTED', label: 'Rejected' },
                    ]}
                    className="w-36"
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={filteredRefunds.length === 0}
                    onClick={() =>
                      downloadCsv(
                        'refunds.csv',
                        ['Refund #', 'Amount (BDT)', 'Reason', 'Status', 'Processed At'],
                        filteredRefunds.map((r) => [
                          r.refundNumber,
                          r.amount,
                          r.reason,
                          r.status,
                          r.processedAt ?? '',
                        ]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    CSV
                  </Button>
                </div>
              }
              emptyTitle="No refunds processed yet"
            />
          </div>

          <Card className="h-fit lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle>Issue Refund (Idempotent)</CardTitle>
              <CardDescription className="font-mono">POST /api/v1/payments/refunds</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <FormField id="rf-intent" label="Captured Payment Intent" required>
                <EntitySelect
                  id="rf-intent"
                  endpoint="/payments/intents"
                  value={paymentIntentId}
                  onChange={(val) => setPaymentIntentId(val)}
                  placeholder="Select payment intent…"
                  mapItem={(item: Record<string, unknown>) => ({
                    value: String(item.id ?? ''),
                    label: String(item.intentNumber ?? item.id ?? ''),
                    sublabel: `${String(item.status ?? '')} · ৳ ${String(item.capturedAmount ?? item.amount ?? '0.00')}`,
                  })}
                />
              </FormField>
              <FormField id="rf-ret" label="Order Return (optional)">
                <EntitySelect
                  id="rf-ret"
                  endpoint="/orders/returns"
                  value={orderReturnId}
                  onChange={(val) => setOrderReturnId(val)}
                  placeholder="Optional linked return…"
                  mapItem={(item: Record<string, unknown>) => ({
                    value: String(item.id ?? ''),
                    label: String(item.returnNumber ?? item.id ?? ''),
                    sublabel: String(item.status ?? ''),
                  })}
                />
              </FormField>
              <FormField id="rf-amt" label="Refund Amount (BDT Decimal String)" required>
                <Input id="rf-amt" className="tabular-nums" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="150.00" />
              </FormField>
              <Button
                variant="danger"
                className="w-full"
                disabled={!paymentIntentId.trim() || !amount.trim()}
                onClick={() => setConfirmOpen(true)}
              >
                Issue Refund
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <ConfirmationDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Submit Refund Request?"
        description={`Submitting a refund request of ৳ ${amount || '0.00'} creates a PENDING refund requiring second-party maker-checker approval.`}
        confirmLabel="Submit Request"
        destructive
        requireReason
        reasonLabel="Mandatory audit reason for refund"
        isSubmitting={refundMutation.isPending}
        onConfirm={(reason) => refundMutation.mutate(reason || 'Customer refund')}
      />

      <ConfirmationDialog
        open={Boolean(approveRow)}
        onClose={() => setApproveRow(null)}
        title={`Approve & Disburse Refund ${approveRow?.refundNumber ?? ''}?`}
        description="Enforces maker-checker (requested_by != approved_by) and posts RefundIssued to accounting."
        confirmLabel="Approve & Process"
        isSubmitting={approveRefundMutation.isPending}
        onConfirm={() => {
          if (approveRow) approveRefundMutation.mutate(approveRow.id);
        }}
      />

      <ConfirmationDialog
        open={Boolean(rejectRow)}
        onClose={() => setRejectRow(null)}
        title={`Reject Refund ${rejectRow?.refundNumber ?? ''}?`}
        description="Marks this pending refund request as REJECTED."
        confirmLabel="Reject Refund"
        destructive
        requireReason
        reasonLabel="Rejection reason"
        isSubmitting={rejectRefundMutation.isPending}
        onConfirm={(reason) => {
          if (rejectRow) rejectRefundMutation.mutate({ id: rejectRow.id, reason: reason || 'Rejected' });
        }}
      />
    </div>
  );
}

export default function ErpRefundsPage() {
  return (
    <RouteGuard
      predicate={{
        capability: { anyOf: [CAPABILITIES.PAYMENTS_REFUND, CAPABILITIES.PAYMENTS_MANAGE] },
        allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="payments:refund OR payments:manage (no admin bypass)"
    >
      <ErpRefundsContent />
    </RouteGuard>
  );
}
