'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Plus, Trash2 } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MoneyDisplay } from '@/components/data-display/money-display';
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
import type { SupplierRecord } from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys } from '@/lib/query/query-client';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { paginateRows } from '@/features/ops-supply/table-helpers';
import { formatDate, formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface PurchaseOrderRow {
  id: string;
  poNumber: string;
  supplierName?: string;
  ownershipType: string;
  status: string;
  totalAmount: string;
  currency?: string;
  expectedDeliveryDate?: string | null;
  createdAt?: string;
}

interface PurchaseOrderDetail extends PurchaseOrderRow {
  lines?: Array<{
    id: string;
    productId: string;
    sku?: string;
    brandName?: string;
    orderedQty: string;
    receivedQty: string;
    unitCost: string;
    lineTotal: string;
  }>;
}

interface GrnRow {
  id: string;
  grnNumber: string;
  poNumber?: string;
  supplierName?: string;
  status: string;
  receivedAt?: string;
}

interface GrnDetail extends GrnRow {
  lines?: Array<{
    id: string;
    brandName?: string;
    batchNumber: string;
    expiryDate: string;
    receivedQty: string;
    acceptedQty: string;
    rejectedQty: string;
    qualityStatus: string;
  }>;
}

interface SupplierInvoiceRow {
  id: string;
  invoiceNumber: string;
  supplierName?: string;
  totalAmount: string;
  paidAmount?: string;
  status: string;
  dueDate?: string;
}

interface RequisitionRow {
  id: string;
  prNumber: string;
  locationName?: string;
  status: string;
  lineCount?: number;
  notes?: string | null;
  createdAt?: string;
}

interface SupplierReturnRow {
  id: string;
  returnNumber: string;
  supplierName?: string;
  locationName?: string;
  brandName?: string;
  batchNumber?: string;
  qty: string;
  reason: string;
  status: string;
}

interface PoLineDraft {
  productId: string;
  orderedQty: string;
  unitCost: string;
}

function ErpProcurementContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('suppliers');
  const tablePager = usePaginated({ initialLimit: 15 });
  const scopeKey = { orgId: activeScope.organizationId, locId: activeScope.locationId };
  const poIdem = React.useRef(new IdempotencyIntentController());
  const grnIdem = React.useRef(new IdempotencyIntentController());
  const payIdem = React.useRef(new IdempotencyIntentController());

  // Supplier form
  const [supCode, setSupCode] = React.useState('');
  const [supName, setSupName] = React.useState('');
  const [supType, setSupType] = React.useState('DISTRIBUTOR');

  // Multi-line PO creation
  const [poSupplierId, setPoSupplierId] = React.useState('');
  const [poDestLocId, setPoDestLocId] = React.useState('');
  const [poOwnerOrgId, setPoOwnerOrgId] = React.useState('');
  const [poLines, setPoLines] = React.useState<PoLineDraft[]>([
    { productId: '', orderedQty: '', unitCost: '' },
  ]);

  // Edit / Deactivate Supplier
  const [editSupplier, setEditSupplier] = React.useState<SupplierRecord | null>(null);
  const [editSupName, setEditSupName] = React.useState('');
  const [editSupType, setEditSupType] = React.useState('DISTRIBUTOR');
  const [editSupTerms, setEditSupTerms] = React.useState('30');
  const [editSupStatus, setEditSupStatus] = React.useState('ACTIVE');
  const [deactivateSupplierId, setDeactivateSupplierId] = React.useState<string | null>(null);

  // Edit / Cancel / Reject / Detail PO
  const [editPo, setEditPo] = React.useState<PurchaseOrderRow | null>(null);
  const [editPoOwnership, setEditPoOwnership] = React.useState('COMPANY_OWNED');
  const [editPoExpectedDate, setEditPoExpectedDate] = React.useState('');
  const [cancelPoId, setCancelPoId] = React.useState<string | null>(null);
  const [rejectPoId, setRejectPoId] = React.useState<string | null>(null);
  const [detailPoId, setDetailPoId] = React.useState<string | null>(null);

  // GRN creation & detail
  const [grnPoId, setGrnPoId] = React.useState('');
  const [grnPoLineId, setGrnPoLineId] = React.useState('');
  const [grnBatchNum, setGrnBatchNum] = React.useState('');
  const [grnExpiry, setGrnExpiry] = React.useState('');
  const [grnReceivedQty, setGrnReceivedQty] = React.useState('');
  const [grnAcceptedQty, setGrnAcceptedQty] = React.useState('');
  const [grnRejectedQty, setGrnRejectedQty] = React.useState('0');
  const [grnQuality, setGrnQuality] = React.useState<'PASSED' | 'QUARANTINE' | 'FAILED'>('PASSED');
  const [detailGrnId, setDetailGrnId] = React.useState<string | null>(null);

  // Supplier Invoice & Payment
  const [invSupplierId, setInvSupplierId] = React.useState('');
  const [invPoId, setInvPoId] = React.useState('');
  const [invNumber, setInvNumber] = React.useState('');
  const [invAmount, setInvAmount] = React.useState('');
  const [invDueDate, setInvDueDate] = React.useState('');
  const [payInvoice, setPayInvoice] = React.useState<SupplierInvoiceRow | null>(null);
  const [payAmount, setPayAmount] = React.useState('');
  const [payReference, setPayReference] = React.useState('');

  // Requisition creation
  const [prLocId, setPrLocId] = React.useState('');
  const [prProdId, setPrProdId] = React.useState('');
  const [prQty, setPrQty] = React.useState('');
  const [prNotes, setPrNotes] = React.useState('');

  // Supplier Return creation
  const [sretSupplierId, setSretSupplierId] = React.useState('');
  const [sretLocId, setSretLocId] = React.useState('');
  const [sretProdId, setSretProdId] = React.useState('');
  const [sretBatchId, setSretBatchId] = React.useState('');
  const [sretQty, setSretQty] = React.useState('');
  const [sretReason, setSretReason] = React.useState('');

  const canManageSuppliers = hasPermission(CAPABILITIES.PROCUREMENT_MANAGE);
  const canCreatePo = hasPermission(CAPABILITIES.PROCUREMENT_PO_CREATE);
  const canApprovePo = hasPermission(CAPABILITIES.PROCUREMENT_PO_APPROVE);
  const canReceive = hasPermission(CAPABILITIES.PROCUREMENT_RECEIVE);

  const suppliersQuery = useQuery({
    queryKey: queryKeys.procurement.suppliers(scopeKey),
    queryFn: () => apiRequest<SupplierRecord[]>('/procurement/suppliers', { scope: activeScope }),
  });

  const posQuery = useQuery({
    queryKey: ['procurement', 'pos', scopeKey] as const,
    queryFn: () => apiRequest<PurchaseOrderRow[]>('/procurement/purchase-orders', { scope: activeScope }),
  });

  const poDetailQuery = useQuery({
    queryKey: ['procurement', 'po-detail', detailPoId] as const,
    queryFn: () => apiRequest<PurchaseOrderDetail>(`/procurement/purchase-orders/${detailPoId}`, { scope: activeScope }),
    enabled: Boolean(detailPoId),
  });

  const grnsQuery = useQuery({
    queryKey: ['procurement', 'grns', scopeKey] as const,
    queryFn: () => apiRequest<GrnRow[]>('/procurement/grns', { scope: activeScope }),
  });

  const grnDetailQuery = useQuery({
    queryKey: ['procurement', 'grn-detail', detailGrnId] as const,
    queryFn: () => apiRequest<GrnDetail>(`/procurement/grns/${detailGrnId}`, { scope: activeScope }),
    enabled: Boolean(detailGrnId),
  });

  const invoicesQuery = useQuery({
    queryKey: ['procurement', 'invoices', scopeKey] as const,
    queryFn: () => apiRequest<SupplierInvoiceRow[]>('/procurement/invoices', { scope: activeScope }),
  });

  const requisitionsQuery = useQuery({
    queryKey: ['procurement', 'requisitions', scopeKey] as const,
    queryFn: () => apiRequest<RequisitionRow[]>('/procurement/requisitions', { scope: activeScope }),
    enabled: tab === 'requisitions',
  });

  const supplierReturnsQuery = useQuery({
    queryKey: ['procurement', 'supplier-returns', scopeKey] as const,
    queryFn: () => apiRequest<SupplierReturnRow[]>('/procurement/supplier-returns', { scope: activeScope }),
    enabled: tab === 'returns',
  });

  const createSupplierMutation = useMutation({
    mutationFn: () =>
      apiRequest('/procurement/suppliers', {
        method: 'POST',
        body: { code: supCode.trim(), name: supName.trim(), supplierType: supType },
        scope: activeScope,
      }),
    onSuccess: () => {
      setSupCode('');
      setSupName('');
      void queryClient.invalidateQueries({ queryKey: queryKeys.procurement.suppliers(scopeKey) });
      toast({ variant: 'success', title: 'Supplier created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Failed', description: e instanceof Error ? e.message : '' }),
  });

  const createPoMutation = useMutation({
    mutationFn: () => {
      const validLines = poLines
        .filter((l) => l.productId.trim() && l.orderedQty.trim() && l.unitCost.trim())
        .map((l) => ({
          productId: l.productId.trim(),
          orderedQty: l.orderedQty.trim(),
          unitCost: l.unitCost.trim(),
        }));
      const payload = {
        supplierId: poSupplierId.trim(),
        destinationLocationId: poDestLocId.trim(),
        ownerOrganizationId: poOwnerOrgId.trim(),
        lines: validLines,
      };
      return apiRequest('/procurement/purchase-orders', {
        method: 'POST',
        body: payload,
        idempotencyKey: poIdem.current.getKeyForPayload(payload),
        scope: activeScope,
      });
    },
    onSuccess: () => {
      poIdem.current.markSucceeded();
      setPoLines([{ productId: '', orderedQty: '', unitCost: '' }]);
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'pos', scopeKey] });
      toast({ variant: 'success', title: 'Purchase order submitted' });
    },
    onError: (e) => toast({ variant: 'error', title: 'PO creation failed', description: e instanceof Error ? e.message : '' }),
  });

  const approvePoMutation = useMutation({
    mutationFn: (poId: string) =>
      apiRequest(`/procurement/purchase-orders/${poId}/approve`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'pos', scopeKey] });
      toast({ variant: 'success', title: 'Purchase order approved' });
    },
    onError: (e) => toast({ variant: 'error', title: 'PO approval failed', description: e instanceof Error ? e.message : '' }),
  });

  const rejectPoMutation = useMutation({
    mutationFn: ({ poId, reason }: { poId: string; reason?: string }) =>
      apiRequest(`/procurement/purchase-orders/${poId}/reject`, {
        method: 'POST',
        body: { reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRejectPoId(null);
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'pos', scopeKey] });
      toast({ variant: 'success', title: 'Purchase order rejected' });
    },
    onError: (e) => toast({ variant: 'error', title: 'PO reject failed', description: e instanceof Error ? e.message : '' }),
  });

  const createGrnMutation = useMutation({
    mutationFn: () => {
      const payload = {
        purchaseOrderId: grnPoId.trim(),
        lines: [
          {
            poLineId: grnPoLineId.trim(),
            batchNumber: grnBatchNum.trim(),
            expiryDate: grnExpiry,
            receivedQty: grnReceivedQty.trim(),
            acceptedQty: grnAcceptedQty.trim(),
            rejectedQty: grnRejectedQty.trim() || '0',
            qualityStatus: grnQuality,
          },
        ],
      };
      return apiRequest('/procurement/grns', {
        method: 'POST',
        body: payload,
        idempotencyKey: grnIdem.current.getKeyForPayload(payload),
        scope: activeScope,
      });
    },
    onSuccess: () => {
      grnIdem.current.markSucceeded();
      setGrnBatchNum('');
      setGrnReceivedQty('');
      setGrnAcceptedQty('');
      void queryClient.invalidateQueries({ queryKey: ['procurement'] });
      toast({ variant: 'success', title: 'Goods receipt note posted to stock ledger' });
    },
    onError: (e) => toast({ variant: 'error', title: 'GRN failed', description: e instanceof Error ? e.message : '' }),
  });

  const createInvoiceMutation = useMutation({
    mutationFn: () =>
      apiRequest('/procurement/invoices', {
        method: 'POST',
        body: {
          supplierId: invSupplierId.trim(),
          purchaseOrderId: invPoId.trim(),
          invoiceNumber: invNumber.trim(),
          totalAmount: invAmount.trim(),
          dueDate: invDueDate,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setInvNumber('');
      setInvAmount('');
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'invoices', scopeKey] });
      toast({ variant: 'success', title: 'Supplier invoice recorded' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Invoice failed', description: e instanceof Error ? e.message : '' }),
  });

  const payInvoiceMutation = useMutation({
    mutationFn: () => {
      if (!payInvoice) throw new Error('No invoice selected');
      const payload = {
        amount: payAmount.trim(),
        paymentReference: payReference.trim() || undefined,
      };
      return apiRequest(`/procurement/invoices/${payInvoice.id}/payments`, {
        method: 'POST',
        body: payload,
        idempotencyKey: payIdem.current.getKeyForPayload({ id: payInvoice.id, ...payload }),
        scope: activeScope,
      });
    },
    onSuccess: () => {
      payIdem.current.markSucceeded();
      setPayInvoice(null);
      setPayAmount('');
      setPayReference('');
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'invoices', scopeKey] });
      toast({ variant: 'success', title: 'Invoice payment recorded & SupplierInvoicePaid emitted' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Payment failed', description: e instanceof Error ? e.message : '' }),
  });

  const createRequisitionMutation = useMutation({
    mutationFn: () =>
      apiRequest('/procurement/requisitions', {
        method: 'POST',
        body: {
          locationId: prLocId.trim(),
          notes: prNotes.trim() || undefined,
          lines: [{ productId: prProdId.trim(), requestedQty: prQty.trim() }],
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setPrQty('');
      setPrNotes('');
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'requisitions'] });
      toast({ variant: 'success', title: 'Purchase requisition submitted' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Requisition failed', description: e instanceof Error ? e.message : '' }),
  });

  const approvePrMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/procurement/requisitions/${id}/approve`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'requisitions'] });
      toast({ variant: 'success', title: 'Purchase requisition approved' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Approval failed', description: e instanceof Error ? e.message : '' }),
  });

  const rejectPrMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/procurement/requisitions/${id}/reject`, {
        method: 'POST',
        body: { reason: 'Rejected' },
        scope: activeScope,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'requisitions'] });
      toast({ variant: 'success', title: 'Purchase requisition rejected' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Reject failed', description: e instanceof Error ? e.message : '' }),
  });

  const createSupplierReturnMutation = useMutation({
    mutationFn: () =>
      apiRequest('/procurement/supplier-returns', {
        method: 'POST',
        body: {
          supplierId: sretSupplierId.trim(),
          locationId: sretLocId.trim(),
          productId: sretProdId.trim(),
          batchId: sretBatchId.trim(),
          qty: sretQty.trim(),
          reason: sretReason.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setSretQty('');
      setSretReason('');
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'supplier-returns'] });
      toast({ variant: 'success', title: 'Supplier return requested' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Return failed', description: e instanceof Error ? e.message : '' }),
  });

  const approveSupplierReturnMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/procurement/supplier-returns/${id}/approve`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'supplier-returns'] });
      toast({ variant: 'success', title: 'Supplier return approved' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Approval failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateSupplierMutation = useMutation({
    mutationFn: () => {
      if (!editSupplier) throw new Error('No supplier selected');
      return apiRequest(`/procurement/suppliers/${editSupplier.id}`, {
        method: 'PATCH',
        body: {
          name: editSupName.trim() || undefined,
          supplierType: editSupType,
          paymentTermsDays: Number(editSupTerms) >= 0 ? Number(editSupTerms) : undefined,
          status: editSupStatus,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditSupplier(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.procurement.suppliers(scopeKey) });
      toast({ variant: 'success', title: 'Supplier updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateSupplierMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/procurement/suppliers/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setDeactivateSupplierId(null);
      void queryClient.invalidateQueries({ queryKey: queryKeys.procurement.suppliers(scopeKey) });
      toast({ variant: 'success', title: 'Supplier deactivated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Deactivation failed', description: e instanceof Error ? e.message : '' }),
  });

  const updatePoMutation = useMutation({
    mutationFn: () => {
      if (!editPo) throw new Error('No purchase order selected');
      return apiRequest(`/procurement/purchase-orders/${editPo.id}`, {
        method: 'PATCH',
        body: {
          ownershipType: editPoOwnership,
          expectedDeliveryDate: editPoExpectedDate || undefined,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditPo(null);
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'pos', scopeKey] });
      toast({ variant: 'success', title: 'Purchase order updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'PO update failed', description: e instanceof Error ? e.message : '' }),
  });

  const cancelPoMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/procurement/purchase-orders/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setCancelPoId(null);
      void queryClient.invalidateQueries({ queryKey: ['procurement', 'pos', scopeKey] });
      toast({ variant: 'success', title: 'Purchase order cancelled' });
    },
    onError: (e) => toast({ variant: 'error', title: 'PO cancellation failed', description: e instanceof Error ? e.message : '' }),
  });

  const suppliers = Array.isArray(suppliersQuery.data?.data) ? suppliersQuery.data.data : [];
  const pos = Array.isArray(posQuery.data?.data) ? posQuery.data.data : [];
  const grns = Array.isArray(grnsQuery.data?.data) ? grnsQuery.data.data : [];
  const invoices = Array.isArray(invoicesQuery.data?.data) ? invoicesQuery.data.data : [];
  const requisitions = Array.isArray(requisitionsQuery.data?.data) ? requisitionsQuery.data.data : [];
  const supplierReturns = Array.isArray(supplierReturnsQuery.data?.data) ? supplierReturnsQuery.data.data : [];

  const supplierCols: DataTableColumn<SupplierRecord>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Supplier Name', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'type', header: 'Type', accessor: (r) => <Badge variant="neutral">{r.supplierType}</Badge> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'ACTIVE' ? 'positive' : 'danger'}>{r.status || 'ACTIVE'}</Badge> },
    { id: 'terms', header: 'Terms', accessor: (r) => <span className="tabular-nums">{r.paymentTermsDays ? `${r.paymentTermsDays} days` : '—'}</span> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) =>
        canManageSuppliers ? (
          <div className="flex flex-wrap gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditSupplier(r);
                setEditSupName(r.name);
                setEditSupType(r.supplierType);
                setEditSupTerms(String(r.paymentTermsDays ?? 30));
                setEditSupStatus(r.status || 'ACTIVE');
              }}
            >
              Edit
            </Button>
            {r.status !== 'INACTIVE' ? (
              <Button variant="danger" size="sm" onClick={() => setDeactivateSupplierId(r.id)}>
                Deactivate
              </Button>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const poCols: DataTableColumn<PurchaseOrderRow>[] = [
    { id: 'num', header: 'PO #', accessor: (r) => <span className="font-mono text-xs">{r.poNumber}</span> },
    { id: 'sup', header: 'Supplier', accessor: (r) => r.supplierName || '—' },
    { id: 'own', header: 'Ownership', accessor: (r) => <Badge variant="neutral">{r.ownershipType}</Badge> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant="brand">{r.status}</Badge> },
    { id: 'total', header: 'Total (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.totalAmount} className="tabular-nums font-semibold" /> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => {
        const showApprove = canApprovePo && (r.status === 'PENDING_APPROVAL' || r.status === 'DRAFT');
        const showEdit = canCreatePo && (r.status === 'PENDING_APPROVAL' || r.status === 'DRAFT');
        const showCancel = canCreatePo && ['DRAFT', 'PENDING_APPROVAL', 'APPROVED'].includes(r.status);
        return (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline" size="sm" onClick={() => setDetailPoId(r.id)}>
              Lines
            </Button>
            {showApprove ? (
              <>
                <Button variant="primary" size="sm" onClick={() => approvePoMutation.mutate(r.id)} isLoading={approvePoMutation.isPending}>
                  Approve
                </Button>
                <Button variant="danger" size="sm" onClick={() => setRejectPoId(r.id)}>
                  Reject
                </Button>
              </>
            ) : null}
            {showEdit ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditPo(r);
                  setEditPoOwnership(r.ownershipType);
                  setEditPoExpectedDate(r.expectedDeliveryDate ? r.expectedDeliveryDate.slice(0, 10) : '');
                }}
              >
                Edit
              </Button>
            ) : null}
            {showCancel ? (
              <Button variant="danger" size="sm" onClick={() => setCancelPoId(r.id)}>
                Cancel
              </Button>
            ) : null}
          </div>
        );
      },
    },
  ];

  const grnCols: DataTableColumn<GrnRow>[] = [
    { id: 'num', header: 'GRN #', accessor: (r) => <span className="font-mono text-xs">{r.grnNumber}</span> },
    { id: 'po', header: 'PO #', accessor: (r) => <span className="font-mono text-xs">{r.poNumber || '—'}</span> },
    { id: 'sup', header: 'Supplier', accessor: (r) => r.supplierName || '—' },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant="positive">{r.status}</Badge> },
    { id: 'date', header: 'Received', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.receivedAt)}</span> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) => (
        <Button variant="outline" size="sm" onClick={() => setDetailGrnId(r.id)}>
          Lines
        </Button>
      ),
    },
  ];

  const invCols: DataTableColumn<SupplierInvoiceRow>[] = [
    { id: 'num', header: 'Invoice #', accessor: (r) => <span className="font-mono text-xs">{r.invoiceNumber}</span> },
    { id: 'sup', header: 'Supplier', accessor: (r) => r.supplierName || '—' },
    { id: 'amt', header: 'Total (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.totalAmount} className="tabular-nums font-semibold" /> },
    { id: 'paid', header: 'Paid (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.paidAmount || '0.00'} className="tabular-nums" /> },
    { id: 'due', header: 'Due Date', accessor: (r) => <span className="tabular-nums">{formatDate(r.dueDate)}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'PAID' ? 'positive' : 'warning'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) =>
        canManageSuppliers && r.status !== 'PAID' && r.status !== 'CANCELLED' ? (
          <Button
            variant="primary"
            size="sm"
            onClick={() => {
              setPayInvoice(r);
              setPayAmount(r.totalAmount);
            }}
          >
            Pay
          </Button>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const prCols: DataTableColumn<RequisitionRow>[] = [
    { id: 'num', header: 'PR #', accessor: (r) => <span className="font-mono text-xs">{r.prNumber}</span> },
    { id: 'loc', header: 'Location', accessor: (r) => r.locationName || '—' },
    { id: 'lines', header: 'Lines', accessor: (r) => <span className="tabular-nums">{r.lineCount ?? 0}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'APPROVED' ? 'positive' : r.status === 'REJECTED' ? 'danger' : 'warning'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) =>
        canApprovePo && (r.status === 'SUBMITTED' || r.status === 'DRAFT') ? (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="primary" size="sm" onClick={() => approvePrMutation.mutate(r.id)}>
              Approve
            </Button>
            <Button variant="danger" size="sm" onClick={() => rejectPrMutation.mutate(r.id)}>
              Reject
            </Button>
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const sretCols: DataTableColumn<SupplierReturnRow>[] = [
    { id: 'num', header: 'Return #', accessor: (r) => <span className="font-mono text-xs">{r.returnNumber}</span> },
    { id: 'sup', header: 'Supplier', accessor: (r) => r.supplierName || '—' },
    { id: 'prod', header: 'Product / Batch', accessor: (r) => <span className="text-xs">{r.brandName} ({r.batchNumber})</span> },
    { id: 'qty', header: 'Qty', align: 'right', accessor: (r) => <span className="tabular-nums font-mono">{r.qty}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'APPROVED' || r.status === 'CREDITED' ? 'positive' : 'warning'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) =>
        canApprovePo && r.status === 'REQUESTED' ? (
          <Button variant="primary" size="sm" onClick={() => approveSupplierReturnMutation.mutate(r.id)}>
            Approve
          </Button>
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
            Procurement &amp; Supplier Management
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Manage suppliers, purchase requisitions, multi-line purchase orders, goods receipt
            notes, AP invoices &amp; payments, and supplier returns.
          </p>
        </div>
        <Badge variant="info" className="tabular-nums">
          {suppliers.length} Suppliers • {pos.length} POs
        </Badge>
      </div>

      <Tabs
        activeTab={tab}
        onChange={(next) => {
          setTab(next);
          tablePager.reset();
        }}
        items={[
          { id: 'suppliers', label: 'Suppliers', badge: suppliers.length },
          { id: 'requisitions', label: 'Requisitions' },
          { id: 'pos', label: 'Purchase Orders', badge: pos.length },
          { id: 'grns', label: 'GRNs', badge: grns.length },
          { id: 'invoices', label: 'AP Invoices', badge: invoices.length },
          { id: 'returns', label: 'Supplier Returns' },
        ]}
      />

      {tab === 'suppliers' ? (
        <div className={canManageSuppliers ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManageSuppliers ? 'lg:col-span-2' : undefined}>
            {(() => {
              const p = paginateRows(suppliers, tablePager.page, tablePager.limit, tablePager.search, (r) => `${r.code} ${r.name} ${r.supplierType} ${r.status ?? ''}`);
              return (
                <DataTable
                  columns={supplierCols}
                  rows={p.pageRows}
                  getRowId={(r) => r.id}
                  isLoading={suppliersQuery.isLoading}
                  searchValue={tablePager.search}
                  onSearchChange={tablePager.setSearch}
                  searchPlaceholder="Search supplier code, name..."
                  page={tablePager.page}
                  totalPages={p.totalPages}
                  totalItems={p.totalItems}
                  onPageChange={tablePager.setPage}
                  toolbarExtra={
                    <Button variant="outline" size="sm" onClick={() => downloadCsv('suppliers.csv', ['Code', 'Name', 'Type', 'Terms (Days)', 'Status'], suppliers.map((r) => [r.code, r.name, r.supplierType, r.paymentTermsDays ?? '', r.status || 'ACTIVE']))}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                    </Button>
                  }
                  emptyTitle="No suppliers registered yet"
                />
              );
            })()}
          </div>
          {canManageSuppliers ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Register Supplier</CardTitle>
                <CardDescription>Requires procurement:manage.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="sup-code" label="Supplier Code" required>
                  <Input id="sup-code" className="font-mono" value={supCode} onChange={(e) => setSupCode(e.target.value)} />
                </FormField>
                <FormField id="sup-name" label="Supplier Name" required>
                  <Input id="sup-name" value={supName} onChange={(e) => setSupName(e.target.value)} />
                </FormField>
                <FormField id="sup-type" label="Type" required>
                  <Select
                    id="sup-type"
                    value={supType}
                    onChange={(e) => setSupType(e.target.value)}
                    options={[
                      { value: 'MANUFACTURER', label: 'Manufacturer' },
                      { value: 'DISTRIBUTOR', label: 'Distributor' },
                      { value: 'PARTNER_SUPPLIER', label: 'Partner Supplier' },
                    ]}
                  />
                </FormField>
                <Button variant="primary" className="w-full" disabled={!supCode.trim() || !supName.trim()} onClick={() => createSupplierMutation.mutate()} isLoading={createSupplierMutation.isPending}>
                  Add Supplier
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'requisitions' ? (
        <div className={canCreatePo ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canCreatePo ? 'lg:col-span-2' : undefined}>
            {(() => {
              const p = paginateRows(requisitions, tablePager.page, tablePager.limit, tablePager.search, (r) => `${r.prNumber} ${r.locationName ?? ''} ${r.status}`);
              return (
                <DataTable
                  columns={prCols}
                  rows={p.pageRows}
                  getRowId={(r) => r.id}
                  isLoading={requisitionsQuery.isLoading}
                  searchValue={tablePager.search}
                  onSearchChange={tablePager.setSearch}
                  page={tablePager.page}
                  totalPages={p.totalPages}
                  totalItems={p.totalItems}
                  onPageChange={tablePager.setPage}
                  toolbarExtra={
                    <Button variant="outline" size="sm" onClick={() => downloadCsv('purchase-requisitions.csv', ['PR #', 'Location', 'Lines', 'Status'], requisitions.map((r) => [r.prNumber, r.locationName || '', r.lineCount ?? 0, r.status]))}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                    </Button>
                  }
                  emptyTitle="No purchase requisitions yet"
                />
              );
            })()}
          </div>
          {canCreatePo ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader><CardTitle>Create Purchase Requisition</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="pr-loc" label="Location" required>
                  <EntitySelect id="pr-loc" endpoint="/organizations/locations" value={prLocId} onChange={setPrLocId} placeholder="Select location..." />
                </FormField>
                <FormField id="pr-prod" label="Product" required>
                  <EntitySelect id="pr-prod" endpoint="/catalog/products" serverSearch value={prProdId} onChange={setPrProdId} placeholder="Select product..." />
                </FormField>
                <FormField id="pr-qty" label="Requested Qty" required>
                  <Input id="pr-qty" className="tabular-nums" value={prQty} onChange={(e) => setPrQty(e.target.value)} />
                </FormField>
                <FormField id="pr-notes" label="Notes">
                  <Input id="pr-notes" value={prNotes} onChange={(e) => setPrNotes(e.target.value)} />
                </FormField>
                <Button variant="primary" className="w-full" disabled={!prLocId || !prProdId || !prQty} onClick={() => createRequisitionMutation.mutate()} isLoading={createRequisitionMutation.isPending}>
                  Submit Requisition
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'pos' ? (
        <div className={canCreatePo ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canCreatePo ? 'lg:col-span-2' : undefined}>
            {(() => {
              const p = paginateRows(pos, tablePager.page, tablePager.limit, tablePager.search, (r) => `${r.poNumber} ${r.supplierName ?? ''} ${r.status}`);
              return (
                <DataTable
                  columns={poCols}
                  rows={p.pageRows}
                  getRowId={(r) => r.id}
                  isLoading={posQuery.isLoading}
                  searchValue={tablePager.search}
                  onSearchChange={tablePager.setSearch}
                  searchPlaceholder="Search PO #, supplier, status..."
                  page={tablePager.page}
                  totalPages={p.totalPages}
                  totalItems={p.totalItems}
                  onPageChange={tablePager.setPage}
                  toolbarExtra={
                    <Button variant="outline" size="sm" onClick={() => downloadCsv('purchase-orders.csv', ['PO #', 'Supplier', 'Ownership', 'Status', 'Total (BDT)'], pos.map((r) => [r.poNumber, r.supplierName || '', r.ownershipType, r.status, r.totalAmount]))}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                    </Button>
                  }
                  emptyTitle="No purchase orders yet"
                />
              );
            })()}
          </div>
          {canCreatePo ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Create Purchase Order (Multi-Line)</CardTitle>
                <CardDescription>Requires procurement:po:create.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="po-sup" label="Supplier" required>
                  <EntitySelect id="po-sup" endpoint="/procurement/suppliers" value={poSupplierId} onChange={setPoSupplierId} placeholder="Select supplier..." />
                </FormField>
                <FormField id="po-dest" label="Destination Location" required>
                  <EntitySelect id="po-dest" endpoint="/organizations/locations" value={poDestLocId} onChange={setPoDestLocId} placeholder="Select location..." />
                </FormField>
                <FormField id="po-owner" label="Owner Organization" required>
                  <EntitySelect id="po-owner" endpoint="/organizations" value={poOwnerOrgId} onChange={setPoOwnerOrgId} placeholder="Select organization..." />
                </FormField>
                <div className="space-y-2 border-t border-[var(--border-subtle)] pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-secondary)]">PO Lines ({poLines.length})</span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPoLines((prev) => [...prev, { productId: '', orderedQty: '', unitCost: '' }])}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Line
                    </Button>
                  </div>
                  {poLines.map((line, idx) => (
                    <div key={idx} className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5">
                      <div className="flex items-center gap-1.5">
                        <EntitySelect
                          aria-label={`Line ${idx + 1} product`}
                          endpoint="/catalog/products"
                          serverSearch
                          placeholder="Select product..."
                          value={line.productId}
                          onChange={(val) =>
                            setPoLines((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, productId: val } : row)),
                            )
                          }
                        />
                        {poLines.length > 1 ? (
                          <Button variant="outline" size="sm" aria-label="Remove line" onClick={() => setPoLines((prev) => prev.filter((_, i) => i !== idx))}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        ) : null}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          aria-label={`Line ${idx + 1} qty`}
                          className="tabular-nums"
                          placeholder="Qty"
                          value={line.orderedQty}
                          onChange={(e) =>
                            setPoLines((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, orderedQty: e.target.value } : row)),
                            )
                          }
                        />
                        <Input
                          aria-label={`Line ${idx + 1} unit cost`}
                          className="tabular-nums"
                          placeholder="Unit Cost"
                          value={line.unitCost}
                          onChange={(e) =>
                            setPoLines((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, unitCost: e.target.value } : row)),
                            )
                          }
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!poSupplierId || !poDestLocId || !poOwnerOrgId || !poLines.some((l) => l.productId && l.orderedQty && l.unitCost)}
                  onClick={() => createPoMutation.mutate()}
                  isLoading={createPoMutation.isPending}
                >
                  Create Purchase Order
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'grns' ? (
        <div className={canReceive ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canReceive ? 'lg:col-span-2' : undefined}>
            {(() => {
              const p = paginateRows(grns, tablePager.page, tablePager.limit, tablePager.search, (r) => `${r.grnNumber} ${r.poNumber ?? ''} ${r.supplierName ?? ''}`);
              return (
                <DataTable
                  columns={grnCols}
                  rows={p.pageRows}
                  getRowId={(r) => r.id}
                  isLoading={grnsQuery.isLoading}
                  searchValue={tablePager.search}
                  onSearchChange={tablePager.setSearch}
                  page={tablePager.page}
                  totalPages={p.totalPages}
                  totalItems={p.totalItems}
                  onPageChange={tablePager.setPage}
                  toolbarExtra={
                    <Button variant="outline" size="sm" onClick={() => downloadCsv('grns.csv', ['GRN #', 'PO #', 'Supplier', 'Status', 'Received'], grns.map((r) => [r.grnNumber, r.poNumber || '', r.supplierName || '', r.status, r.receivedAt]))}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                    </Button>
                  }
                  emptyTitle="No goods receipt notes recorded yet"
                />
              );
            })()}
          </div>
          {canReceive ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader><CardTitle>Receive Goods (GRN)</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="grn-po" label="Approved Purchase Order" required>
                  <EntitySelect<PurchaseOrderRow>
                    id="grn-po"
                    endpoint="/procurement/purchase-orders"
                    value={grnPoId}
                    onChange={setGrnPoId}
                    placeholder="Select PO..."
                    mapItem={(po) => ({ value: po.id, label: po.poNumber, sublabel: [po.supplierName, po.status].filter(Boolean).join(' · ') })}
                  />
                </FormField>
                <FormField id="grn-poline" label="PO Line UUID" required>
                  <Input id="grn-poline" className="font-mono" value={grnPoLineId} onChange={(e) => setGrnPoLineId(e.target.value)} />
                </FormField>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id="grn-batch" label="Batch #" required>
                    <Input id="grn-batch" className="font-mono" value={grnBatchNum} onChange={(e) => setGrnBatchNum(e.target.value)} />
                  </FormField>
                  <FormField id="grn-exp" label="Expiry Date" required>
                    <Input id="grn-exp" type="date" value={grnExpiry} onChange={(e) => setGrnExpiry(e.target.value)} />
                  </FormField>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <FormField id="grn-rec" label="Received" required>
                    <Input id="grn-rec" className="tabular-nums" value={grnReceivedQty} onChange={(e) => setGrnReceivedQty(e.target.value)} />
                  </FormField>
                  <FormField id="grn-acc" label="Accepted" required>
                    <Input id="grn-acc" className="tabular-nums" value={grnAcceptedQty} onChange={(e) => setGrnAcceptedQty(e.target.value)} />
                  </FormField>
                  <FormField id="grn-rej" label="Rejected">
                    <Input id="grn-rej" className="tabular-nums" value={grnRejectedQty} onChange={(e) => setGrnRejectedQty(e.target.value)} />
                  </FormField>
                </div>
                <FormField id="grn-qc" label="Quality Status" required>
                  <Select
                    id="grn-qc"
                    value={grnQuality}
                    onChange={(e) => setGrnQuality(e.target.value as 'PASSED' | 'QUARANTINE' | 'FAILED')}
                    options={[
                      { value: 'PASSED', label: 'Passed' },
                      { value: 'QUARANTINE', label: 'Quarantine' },
                      { value: 'FAILED', label: 'Failed' },
                    ]}
                  />
                </FormField>
                <Button variant="primary" className="w-full" disabled={!grnPoId || !grnPoLineId || !grnBatchNum || !grnExpiry || !grnReceivedQty || !grnAcceptedQty} onClick={() => createGrnMutation.mutate()} isLoading={createGrnMutation.isPending}>
                  Post GRN
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'invoices' ? (
        <div className={canManageSuppliers ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManageSuppliers ? 'lg:col-span-2' : undefined}>
            {(() => {
              const p = paginateRows(invoices, tablePager.page, tablePager.limit, tablePager.search, (r) => `${r.invoiceNumber} ${r.supplierName ?? ''} ${r.status}`);
              return (
                <DataTable
                  columns={invCols}
                  rows={p.pageRows}
                  getRowId={(r) => r.id}
                  isLoading={invoicesQuery.isLoading}
                  searchValue={tablePager.search}
                  onSearchChange={tablePager.setSearch}
                  page={tablePager.page}
                  totalPages={p.totalPages}
                  totalItems={p.totalItems}
                  onPageChange={tablePager.setPage}
                  toolbarExtra={
                    <Button variant="outline" size="sm" onClick={() => downloadCsv('supplier-invoices.csv', ['Invoice #', 'Supplier', 'Total (BDT)', 'Paid (BDT)', 'Due Date', 'Status'], invoices.map((r) => [r.invoiceNumber, r.supplierName || '', r.totalAmount, r.paidAmount || '0.00', r.dueDate, r.status]))}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                    </Button>
                  }
                  emptyTitle="No supplier invoices recorded yet"
                />
              );
            })()}
          </div>
          {canManageSuppliers ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader><CardTitle>Record Supplier Invoice</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="inv-sup" label="Supplier" required>
                  <EntitySelect id="inv-sup" endpoint="/procurement/suppliers" value={invSupplierId} onChange={setInvSupplierId} placeholder="Select supplier..." />
                </FormField>
                <FormField id="inv-po" label="Purchase Order" required>
                  <EntitySelect<PurchaseOrderRow>
                    id="inv-po"
                    endpoint="/procurement/purchase-orders"
                    value={invPoId}
                    onChange={setInvPoId}
                    placeholder="Select PO..."
                    mapItem={(po) => ({ value: po.id, label: po.poNumber, sublabel: po.supplierName })}
                  />
                </FormField>
                <FormField id="inv-num" label="Invoice #" required>
                  <Input id="inv-num" className="font-mono" value={invNumber} onChange={(e) => setInvNumber(e.target.value)} />
                </FormField>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id="inv-amt" label="Total (BDT)" required>
                    <Input id="inv-amt" className="tabular-nums" value={invAmount} onChange={(e) => setInvAmount(e.target.value)} />
                  </FormField>
                  <FormField id="inv-due" label="Due Date" required>
                    <Input id="inv-due" type="date" value={invDueDate} onChange={(e) => setInvDueDate(e.target.value)} />
                  </FormField>
                </div>
                <Button variant="primary" className="w-full" disabled={!invSupplierId || !invPoId || !invNumber || !invAmount || !invDueDate} onClick={() => createInvoiceMutation.mutate()} isLoading={createInvoiceMutation.isPending}>
                  Record Invoice
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'returns' ? (
        <div className={canManageSuppliers ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManageSuppliers ? 'lg:col-span-2' : undefined}>
            {(() => {
              const p = paginateRows(supplierReturns, tablePager.page, tablePager.limit, tablePager.search, (r) => `${r.returnNumber} ${r.supplierName ?? ''} ${r.brandName ?? ''} ${r.status}`);
              return (
                <DataTable
                  columns={sretCols}
                  rows={p.pageRows}
                  getRowId={(r) => r.id}
                  isLoading={supplierReturnsQuery.isLoading}
                  searchValue={tablePager.search}
                  onSearchChange={tablePager.setSearch}
                  page={tablePager.page}
                  totalPages={p.totalPages}
                  totalItems={p.totalItems}
                  onPageChange={tablePager.setPage}
                  toolbarExtra={
                    <Button variant="outline" size="sm" onClick={() => downloadCsv('supplier-returns.csv', ['Return #', 'Supplier', 'Product', 'Batch', 'Qty', 'Status'], supplierReturns.map((r) => [r.returnNumber, r.supplierName || '', r.brandName || '', r.batchNumber || '', r.qty, r.status]))}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                    </Button>
                  }
                  emptyTitle="No supplier returns yet"
                />
              );
            })()}
          </div>
          {canManageSuppliers ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader><CardTitle>Create Supplier Return</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="sr-sup" label="Supplier" required>
                  <EntitySelect id="sr-sup" endpoint="/procurement/suppliers" value={sretSupplierId} onChange={setSretSupplierId} placeholder="Select supplier..." />
                </FormField>
                <FormField id="sr-loc" label="Location" required>
                  <EntitySelect id="sr-loc" endpoint="/organizations/locations" value={sretLocId} onChange={setSretLocId} placeholder="Select location..." />
                </FormField>
                <FormField id="sr-prod" label="Product" required>
                  <EntitySelect id="sr-prod" endpoint="/catalog/products" serverSearch value={sretProdId} onChange={setSretProdId} placeholder="Select product..." />
                </FormField>
                <FormField id="sr-batch" label="Batch" required>
                  <EntitySelect<{ id: string; batchNumber: string; brandName?: string }>
                    id="sr-batch"
                    endpoint="/inventory/batches"
                    value={sretBatchId}
                    onChange={setSretBatchId}
                    placeholder="Select batch..."
                    mapItem={(b) => ({ value: b.id, label: b.batchNumber, sublabel: b.brandName })}
                  />
                </FormField>
                <FormField id="sr-qty" label="Return Qty" required>
                  <Input id="sr-qty" className="tabular-nums" value={sretQty} onChange={(e) => setSretQty(e.target.value)} />
                </FormField>
                <FormField id="sr-rsn" label="Reason" required>
                  <Input id="sr-rsn" value={sretReason} onChange={(e) => setSretReason(e.target.value)} />
                </FormField>
                <Button variant="primary" className="w-full" disabled={!sretSupplierId || !sretLocId || !sretProdId || !sretBatchId || !sretQty || !sretReason} onClick={() => createSupplierReturnMutation.mutate()} isLoading={createSupplierReturnMutation.isPending}>
                  Submit Supplier Return
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      <Dialog open={Boolean(detailPoId)} onClose={() => setDetailPoId(null)} title={`PO Lines — ${poDetailQuery.data?.data?.poNumber ?? ''}`} className="max-w-2xl">
        <div className="space-y-2 text-xs">
          {(poDetailQuery.data?.data?.lines ?? []).map((ln) => (
            <div key={ln.id} className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2">
              <div>
                <p className="font-semibold text-[var(--text-primary)]">{ln.brandName || ln.sku}</p>
                <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                  Line ID: {ln.id} • Ordered: {ln.orderedQty} • Received: {ln.receivedQty}
                </p>
              </div>
              <MoneyDisplay amount={ln.lineTotal} className="tabular-nums font-semibold" />
            </div>
          ))}
        </div>
      </Dialog>

      <Dialog open={Boolean(detailGrnId)} onClose={() => setDetailGrnId(null)} title={`GRN Lines — ${grnDetailQuery.data?.data?.grnNumber ?? ''}`} className="max-w-2xl">
        <div className="space-y-2 text-xs">
          {(grnDetailQuery.data?.data?.lines ?? []).map((ln) => (
            <div key={ln.id} className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2">
              <div>
                <p className="font-semibold text-[var(--text-primary)]">{ln.brandName} — Batch {ln.batchNumber}</p>
                <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                  Rec: {ln.receivedQty} • Acc: {ln.acceptedQty} • Rej: {ln.rejectedQty}
                </p>
              </div>
              <Badge variant={ln.qualityStatus === 'PASSED' ? 'positive' : 'danger'}>{ln.qualityStatus}</Badge>
            </div>
          ))}
        </div>
      </Dialog>

      <Dialog
        open={Boolean(payInvoice)}
        onClose={() => setPayInvoice(null)}
        title={`Record Payment — ${payInvoice?.invoiceNumber ?? ''}`}
        description="Updates paid amount and emits SupplierInvoicePaid outbox event."
        footer={
          <>
            <Button variant="outline" onClick={() => setPayInvoice(null)}>Cancel</Button>
            <Button variant="primary" disabled={!payAmount.trim()} onClick={() => payInvoiceMutation.mutate()} isLoading={payInvoiceMutation.isPending}>
              Record Payment
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="pay-amt" label="Payment Amount (BDT)" required>
            <Input id="pay-amt" className="tabular-nums" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
          </FormField>
          <FormField id="pay-ref" label="Payment Reference">
            <Input id="pay-ref" className="font-mono" value={payReference} onChange={(e) => setPayReference(e.target.value)} placeholder="BANK-TXN-001" />
          </FormField>
        </div>
      </Dialog>

      <Dialog
        open={Boolean(editSupplier)}
        onClose={() => setEditSupplier(null)}
        title={`Edit Supplier — ${editSupplier?.code ?? ''}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditSupplier(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => updateSupplierMutation.mutate()} isLoading={updateSupplierMutation.isPending}>Save Changes</Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="es-name" label="Supplier Name" required>
            <Input id="es-name" value={editSupName} onChange={(e) => setEditSupName(e.target.value)} />
          </FormField>
          <FormField id="es-type" label="Type" required>
            <Select
              id="es-type"
              value={editSupType}
              onChange={(e) => setEditSupType(e.target.value)}
              options={[
                { value: 'MANUFACTURER', label: 'Manufacturer' },
                { value: 'DISTRIBUTOR', label: 'Distributor' },
                { value: 'PARTNER_SUPPLIER', label: 'Partner Supplier' },
              ]}
            />
          </FormField>
          <FormField id="es-terms" label="Payment Terms (Days)">
            <Input id="es-terms" type="number" min={0} value={editSupTerms} onChange={(e) => setEditSupTerms(e.target.value)} />
          </FormField>
          <FormField id="es-status" label="Status" required>
            <Select
              id="es-status"
              value={editSupStatus}
              onChange={(e) => setEditSupStatus(e.target.value)}
              options={[
                { value: 'ACTIVE', label: 'Active' },
                { value: 'INACTIVE', label: 'Inactive' },
                { value: 'BLACKLISTED', label: 'Blacklisted' },
              ]}
            />
          </FormField>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deactivateSupplierId)}
        onClose={() => setDeactivateSupplierId(null)}
        title="Deactivate Supplier?"
        description="Deactivating marks the supplier INACTIVE. Blocked if active purchase orders exist."
        confirmLabel="Deactivate Supplier"
        destructive
        isSubmitting={deactivateSupplierMutation.isPending}
        onConfirm={() => { if (deactivateSupplierId) deactivateSupplierMutation.mutate(deactivateSupplierId); }}
      />

      <Dialog
        open={Boolean(editPo)}
        onClose={() => setEditPo(null)}
        title={`Edit Purchase Order — ${editPo?.poNumber ?? ''}`}
        footer={
          <>
            <Button variant="outline" onClick={() => setEditPo(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => updatePoMutation.mutate()} isLoading={updatePoMutation.isPending}>Save Changes</Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="epo-own" label="Ownership Type" required>
            <Select
              id="epo-own"
              value={editPoOwnership}
              onChange={(e) => setEditPoOwnership(e.target.value)}
              options={[
                { value: 'COMPANY_OWNED', label: 'Company Owned' },
                { value: 'PARTNER_CONSIGNMENT', label: 'Partner Consignment' },
              ]}
            />
          </FormField>
          <FormField id="epo-date" label="Expected Delivery Date">
            <Input id="epo-date" type="date" value={editPoExpectedDate} onChange={(e) => setEditPoExpectedDate(e.target.value)} />
          </FormField>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(cancelPoId)}
        onClose={() => setCancelPoId(null)}
        title="Cancel Purchase Order?"
        description="Cancelling transitions the PO to CANCELLED. Blocked if any goods receipt notes exist."
        confirmLabel="Cancel PO"
        destructive
        isSubmitting={cancelPoMutation.isPending}
        onConfirm={() => { if (cancelPoId) cancelPoMutation.mutate(cancelPoId); }}
      />

      <ConfirmationDialog
        open={Boolean(rejectPoId)}
        onClose={() => setRejectPoId(null)}
        title="Reject Purchase Order?"
        description="Rejecting cancels the pending PO and logs an audit entry."
        confirmLabel="Reject PO"
        destructive
        requireReason
        reasonLabel="Rejection reason"
        isSubmitting={rejectPoMutation.isPending}
        onConfirm={(reason) => { if (rejectPoId) rejectPoMutation.mutate({ poId: rejectPoId, reason }); }}
      />
    </div>
  );
}

export default function ErpProcurementPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          anyOf: [
            CAPABILITIES.PROCUREMENT_READ,
            CAPABILITIES.PROCUREMENT_PO_CREATE,
            CAPABILITIES.PROCUREMENT_RECEIVE,
          ],
        },
        allowedScopes: ['ORGANIZATION', 'LOCATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="procurement:read OR procurement:po:create OR procurement:receive"
    >
      <ErpProcurementContent />
    </RouteGuard>
  );
}
