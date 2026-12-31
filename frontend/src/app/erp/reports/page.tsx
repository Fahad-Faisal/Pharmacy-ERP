'use client';

import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { DataTable, type DataTableColumn } from '@/components/data-display/data-table';
import { MetricCard } from '@/components/data-display/metric-card';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { EntitySelect } from '@/components/forms/entity-select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { apiRequest } from '@/lib/api/client';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { useUiStore } from '@/lib/store/ui-store';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { formatDate } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { slicePaginated } from '@/features/finance-hr/table-utils';

interface SalesSummaryData {
  currency?: string;
  totalOrders?: number;
  grossOrderValueBdt?: string;
  deliveredOrders?: number;
  cancelledOrders?: number;
}

interface InventoryValuationRow {
  locationCode: string;
  locationName: string;
  ownershipType: string;
  ownerName: string;
  totalAvailableQty: string;
  valuationBdt: string;
}

interface ExpiringStockRow {
  sku: string;
  brandName: string;
  batchNumber: string;
  expiryDate: string;
  locationCode: string;
  availableQty: string;
}

interface AccountsPayableRow {
  supplierName: string;
  invoiceCount: number;
  outstandingBdt: string;
}

interface DeliveryPerfRow {
  status: string;
  assignmentCount: number;
}

