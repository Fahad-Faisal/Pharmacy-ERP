'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Download, Pencil, PowerOff, X } from 'lucide-react';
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
import { MoneyDisplay } from '@/components/data-display/money-display';
import { apiRequest } from '@/lib/api/client';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys } from '@/lib/query/query-client';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';
import { formatDateTime } from '@/lib/formatting/date';

interface PriceHistoryRow {
  id: string;
  productBrandName?: string;
  productSku?: string;
  priceListCode?: string;
  mrpAmount: string;
  sellingPrice: string;
  status: string;
  effectiveFrom?: string;
  createdAt?: string;
}

interface PriceListRow {
  id: string;
  code: string;
  name: string;
  priceListType: string;
  currency: string;
  isDefault: boolean;
  isActive: boolean;
}

interface PromotionRow {
  id: string;
  code: string;
  name: string;
  discountType: string;
  discountValue: string;
  minOrderAmount: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
}

interface PartnerRuleRow {
  id: string;
  partnerOrganizationId: string;
  partnerOrganizationName?: string | null;
  productName?: string | null;
  ruleType: string;
  valueNumeric: string;
  isActive: boolean;
}

function ErpPricingContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('queue');
  const [revStatusFilter, setRevStatusFilter] = React.useState('PENDING_APPROVAL');

  // Price revision submit & history
  const [historyProductId, setHistoryProductId] = React.useState('');
  const [priceListId, setPriceListId] = React.useState('');
  const [productId, setProductId] = React.useState('');
  const [mrpAmount, setMrpAmount] = React.useState('');
  const [sellingPrice, setSellingPrice] = React.useState('');
  const [rejectTarget, setRejectTarget] = React.useState<PriceHistoryRow | null>(null);

  // Create Price List
  const [plCode, setPlCode] = React.useState('');
  const [plName, setPlName] = React.useState('');
  const [plType, setPlType] = React.useState('RETAIL_STANDARD');

  // Create Promotion
  const [pmCode, setPmCode] = React.useState('');
  const [pmName, setPmName] = React.useState('');
  const [pmType, setPmType] = React.useState('PERCENTAGE');
  const [pmVal, setPmVal] = React.useState('10.00');
  const [pmStarts, setPmStarts] = React.useState('');
  const [pmEnds, setPmEnds] = React.useState('');

  // Create Partner Rule
  const [prPartnerOrgId, setPrPartnerOrgId] = React.useState('');
  const [prProdId, setPrProdId] = React.useState('');
  const [prRuleType, setPrRuleType] = React.useState('MAX_DISCOUNT_PCT');
  const [prValue, setPrValue] = React.useState('10.0000');

  // Edit / Deactivate modals
  const [editList, setEditList] = React.useState<PriceListRow | null>(null);
  const [editListName, setEditListName] = React.useState('');
  const [editListDefault, setEditListDefault] = React.useState(false);

  const [editPromo, setEditPromo] = React.useState<PromotionRow | null>(null);
  const [editPromoName, setEditPromoName] = React.useState('');
  const [editPromoVal, setEditPromoVal] = React.useState('');

  const [editRule, setEditRule] = React.useState<PartnerRuleRow | null>(null);
  const [editRuleVal, setEditRuleVal] = React.useState('');

  const [deactivateTarget, setDeactivateTarget] = React.useState<{
    kind: 'price-list' | 'promotion' | 'partner-rule';
    id: string;
    label: string;
  } | null>(null);

  const pendingRevisionsQuery = useQuery({
    queryKey: ['pricing', 'revisions', revStatusFilter] as const,
    queryFn: () =>
      apiRequest<PriceHistoryRow[]>('/pricing/revisions', {
        query: { status: revStatusFilter || undefined },
        scope: activeScope,
      }),
    enabled: tab === 'queue',
  });

  const historyQuery = useQuery({
    queryKey: queryKeys.pricing.history(historyProductId),
    queryFn: () =>
      apiRequest<PriceHistoryRow[]>(`/pricing/products/${historyProductId}/history`, {
        scope: activeScope,
      }),
    enabled: Boolean(historyProductId.trim()),
  });

  const priceListsQuery = useQuery({
    queryKey: ['pricing', 'price-lists'] as const,
    queryFn: () => apiRequest<PriceListRow[]>('/pricing/price-lists', { scope: activeScope }),
    enabled: tab === 'lists',
  });

  const promotionsQuery = useQuery({
    queryKey: ['pricing', 'promotions'] as const,
    queryFn: () => apiRequest<PromotionRow[]>('/pricing/promotions', { scope: activeScope }),
    enabled: tab === 'promotions',
  });

  const rulesQuery = useQuery({
    queryKey: ['pricing', 'partner-rules'] as const,
    queryFn: () => apiRequest<PartnerRuleRow[]>('/pricing/partner-rules', { scope: activeScope }),
    enabled: tab === 'rules',
  });

  const invalidatePricing = () => {
    void queryClient.invalidateQueries({ queryKey: ['pricing'] });
  };

  const submitPriceMutation = useMutation({
    mutationFn: () =>
      apiRequest('/pricing/prices', {
        method: 'POST',
        body: {
          priceListId: priceListId.trim(),
          productId: productId.trim(),
          mrpAmount: mrpAmount.trim(),
          sellingPrice: sellingPrice.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setMrpAmount('');
      setSellingPrice('');
      invalidatePricing();
      toast({ variant: 'success', title: 'Price revision submitted for approval' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Submission failed', description: e instanceof Error ? e.message : '' }),
  });

  const approvePriceMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/pricing/prices/${id}/approve`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      invalidatePricing();
      toast({ variant: 'success', title: 'Price revision approved' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Approval failed', description: e instanceof Error ? e.message : '' }),
  });

  const rejectPriceMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiRequest(`/pricing/revisions/${id}/reject`, {
        method: 'POST',
        body: { reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRejectTarget(null);
      invalidatePricing();
      toast({ variant: 'success', title: 'Price revision rejected' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Rejection failed', description: e instanceof Error ? e.message : '' }),
  });

  const createListMutation = useMutation({
    mutationFn: () =>
      apiRequest('/pricing/price-lists', {
        method: 'POST',
        body: { code: plCode.trim(), name: plName.trim(), priceListType: plType },
        scope: activeScope,
      }),
    onSuccess: () => {
      setPlCode('');
      setPlName('');
      invalidatePricing();
      toast({ variant: 'success', title: 'Price list created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create failed', description: e instanceof Error ? e.message : '' }),
  });

  const createPromoMutation = useMutation({
    mutationFn: () =>
      apiRequest('/pricing/promotions', {
        method: 'POST',
        body: {
          code: pmCode.trim(),
          name: pmName.trim(),
          discountType: pmType,
          discountValue: pmVal.trim(),
          startsAt: new Date(pmStarts).toISOString(),
          endsAt: new Date(pmEnds).toISOString(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setPmCode('');
      setPmName('');
      invalidatePricing();
      toast({ variant: 'success', title: 'Promotion created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create failed', description: e instanceof Error ? e.message : '' }),
  });

  const createRuleMutation = useMutation({
    mutationFn: () =>
      apiRequest('/pricing/partner-rules', {
        method: 'POST',
        body: {
          partnerOrganizationId: prPartnerOrgId,
          productId: prProdId || undefined,
          ruleType: prRuleType,
          valueNumeric: prValue.trim(),
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setPrPartnerOrgId('');
      setPrProdId('');
      invalidatePricing();
      toast({ variant: 'success', title: 'Partner pricing guardrail created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Create failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateListMutation = useMutation({
    mutationFn: () => {
      if (!editList) throw new Error('No price list selected');
      return apiRequest(`/pricing/price-lists/${editList.id}`, {
        method: 'PATCH',
        body: { name: editListName.trim() || undefined, isDefault: editListDefault },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditList(null);
      invalidatePricing();
      toast({ variant: 'success', title: 'Price list updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const updatePromoMutation = useMutation({
    mutationFn: () => {
      if (!editPromo) throw new Error('No promotion selected');
      return apiRequest(`/pricing/promotions/${editPromo.id}`, {
        method: 'PATCH',
        body: {
          name: editPromoName.trim() || undefined,
          discountValue: editPromoVal.trim() || undefined,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditPromo(null);
      invalidatePricing();
      toast({ variant: 'success', title: 'Promotion updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateRuleMutation = useMutation({
    mutationFn: () => {
      if (!editRule) throw new Error('No rule selected');
      return apiRequest(`/pricing/partner-rules/${editRule.id}`, {
        method: 'PATCH',
        body: { valueNumeric: editRuleVal.trim() || undefined },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditRule(null);
      invalidatePricing();
      toast({ variant: 'success', title: 'Partner pricing rule updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateMutation = useMutation({
    mutationFn: (t: { kind: 'price-list' | 'promotion' | 'partner-rule'; id: string }) => {
      const map = {
        'price-list': `/pricing/price-lists/${t.id}`,
        promotion: `/pricing/promotions/${t.id}`,
        'partner-rule': `/pricing/partner-rules/${t.id}`,
      };
      return apiRequest(map[t.kind], { method: 'DELETE', scope: activeScope });
    },
    onSuccess: () => {
      setDeactivateTarget(null);
      invalidatePricing();
      toast({ variant: 'success', title: 'Pricing record deactivated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Deactivation failed', description: e instanceof Error ? e.message : '' }),
  });

  const pendingRevisions = Array.isArray(pendingRevisionsQuery.data?.data)
    ? pendingRevisionsQuery.data.data
    : [];
  const rows = Array.isArray(historyQuery.data?.data) ? historyQuery.data.data : [];
  const priceLists = Array.isArray(priceListsQuery.data?.data) ? priceListsQuery.data.data : [];
  const promotions = Array.isArray(promotionsQuery.data?.data) ? promotionsQuery.data.data : [];
  const partnerRules = Array.isArray(rulesQuery.data?.data) ? rulesQuery.data.data : [];

  const canManage = hasPermission(CAPABILITIES.PRICING_MANAGE);
  const canApprove = hasPermission(CAPABILITIES.PRICING_APPROVE);

  const pendingCols: DataTableColumn<PriceHistoryRow>[] = [
    {
      id: 'prod',
      header: 'Product',
      accessor: (r) => (
        <div>
          <div className="font-semibold text-[var(--text-primary)]">{r.productBrandName || r.id.slice(0, 8)}</div>
          <div className="font-mono text-[11px] text-[var(--text-secondary)]">{r.productSku || r.priceListCode}</div>
        </div>
      ),
    },
    { id: 'mrp', header: 'MRP', align: 'right', accessor: (r) => <MoneyDisplay amount={r.mrpAmount} /> },
    { id: 'sell', header: 'Proposed Selling', align: 'right', accessor: (r) => <MoneyDisplay amount={r.sellingPrice} className="font-semibold" /> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant="warning">{r.status}</Badge> },
    ...(canApprove
      ? [
          {
            id: 'act',
            header: 'Decision',
            accessor: (r: PriceHistoryRow) => (
              <div className="flex items-center gap-1.5">
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={approvePriceMutation.isPending}
                  onClick={() => approvePriceMutation.mutate(r.id)}
                >
                  <Check className="h-3.5 w-3.5" /> Approve
                </Button>
                <Button variant="danger" size="sm" onClick={() => setRejectTarget(r)}>
                  <X className="h-3.5 w-3.5" /> Reject
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  const listCols: DataTableColumn<PriceListRow>[] = [
    { id: 'code', header: 'Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Name', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'type', header: 'Type', accessor: (r) => <Badge variant="neutral">{r.priceListType}</Badge> },
    { id: 'def', header: 'Default', accessor: (r) => (r.isDefault ? <Badge variant="brand">DEFAULT</Badge> : '—') },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'negative'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
    ...(canManage
      ? [
          {
            id: 'act',
            header: 'Actions',
            accessor: (r: PriceListRow) => (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => { setEditList(r); setEditListName(r.name); setEditListDefault(r.isDefault); }}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                {r.isActive && !r.isDefault ? (
                  <Button variant="ghost" size="sm" onClick={() => setDeactivateTarget({ kind: 'price-list', id: r.id, label: r.name })}>
                    <PowerOff className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]
      : []),
  ];

  const promoCols: DataTableColumn<PromotionRow>[] = [
    { id: 'code', header: 'Promo Code', accessor: (r) => <span className="font-mono text-xs">{r.code}</span> },
    { id: 'name', header: 'Name', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.name}</span> },
    { id: 'val', header: 'Discount', accessor: (r) => <span className="tabular-nums">{r.discountType === 'PERCENTAGE' ? `${r.discountValue}%` : <MoneyDisplay amount={r.discountValue} />}</span> },
    { id: 'window', header: 'Valid Window', accessor: (r) => <span className="text-xs">{formatDateTime(r.startsAt)} → {formatDateTime(r.endsAt)}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'negative'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
    ...(canManage
      ? [
          {
            id: 'act',
            header: 'Actions',
            accessor: (r: PromotionRow) => (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => { setEditPromo(r); setEditPromoName(r.name); setEditPromoVal(String(r.discountValue)); }}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                {r.isActive ? (
                  <Button variant="ghost" size="sm" onClick={() => setDeactivateTarget({ kind: 'promotion', id: r.id, label: r.code })}>
                    <PowerOff className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]
      : []),
  ];

  const ruleCols: DataTableColumn<PartnerRuleRow>[] = [
    { id: 'org', header: 'Partner Org', accessor: (r) => r.partnerOrganizationName || <span className="font-mono text-xs">{r.partnerOrganizationId.slice(0, 8)}</span> },
    { id: 'type', header: 'Rule Type', accessor: (r) => <Badge variant="brand">{r.ruleType}</Badge> },
    { id: 'val', header: 'Value', align: 'right', accessor: (r) => <span className="tabular-nums font-mono">{r.valueNumeric}</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'negative'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
    ...(canManage
      ? [
          {
            id: 'act',
            header: 'Actions',
            accessor: (r: PartnerRuleRow) => (
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="sm" onClick={() => { setEditRule(r); setEditRuleVal(String(r.valueNumeric)); }}>
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                {r.isActive ? (
                  <Button variant="ghost" size="sm" onClick={() => setDeactivateTarget({ kind: 'partner-rule', id: r.id, label: r.ruleType })}>
                    <PowerOff className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  </Button>
                ) : null}
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Centralized Pricing &amp; Approvals
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            All retail BDT prices, approval queues, price lists, promotions, and partner pricing guardrails are centrally governed.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="brand" className="tabular-nums">
            {pendingRevisions.length} Revisions
          </Badge>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              if (tab === 'queue') {
                downloadCsv(
                  'caregrid-price-revisions.csv',
                  ['Product', 'SKU', 'Price List', 'MRP (BDT)', 'Selling Price (BDT)', 'Status'],
                  pendingRevisions.map((r) => [
                    r.productBrandName ?? '',
                    r.productSku ?? '',
                    r.priceListCode ?? '',
                    r.mrpAmount,
                    r.sellingPrice,
                    r.status,
                  ]),
                );
              } else if (tab === 'lists') {
                downloadCsv(
                  'caregrid-price-lists.csv',
                  ['Code', 'Name', 'Type', 'Default', 'Active'],
                  priceLists.map((l) => [l.code, l.name, l.priceListType, l.isDefault, l.isActive]),
                );
              } else if (tab === 'promotions') {
                downloadCsv(
                  'caregrid-promotions.csv',
                  ['Code', 'Name', 'Type', 'Value', 'Starts', 'Ends', 'Active'],
                  promotions.map((p) => [p.code, p.name, p.discountType, p.discountValue, p.startsAt, p.endsAt, p.isActive]),
                );
              } else {
                downloadCsv(
                  'caregrid-partner-pricing-rules.csv',
                  ['Partner Org', 'Rule Type', 'Value', 'Active'],
                  partnerRules.map((r) => [r.partnerOrganizationName ?? r.partnerOrganizationId, r.ruleType, r.valueNumeric, r.isActive]),
                );
              }
            }}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export CSV
          </Button>
        </div>
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'queue', label: 'Approval Queue', badge: pendingRevisions.length },
          { id: 'prices', label: 'Price History & Submit' },
          { id: 'lists', label: 'Price Lists' },
          { id: 'promotions', label: 'Promotions' },
          { id: 'rules', label: 'Partner Guardrails' },
        ]}
      />

      {tab === 'queue' ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Select
              aria-label="Filter revisions by status"
              value={revStatusFilter}
              onChange={(e) => setRevStatusFilter(e.target.value)}
              options={[
                { value: 'PENDING_APPROVAL', label: 'Pending Approval' },
                { value: 'APPROVED', label: 'Approved' },
                { value: 'REJECTED', label: 'Rejected' },
                { value: '', label: 'All Statuses' },
              ]}
              className="w-52"
            />
          </div>
          <DataTable
            columns={pendingCols}
            rows={pendingRevisions}
            getRowId={(r) => r.id}
            isLoading={pendingRevisionsQuery.isLoading}
            emptyTitle="No price revisions matched"
            emptyDescription="Switch the status filter or submit a new price proposal."
          />
        </div>
      ) : null}

      {tab === 'prices' ? (
        <div className={canManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <Card className={canManage ? 'lg:col-span-2' : undefined}>
            <CardHeader>
              <CardTitle>Inspect Product Price History</CardTitle>
              <CardDescription>Select a medicine to inspect its immutable BDT price timeline.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <EntitySelect
                endpoint="/catalog/products"
                serverSearch
                value={historyProductId}
                onChange={setHistoryProductId}
                placeholder="Search medicine to view price history…"
              />
              {rows.length > 0 ? (
                <div className="divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs">
                  {rows.map((r) => (
                    <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[var(--text-primary)]">{r.id.slice(0, 8)}</span>
                        <Badge variant={r.status === 'ACTIVE' || r.status === 'APPROVED' ? 'positive' : 'warning'}>
                          {r.status}
                        </Badge>
                      </div>
                      <span className="tabular-nums text-[var(--text-secondary)]">
                        MRP: <MoneyDisplay amount={r.mrpAmount} /> | Selling:{' '}
                        <MoneyDisplay amount={r.sellingPrice} className="font-semibold text-[var(--text-primary)]" />
                      </span>
                      <span className="tabular-nums text-[var(--text-secondary)]">{formatDateTime(r.effectiveFrom)}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[var(--text-secondary)]">
                  Select a product above to load its centrally approved MRP and selling price timeline.
                </p>
              )}
            </CardContent>
          </Card>

          {canManage ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Submit Central Price Proposal</CardTitle>
                <CardDescription>BDT decimal strings (e.g. 108.00)</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="pr-list" label="Price List" required>
                  <EntitySelect endpoint="/pricing/price-lists" value={priceListId} onChange={setPriceListId} placeholder="Select price list…" />
                </FormField>
                <FormField id="pr-prod" label="Medicine Product" required>
                  <EntitySelect endpoint="/catalog/products" serverSearch value={productId} onChange={setProductId} placeholder="Select product…" />
                </FormField>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField id="pr-mrp" label="MRP (BDT)" required>
                    <Input id="pr-mrp" className="tabular-nums" value={mrpAmount} onChange={(e) => setMrpAmount(e.target.value)} placeholder="120.00" />
                  </FormField>
                  <FormField id="pr-sell" label="Selling Price (BDT)" required>
                    <Input id="pr-sell" className="tabular-nums" value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} placeholder="108.00" />
                  </FormField>
                </div>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!priceListId || !productId || !mrpAmount || !sellingPrice}
                  onClick={() => submitPriceMutation.mutate()}
                  isLoading={submitPriceMutation.isPending}
                >
                  Submit Price Revision
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'lists' ? (
        <div className={canManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManage ? 'lg:col-span-2' : undefined}>
            <DataTable columns={listCols} rows={priceLists} getRowId={(r) => r.id} isLoading={priceListsQuery.isLoading} emptyTitle="No price lists found" />
          </div>
          {canManage ? (
            <Card className="h-fit">
              <CardHeader><CardTitle>Create Price List</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="pl-code" label="Code" required><Input id="pl-code" className="font-mono" value={plCode} onChange={(e) => setPlCode(e.target.value)} placeholder="BD-HOSP-2026" /></FormField>
                <FormField id="pl-name" label="Name" required><Input id="pl-name" value={plName} onChange={(e) => setPlName(e.target.value)} /></FormField>
                <FormField id="pl-type" label="Type" required>
                  <Select id="pl-type" value={plType} onChange={(e) => setPlType(e.target.value)} options={[
                    { value: 'RETAIL_STANDARD', label: 'Retail Standard' },
                    { value: 'HOSPITAL_AFFORDABLE', label: 'Hospital Affordable' },
                    { value: 'PARTNER_WHOLESALE', label: 'Partner Wholesale' },
                    { value: 'CAMPAIGN', label: 'Campaign' },
                  ]} />
                </FormField>
                <Button variant="primary" className="w-full" disabled={!plCode.trim() || !plName.trim()} onClick={() => createListMutation.mutate()} isLoading={createListMutation.isPending}>Create Price List</Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'promotions' ? (
        <div className={canManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManage ? 'lg:col-span-2' : undefined}>
            <DataTable columns={promoCols} rows={promotions} getRowId={(r) => r.id} isLoading={promotionsQuery.isLoading} emptyTitle="No discount promotions found" />
          </div>
          {canManage ? (
            <Card className="h-fit">
              <CardHeader><CardTitle>Create Promotion</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="pm-code" label="Promo Code" required><Input id="pm-code" className="font-mono" value={pmCode} onChange={(e) => setPmCode(e.target.value)} placeholder="CARE10" /></FormField>
                <FormField id="pm-name" label="Name" required><Input id="pm-name" value={pmName} onChange={(e) => setPmName(e.target.value)} /></FormField>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id="pm-type" label="Type">
                    <Select id="pm-type" value={pmType} onChange={(e) => setPmType(e.target.value)} options={[
                      { value: 'PERCENTAGE', label: 'Percentage (%)' },
                      { value: 'FIXED_AMOUNT', label: 'Fixed BDT' },
                    ]} />
                  </FormField>
                  <FormField id="pm-val" label="Value"><Input id="pm-val" className="tabular-nums" value={pmVal} onChange={(e) => setPmVal(e.target.value)} /></FormField>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <FormField id="pm-s" label="Starts At" required><Input id="pm-s" type="date" value={pmStarts} onChange={(e) => setPmStarts(e.target.value)} /></FormField>
                  <FormField id="pm-e" label="Ends At" required><Input id="pm-e" type="date" value={pmEnds} onChange={(e) => setPmEnds(e.target.value)} /></FormField>
                </div>
                <Button variant="primary" className="w-full" disabled={!pmCode.trim() || !pmName.trim() || !pmStarts || !pmEnds} onClick={() => createPromoMutation.mutate()} isLoading={createPromoMutation.isPending}>Create Promotion</Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'rules' ? (
        <div className={canManage ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManage ? 'lg:col-span-2' : undefined}>
            <DataTable columns={ruleCols} rows={partnerRules} getRowId={(r) => r.id} isLoading={rulesQuery.isLoading} emptyTitle="No partner pricing rules found" />
          </div>
          {canManage ? (
            <Card className="h-fit">
              <CardHeader><CardTitle>Add Partner Guardrail</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <FormField id="pr-org" label="Partner Organization" required>
                  <EntitySelect endpoint="/organizations" value={prPartnerOrgId} onChange={setPrPartnerOrgId} placeholder="Select partner org…" />
                </FormField>
                <FormField id="pr-p" label="Product (optional)">
                  <EntitySelect endpoint="/catalog/products" serverSearch value={prProdId} onChange={setPrProdId} placeholder="All products…" />
                </FormField>
                <FormField id="pr-rt" label="Rule Type">
                  <Select id="pr-rt" value={prRuleType} onChange={(e) => setPrRuleType(e.target.value)} options={[
                    { value: 'MAX_DISCOUNT_PCT', label: 'Max Discount %' },
                    { value: 'FIXED_MARKUP_PCT', label: 'Fixed Markup %' },
                    { value: 'PLATFORM_PRICE_LOCK', label: 'Platform Price Lock' },
                  ]} />
                </FormField>
                <FormField id="pr-v" label="Numeric Value"><Input id="pr-v" className="tabular-nums" value={prValue} onChange={(e) => setPrValue(e.target.value)} /></FormField>
                <Button variant="primary" className="w-full" disabled={!prPartnerOrgId || !prValue.trim()} onClick={() => createRuleMutation.mutate()} isLoading={createRuleMutation.isPending}>Add Guardrail</Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      <Dialog open={Boolean(editList)} onClose={() => setEditList(null)} title="Edit Price List">
        <div className="space-y-3">
          <FormField id="el-name" label="Name"><Input id="el-name" value={editListName} onChange={(e) => setEditListName(e.target.value)} /></FormField>
          <label className="flex items-center gap-2 text-xs text-[var(--text-primary)]">
            <input type="checkbox" checked={editListDefault} onChange={(e) => setEditListDefault(e.target.checked)} />
            Set as Default Retail Price List
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditList(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateListMutation.isPending} onClick={() => updateListMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(editPromo)} onClose={() => setEditPromo(null)} title="Edit Promotion">
        <div className="space-y-3">
          <FormField id="ep-name" label="Promotion Name"><Input id="ep-name" value={editPromoName} onChange={(e) => setEditPromoName(e.target.value)} /></FormField>
          <FormField id="ep-val" label="Discount Value"><Input id="ep-val" className="tabular-nums" value={editPromoVal} onChange={(e) => setEditPromoVal(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditPromo(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updatePromoMutation.isPending} onClick={() => updatePromoMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={Boolean(editRule)} onClose={() => setEditRule(null)} title="Edit Partner Pricing Rule">
        <div className="space-y-3">
          <FormField id="er-val" label="Value (Numeric)"><Input id="er-val" className="tabular-nums" value={editRuleVal} onChange={(e) => setEditRuleVal(e.target.value)} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm" onClick={() => setEditRule(null)}>Cancel</Button>
            <Button variant="primary" size="sm" isLoading={updateRuleMutation.isPending} onClick={() => updateRuleMutation.mutate()}>Save</Button>
          </div>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Price Revision?"
        description="Marks this pending price revision as REJECTED and logs an audit entry."
        confirmLabel="Reject Price"
        destructive
        requireReason
        reasonLabel="Rejection reason"
        isSubmitting={rejectPriceMutation.isPending}
        onConfirm={(reason) => {
          if (rejectTarget) rejectPriceMutation.mutate({ id: rejectTarget.id, reason: reason || 'Rejected by approver' });
        }}
      />

      <ConfirmationDialog
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        title={`Deactivate "${deactivateTarget?.label ?? ''}"?`}
        description="Soft-deactivates this pricing record so it will no longer apply to new orders."
        confirmLabel="Deactivate"
        destructive
        isSubmitting={deactivateMutation.isPending}
        onConfirm={() => {
          if (deactivateTarget) deactivateMutation.mutate(deactivateTarget);
        }}
      />
    </div>
  );
}

export default function ErpPricingPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          anyOf: [CAPABILITIES.PRICING_READ, CAPABILITIES.PRICING_MANAGE, CAPABILITIES.PRICING_APPROVE],
        },
        allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="pricing:read OR pricing:manage OR pricing:approve"
    >
      <ErpPricingContent />
    </RouteGuard>
  );
}