function ErpReportsContent() {
  const { activeScope, hasPermission } = useAuth();
  const hideAmounts = useUiStore((s) => s.hideAmounts);
  const [expiryDays, setExpiryDays] = React.useState(90);
  const [filterOrgId, setFilterOrgId] = React.useState('');
  const [fromDate, setFromDate] = React.useState('');
  const [toDate, setToDate] = React.useState('');

  const valPag = usePaginated({ initialLimit: 10 });
  const expPag = usePaginated({ initialLimit: 10 });
  const apPag = usePaginated({ initialLimit: 10 });

  const effectiveScope = React.useMemo(
    () => ({
      ...activeScope,
      organizationId: filterOrgId || activeScope.organizationId,
    }),
    [activeScope, filterOrgId],
  );
  const scopeKey = {
    orgId: effectiveScope.organizationId,
    locId: effectiveScope.locationId,
  };
  const canReadOpsReports = hasPermission(CAPABILITIES.REPORTING_READ);
  const canReadFinanceReports = hasPermission(CAPABILITIES.REPORTING_FINANCE_READ);

  const salesQ = useQuery({
    queryKey: [...queryKeys.reporting.sales(scopeKey), fromDate, toDate] as const,
    queryFn: () =>
      apiRequest<SalesSummaryData>('/reporting/sales', {
        query: {
          ...(fromDate ? { fromDate } : {}),
          ...(toDate ? { toDate } : {}),
        },
        scope: effectiveScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canReadOpsReports,
  });

  const valQ = useQuery({
    queryKey: queryKeys.reporting.inventoryValuation(scopeKey, {
      page: valPag.page,
      limit: valPag.limit,
    }),
    queryFn: () =>
      apiRequest<InventoryValuationRow[]>('/reporting/inventory-valuation', {
        query: { page: valPag.page, limit: valPag.limit },
        scope: effectiveScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canReadOpsReports,
  });

  const expQ = useQuery({
    queryKey: queryKeys.reporting.expiringStock(scopeKey, expiryDays),
    queryFn: () =>
      apiRequest<ExpiringStockRow[]>('/reporting/expiring-stock', {
        query: { days: expiryDays },
        scope: effectiveScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canReadOpsReports,
  });

  const apQ = useQuery({
    queryKey: queryKeys.reporting.accountsPayable(scopeKey),
    queryFn: () =>
      apiRequest<AccountsPayableRow[]>('/reporting/accounts-payable', {
        scope: effectiveScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canReadFinanceReports,
  });

  const delQ = useQuery({
    queryKey: queryKeys.reporting.deliveryPerformance(scopeKey),
    queryFn: () =>
      apiRequest<DeliveryPerfRow[]>('/reporting/delivery-performance', {
        scope: effectiveScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canReadOpsReports,
  });

  const sales = salesQ.data?.data ?? {};
  const valRowsRaw = Array.isArray(valQ.data?.data) ? valQ.data.data : [];
  const valFiltered = valRowsRaw.filter((r) => {
    const q = valPag.search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.locationCode.toLowerCase().includes(q) ||
      r.locationName.toLowerCase().includes(q) ||
      r.ownerName.toLowerCase().includes(q) ||
      r.ownershipType.toLowerCase().includes(q)
    );
  });

  const expRowsRaw = Array.isArray(expQ.data?.data) ? expQ.data.data : [];
  const expFiltered = expRowsRaw.filter((r) => {
    const q = expPag.search.trim().toLowerCase();
    if (q) {
      const hit =
        r.sku.toLowerCase().includes(q) ||
        r.brandName.toLowerCase().includes(q) ||
        r.batchNumber.toLowerCase().includes(q) ||
        r.locationCode.toLowerCase().includes(q);
      if (!hit) return false;
    }
    if (fromDate && r.expiryDate < fromDate) return false;
    if (toDate && r.expiryDate > toDate) return false;
    return true;
  });
  const expSlice = slicePaginated(expFiltered, expPag.page, expPag.limit);

  const apRowsRaw = Array.isArray(apQ.data?.data) ? apQ.data.data : [];
  const apFiltered = apRowsRaw.filter((r) => {
    const q = apPag.search.trim().toLowerCase();
    if (!q) return true;
    return r.supplierName.toLowerCase().includes(q);
  });
  const apSlice = slicePaginated(apFiltered, apPag.page, apPag.limit);

  const delRows = Array.isArray(delQ.data?.data) ? delQ.data.data : [];
  const totalDeliveries = delRows.reduce((sum, r) => sum + (r.assignmentCount ?? 0), 0);

  const valCols: DataTableColumn<InventoryValuationRow>[] = [
    {
      id: 'loc',
      header: 'Location',
      accessor: (r) => (
        <div>
          <span className="font-mono text-xs font-semibold">{r.locationCode}</span>
          <p className="text-[11px] text-[var(--text-secondary)]">{r.locationName}</p>
        </div>
      ),
    },
    {
      id: 'own',
      header: 'Ownership',
      accessor: (r) => (
        <Badge variant={r.ownershipType === 'COMPANY_OWNED' ? 'brand' : 'info'}>
          {r.ownershipType}
        </Badge>
      ),
    },
    { id: 'owner', header: 'Owner Org', accessor: (r) => r.ownerName },
    {
      id: 'qty',
      header: 'Available Qty',
      align: 'right',
      accessor: (r) => <span className="tabular-nums font-mono text-xs">{r.totalAvailableQty}</span>,
    },
    {
      id: 'val',
      header: 'Valuation (BDT)',
      align: 'right',
      accessor: (r) =>
        hideAmounts ? (
          <span className="font-mono text-xs text-[var(--text-secondary)]">•••••</span>
        ) : (
          <MoneyDisplay amount={r.valuationBdt} className="tabular-nums font-semibold" />
        ),
    },
  ];

  const expCols: DataTableColumn<ExpiringStockRow>[] = [
    { id: 'sku', header: 'SKU', accessor: (r) => <span className="font-mono text-xs">{r.sku}</span> },
    { id: 'brand', header: 'Medicine', accessor: (r) => <span className="font-semibold">{r.brandName}</span> },
    { id: 'batch', header: 'Batch #', accessor: (r) => <span className="font-mono text-xs">{r.batchNumber}</span> },
    { id: 'loc', header: 'Location', accessor: (r) => <Badge variant="neutral">{r.locationCode}</Badge> },
    { id: 'exp', header: 'Expiry Date', accessor: (r) => <span className="tabular-nums">{formatDate(r.expiryDate)}</span> },
    { id: 'qty', header: 'Qty', align: 'right', accessor: (r) => <span className="tabular-nums font-semibold">{r.availableQty}</span> },
  ];

  const apCols: DataTableColumn<AccountsPayableRow>[] = [
    { id: 'sup', header: 'Supplier', accessor: (r) => <span className="font-semibold">{r.supplierName}</span> },
    { id: 'cnt', header: 'Open Invoices', align: 'right', accessor: (r) => <span className="tabular-nums">{r.invoiceCount}</span> },
    {
      id: 'out',
      header: 'Outstanding (BDT)',
      align: 'right',
      accessor: (r) =>
        hideAmounts ? (
          <span className="font-mono text-xs text-[var(--text-secondary)]">•••••</span>
        ) : (
          <MoneyDisplay amount={r.outstandingBdt} className="tabular-nums font-semibold" />
        ),
    },
  ];

  const delCols: DataTableColumn<DeliveryPerfRow>[] = [
    { id: 'st', header: 'Delivery Status', accessor: (r) => <Badge variant={r.status === 'DELIVERED' ? 'positive' : r.status === 'FAILED_DELIVERY' ? 'negative' : 'info'}>{r.status}</Badge> },
    { id: 'cnt', header: 'Assignments', align: 'right', accessor: (r) => <span className="tabular-nums font-semibold">{r.assignmentCount}</span> },
    {
      id: 'pct',
      header: 'Share',
      align: 'right',
      accessor: (r) => (
        <span className="tabular-nums text-xs text-[var(--text-secondary)]">
          {totalDeliveries > 0 ? `${((r.assignmentCount / totalDeliveries) * 100).toFixed(1)}%` : '0.0%'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Operational &amp; Financial Reports
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Structured, server-scoped analytics with CSV exports and print-ready sheets.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="w-52">
            <EntitySelect
              endpoint="/organizations"
              value={filterOrgId}
              onChange={(val) => setFilterOrgId(val)}
              placeholder="All authorized orgs"
              searchPlaceholder="Filter organization…"
              aria-label="Filter report by organization"
            />
          </div>
          <Input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="w-36 text-xs"
          />
          <Input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="w-36 text-xs"
          />
          <Select
            aria-label="Expiry horizon days"
            value={String(expiryDays)}
            onChange={(e) => setExpiryDays(Number(e.target.value))}
            options={[
              { value: '30', label: 'Expiring ≤ 30d' },
              { value: '90', label: 'Expiring ≤ 90d' },
              { value: '180', label: 'Expiring ≤ 180d' },
            ]}
            className="w-36"
          />
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print Report
          </Button>
        </div>
      </div>

      <div className="print-sheet space-y-5">
        <div className="hidden print:mb-4 print:block">
          <h2 className="text-lg font-bold">CareGrid Pharmacy ERP — Operational &amp; Financial Report</h2>
          <p className="text-xs">Expiry Horizon: {expiryDays} days • Server-Scoped Analytics</p>
        </div>

        {/* 1. Sales KPI Summary */}
        {canReadOpsReports ? (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Sales &amp; Order KPI Summary</CardTitle>
                  <CardDescription className="font-mono text-[11px]">GET /api/v1/reporting/sales</CardDescription>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="no-print"
                  onClick={() =>
                    downloadCsv(
                      'sales-summary.csv',
                      ['Total Orders', 'Gross Order Value (BDT)', 'Delivered Orders', 'Cancelled Orders'],
                      [
                        [
                          sales.totalOrders ?? 0,
                          sales.grossOrderValueBdt ?? '0.00',
                          sales.deliveredOrders ?? 0,
                          sales.cancelledOrders ?? 0,
                        ],
                      ],
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {salesQ.isLoading ? (
                <Skeleton className="h-24 w-full rounded-xl" />
              ) : salesQ.isError ? (
                <p className="text-xs text-[var(--kpi-negative-text)]">
                  {salesQ.error instanceof Error ? salesQ.error.message : 'Unable to load sales summary.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <MetricCard label="Total Orders" value={sales.totalOrders ?? 0} tone="info" />
                  <MetricCard
                    label="Gross Order Value"
                    value={sales.grossOrderValueBdt ? `৳ ${sales.grossOrderValueBdt}` : '৳ 0.00'}
                    tone="positive"
                    privacyMask
                  />
                  <MetricCard label="Delivered Orders" value={sales.deliveredOrders ?? 0} tone="positive" />
                  <MetricCard label="Cancelled Orders" value={sales.cancelledOrders ?? 0} tone="negative" />
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}

        {/* 2. Inventory Valuation */}
        {canReadOpsReports ? (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Inventory Valuation by Legal Ownership</CardTitle>
                  <CardDescription className="font-mono text-[11px]">GET /api/v1/reporting/inventory-valuation</CardDescription>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="no-print"
                  disabled={valFiltered.length === 0}
                  onClick={() =>
                    downloadCsv(
                      'inventory-valuation.csv',
                      ['Location Code', 'Location Name', 'Ownership Type', 'Owner Name', 'Available Qty', 'Valuation (BDT)'],
                      valFiltered.map((r) => [
                        r.locationCode,
                        r.locationName,
                        r.ownershipType,
                        r.ownerName,
                        r.totalAvailableQty,
                        r.valuationBdt,
                      ]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={valCols}
                rows={valFiltered}
                getRowId={(r) => `${r.locationCode}-${r.ownershipType}-${r.ownerName}`}
                isLoading={valQ.isLoading}
                error={valQ.isError ? (valQ.error instanceof Error ? valQ.error.message : 'Failed') : null}
                searchValue={valPag.search}
                onSearchChange={valPag.setSearch}
                searchPlaceholder="Filter location or owner…"
                page={valPag.page}
                totalPages={valRowsRaw.length < valPag.limit ? valPag.page : valPag.page + 1}
                onPageChange={valPag.setPage}
                emptyTitle="No inventory valuation records"
              />
            </CardContent>
          </Card>
        ) : null}

        {/* 3. Expiring Stock */}
        {canReadOpsReports ? (
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Expiring Stock ({expiryDays}d Horizon)</CardTitle>
                  <CardDescription className="font-mono text-[11px]">GET /api/v1/reporting/expiring-stock</CardDescription>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="no-print"
                  disabled={expFiltered.length === 0}
                  onClick={() =>
                    downloadCsv(
                      `expiring-stock-${expiryDays}d.csv`,
                      ['SKU', 'Brand Name', 'Batch Number', 'Location', 'Expiry Date', 'Available Qty'],
                      expFiltered.map((r) => [
                        r.sku,
                        r.brandName,
                        r.batchNumber,
                        r.locationCode,
                        r.expiryDate,
                        r.availableQty,
                      ]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export CSV
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <DataTable
                columns={expCols}
                rows={expSlice.pageRows}
                getRowId={(r) => `${r.sku}-${r.batchNumber}-${r.locationCode}`}
                isLoading={expQ.isLoading}
                error={expQ.isError ? (expQ.error instanceof Error ? expQ.error.message : 'Failed') : null}
                searchValue={expPag.search}
                onSearchChange={expPag.setSearch}
                searchPlaceholder="Filter SKU, medicine, batch…"
                page={expSlice.safePage}
                totalPages={expSlice.totalPages}
                totalItems={expSlice.totalItems}
                onPageChange={expPag.setPage}
                emptyTitle="No expiring stock within horizon"
              />
            </CardContent>
          </Card>
        ) : null}

        {/* 4 & 5. Accounts Payable & Delivery Performance */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {canReadFinanceReports ? (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>Accounts Payable Summary</CardTitle>
                    <CardDescription className="font-mono text-[11px]">GET /api/v1/reporting/accounts-payable</CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="no-print"
                    disabled={apFiltered.length === 0}
                    onClick={() =>
                      downloadCsv(
                        'accounts-payable.csv',
                        ['Supplier', 'Open Invoices', 'Outstanding (BDT)'],
                        apFiltered.map((r) => [r.supplierName, r.invoiceCount, r.outstandingBdt]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Export CSV
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <DataTable
                  columns={apCols}
                  rows={apSlice.pageRows}
                  getRowId={(r) => r.supplierName}
                  isLoading={apQ.isLoading}
                  error={apQ.isError ? (apQ.error instanceof Error ? apQ.error.message : 'Failed') : null}
                  searchValue={apPag.search}
                  onSearchChange={apPag.setSearch}
                  searchPlaceholder="Filter supplier…"
                  page={apSlice.safePage}
                  totalPages={apSlice.totalPages}
                  totalItems={apSlice.totalItems}
                  onPageChange={apPag.setPage}
                  emptyTitle="No outstanding supplier payables"
                />
              </CardContent>
            </Card>
          ) : null}

          {canReadOpsReports ? (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>Delivery Performance Breakdown</CardTitle>
                    <CardDescription className="font-mono text-[11px]">GET /api/v1/reporting/delivery-performance</CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="no-print"
                    disabled={delRows.length === 0}
                    onClick={() =>
                      downloadCsv(
                        'delivery-performance.csv',
                        ['Status', 'Assignment Count'],
                        delRows.map((r) => [r.status, r.assignmentCount]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Export CSV
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <DataTable
                  columns={delCols}
                  rows={delRows}
                  getRowId={(r) => r.status}
                  isLoading={delQ.isLoading}
                  error={delQ.isError ? (delQ.error instanceof Error ? delQ.error.message : 'Failed') : null}
                  emptyTitle="No delivery assignments recorded"
                />
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function ErpReportsPage() {
  return (
    <RouteGuard
      predicate={{
        capability: { anyOf: [CAPABILITIES.REPORTING_READ, CAPABILITIES.REPORTING_FINANCE_READ] },
        allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="reporting:read OR reporting:finance:read"
    >
      <ErpReportsContent />
    </RouteGuard>
  );
}
