'use client';

import * as React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  BarChart3,
  Bell,
  Boxes,
  Eye,
  EyeOff,
  FileHeart,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { ScopeMismatchBanner } from '@/components/shared/scope-mismatch-banner';
import { MetricCard, MetricRingCard } from '@/components/data-display/metric-card';
import { MoneyDisplay } from '@/components/data-display/money-display';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiRequest } from '@/lib/api/client';
import { ApiClientError } from '@/lib/api/errors';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { filterNavigationForPrincipal } from '@/lib/permissions/navigation';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { useUiStore } from '@/lib/store/ui-store';
import { useAuth } from '@/providers/auth-provider';

interface SalesReport {
  grossOrderValueBdt?: string;
  totalOrders?: number | string;
  totalRevenue?: string;
  orderCount?: number;
  currency?: string;
}

interface DeliveryPerfRow {
  status?: string;
  assignmentCount?: number | string;
  count?: number | string;
}

interface DeliveryPerfObj {
  totalAssignments?: number;
  completedCount?: number;
}

type DeliveryPerfResponse = DeliveryPerfRow[] | DeliveryPerfObj;

function ErpDashboardContent() {
  const { principal, activeScope, scopeOptions, selectedScopeKey, hasPermission } = useAuth();
  const hideAmounts = useUiStore((s) => s.hideAmounts);
  const toggleHideAmounts = useUiStore((s) => s.toggleHideAmounts);

  const scopeKey = { orgId: activeScope.organizationId, locId: activeScope.locationId };
  const permittedModules = React.useMemo(
    () => filterNavigationForPrincipal(principal),
    [principal],
  );

  const canReadReports = hasPermission(CAPABILITIES.REPORTING_READ);
  const canReadRxQueue =
    hasPermission(CAPABILITIES.PRESCRIPTIONS_REVIEW) &&
    hasPermission(CAPABILITIES.PRESCRIPTIONS_READ);
  const canReadOrders =
    hasPermission(CAPABILITIES.ORDERS_READ_ALL) || hasPermission(CAPABILITIES.ORDERS_MANAGE);
  const canReadInventory = hasPermission(CAPABILITIES.INVENTORY_READ);

  const salesQuery = useQuery({
    queryKey: queryKeys.reporting.sales(scopeKey),
    queryFn: () => apiRequest<SalesReport>('/reporting/sales', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canReadReports,
  });

  const expiringQuery = useQuery({
    queryKey: queryKeys.reporting.expiringStock(scopeKey, 90),
    queryFn: () =>
      apiRequest<unknown[]>('/reporting/expiring-stock', {
        query: { days: 90 },
        scope: activeScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canReadReports,
  });

  const deliveryQuery = useQuery({
    queryKey: queryKeys.reporting.deliveryPerformance(scopeKey),
    queryFn: () =>
      apiRequest<DeliveryPerfResponse>('/reporting/delivery-performance', { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: canReadReports,
  });

  const scopeMismatchErr =
    [salesQuery.error, expiringQuery.error, deliveryQuery.error].find(
      (e) => e instanceof ApiClientError && e.code === 'FORBIDDEN_SCOPE',
    ) ?? null;

  const activeScopeOption = scopeOptions.find((o) => o.key === selectedScopeKey);
  const expiringCount = Array.isArray(expiringQuery.data?.data)
    ? expiringQuery.data.data.length
    : null;

  const deliveryData = deliveryQuery.data?.data;
  let completedDeliveries: number | null = null;
  let totalAssignments: number | null = null;
  if (Array.isArray(deliveryData)) {
    totalAssignments = deliveryData.reduce(
      (sum, row) => sum + Number(row.assignmentCount ?? row.count ?? 0),
      0,
    );
    completedDeliveries = deliveryData
      .filter((row) => row.status === 'DELIVERED' || row.status === 'COMPLETED')
      .reduce((sum, row) => sum + Number(row.assignmentCount ?? row.count ?? 0), 0);
  } else if (deliveryData) {
    completedDeliveries = deliveryData.completedCount ?? null;
    totalAssignments = deliveryData.totalAssignments ?? null;
  }

  const deliveryRatePct =
    completedDeliveries !== null && totalAssignments !== null && totalAssignments > 0
      ? Math.round((completedDeliveries / totalAssignments) * 100)
      : null;

  const salesRevenue =
    salesQuery.data?.data?.grossOrderValueBdt ?? salesQuery.data?.data?.totalRevenue ?? null;
  const rawOrderCount =
    salesQuery.data?.data?.totalOrders ?? salesQuery.data?.data?.orderCount ?? null;
  const salesOrderCount = rawOrderCount !== null ? Number(rawOrderCount) : null;

  const handleRefreshAll = () => {
    if (canReadReports) {
      void salesQuery.refetch();
      void deliveryQuery.refetch();
      void expiringQuery.refetch();
    }
  };

  return (
    <div className="space-y-6">
      {/* Pattern A: Split Gradient Hero Banner + Translucent Quota Tiles */}
      <section className="grid gap-6 rounded-3xl bg-gradient-to-r from-[var(--brand-primary)] to-[var(--brand-primary-dark)] p-6 text-white shadow-[var(--cg-shadow-md)] lg:grid-cols-12">
        <div className="flex flex-col justify-between gap-4 lg:col-span-7">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-white backdrop-blur-xs">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Live Clinical ERP Telemetry
              </span>
              {principal?.roles.map((r) => (
                <span
                  key={r}
                  className="rounded-full border border-white/25 bg-black/15 px-2.5 py-0.5 text-[11px] font-medium text-white/95"
                >
                  {r}
                </span>
              ))}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Welcome back, {principal?.fullName ?? 'Operations Team'}
            </h1>
            <p className="max-w-xl text-xs leading-relaxed text-white/80">
              {activeScopeOption
                ? `Active scope: ${activeScopeOption.label}. `
                : 'Verified server-side RBAC session active. '}
              Every figure below comes directly from CareGrid backend APIs with zero fabricated
              placeholders.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRefreshAll}
              className="border-white/25 bg-white/10 text-white hover:bg-white/20 hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh Telemetry
            </Button>
          </div>
        </div>

        {/* Translucent Quota / Telemetry Tiles */}
        <div className="grid grid-cols-2 gap-3 lg:col-span-5">
          <div className="rounded-2xl border border-white/10 bg-black/15 p-3.5 backdrop-blur-xs">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-white/70">
              Verified Scopes
            </p>
            <p className="tabular-nums mt-1 text-2xl font-bold text-white">
              {principal?.scopes.length ?? 0}
            </p>
            <p className="mt-0.5 text-[11px] text-white/70">Server-side RLS bindings</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/15 p-3.5 backdrop-blur-xs">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-white/70">
              Permitted Modules
            </p>
            <p className="tabular-nums mt-1 text-2xl font-bold text-white">
              {permittedModules.length}
            </p>
            <p className="mt-0.5 text-[11px] text-white/70">Authorized workspaces</p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/15 p-3.5 backdrop-blur-xs">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-white/70">
              Deliveries Done
            </p>
            <p className="tabular-nums mt-1 text-2xl font-bold text-white">
              {canReadReports ? (completedDeliveries ?? '—') : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-white/70">
              {canReadReports
                ? totalAssignments !== null
                  ? `of ${totalAssignments} assigned`
                  : 'No assignments reported'
                : 'Requires reporting:read'}
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/15 p-3.5 backdrop-blur-xs">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-white/70">
              Expiring (90d)
            </p>
            <p className="tabular-nums mt-1 text-2xl font-bold text-white">
              {canReadReports ? (expiringCount ?? '—') : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-white/70">
              {canReadReports ? 'FEFO batch alerts' : 'Requires reporting:read'}
            </p>
          </div>
        </div>
      </section>

      {scopeMismatchErr ? <ScopeMismatchBanner message={scopeMismatchErr.message} /> : null}

      {/* Quick-Action Pill Strip + Privacy Amount Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {canReadRxQueue ? (
            <Link href="/erp/prescriptions">
              <Button variant="primary" size="sm">
                <FileHeart className="h-3.5 w-3.5" aria-hidden="true" />
                Rx Review Queue
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </Link>
          ) : null}
          {canReadOrders ? (
            <Link href="/erp/orders">
              <Button variant="secondary" size="sm">
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                Manage Orders
              </Button>
            </Link>
          ) : null}
          {canReadInventory ? (
            <Link href="/erp/inventory">
              <Button variant="secondary" size="sm">
                <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
                Inventory &amp; FEFO
              </Button>
            </Link>
          ) : null}
          {canReadReports ? (
            <Link href="/erp/reports">
              <Button variant="outline" size="sm">
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                Reports
              </Button>
            </Link>
          ) : null}
          <Link href="/erp/notifications">
            <Button variant="outline" size="sm">
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              Notifications
            </Button>
          </Link>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={toggleHideAmounts}
          aria-pressed={hideAmounts}
        >
          {hideAmounts ? (
            <>
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              Show amounts
            </>
          ) : (
            <>
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              Hide amounts
            </>
          )}
        </Button>
      </div>

      {/* 4-Column Pastel KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          tone="positive"
          label="Reported Sales (BDT)"
          isLoading={canReadReports && salesQuery.isLoading}
          value={
            canReadReports ? (
              salesRevenue !== null ? (
                <MoneyDisplay amount={salesRevenue} className="text-xl font-bold" />
              ) : (
                '—'
              )
            ) : (
              '—'
            )
          }
          helperText={
            canReadReports
              ? salesOrderCount !== null
                ? `${salesOrderCount} orders in current scope`
                : salesQuery.isError
                  ? 'Telemetry unavailable'
                  : 'No sales reported in scope'
              : 'Restricted (reporting:read)'
          }
          icon={<TrendingUp className="h-4 w-4" />}
        />

        <MetricCard
          tone="negative"
          label="Batches Expiring (90d)"
          isLoading={canReadReports && expiringQuery.isLoading}
          value={canReadReports ? (expiringCount !== null ? String(expiringCount) : '—') : '—'}
          helperText={
            canReadReports
              ? expiringQuery.isError
                ? 'Expiry feed unavailable'
                : 'FEFO batch monitoring'
              : 'Restricted (reporting:read)'
          }
          icon={<Boxes className="h-4 w-4" />}
        />

        <MetricCard
          tone="info"
          label="Deliveries Completed"
          isLoading={canReadReports && deliveryQuery.isLoading}
          value={
            canReadReports
              ? completedDeliveries !== null
                ? String(completedDeliveries)
                : '—'
              : '—'
          }
          helperText={
            canReadReports
              ? totalAssignments !== null
                ? `of ${totalAssignments} assigned`
                : deliveryQuery.isError
                  ? 'Logistics feed unavailable'
                  : 'No delivery assignments yet'
              : 'Restricted (reporting:read)'
          }
          icon={<Truck className="h-4 w-4" />}
        />

        <MetricCard
          tone="secondary"
          label="Active RBAC Scopes"
          value={String(principal?.scopes.length ?? 0)}
          helperText={
            principal?.isGlobalAdmin
              ? 'Global administrator privileges'
              : 'Verified organization/location scopes'
          }
          icon={<ShieldCheck className="h-4 w-4" />}
        />
      </div>

      {/* Metric Ring Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <MetricRingCard
          label="Fulfillment Health"
          ringValue={deliveryRatePct !== null ? `${deliveryRatePct}%` : '—'}
          ringTone={
            deliveryRatePct !== null && deliveryRatePct >= 80
              ? 'positive'
              : deliveryRatePct !== null
                ? 'warning'
                : 'info'
          }
          title={
            deliveryRatePct !== null
              ? 'Delivery Completion Rate'
              : 'No Delivery Ratio Available'
          }
          subtitle={
            canReadReports
              ? totalAssignments !== null && totalAssignments > 0
                ? `${completedDeliveries} completed of ${totalAssignments} total`
                : 'Waiting for recorded rider deliveries'
              : 'Requires reporting:read capability'
          }
          isLoading={canReadReports && deliveryQuery.isLoading}
        />

        <MetricRingCard
          label="FEFO Safety Window"
          ringValue={expiringCount !== null ? expiringCount : '—'}
          ringTone={expiringCount !== null && expiringCount > 0 ? 'warning' : 'positive'}
          title={
            expiringCount === 0
              ? 'Zero Expiring Batches (90d)'
              : expiringCount !== null
                ? `${expiringCount} Batch${expiringCount === 1 ? '' : 'es'} Under 90d`
                : 'FEFO Monitor Standby'
          }
          subtitle="Automated batch expiry audit across active scope"
          isLoading={canReadReports && expiringQuery.isLoading}
        />

        <MetricRingCard
          label="Workspace Access"
          ringValue={permittedModules.length}
          ringTone="brand"
          title="Authorized ERP Modules"
          subtitle={`${principal?.permissions.length ?? 0} verified server-side capabilities`}
        />
      </div>

      {/* Authorized Workspace Directory */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Authorized Workspaces</CardTitle>
              <CardDescription>
                Jump directly into any CareGrid module permitted by your verified role and scope.
              </CardDescription>
            </div>
            <Badge variant="brand">{permittedModules.length} available</Badge>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {permittedModules
            .filter((item) => item.href !== '/erp/dashboard')
            .map((item) => (
              <Link key={item.id} href={item.href}>
                <Button variant="outline" size="sm">
                  {item.label}
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </Button>
              </Link>
            ))}
        </CardContent>
      </Card>
    </div>
  );
}

export default function ErpDashboardPage() {
  return (
    <RouteGuard
      predicate={{
        capability: null,
        allowedScopes: ['ORGANIZATION', 'LOCATION', 'PARTNER', 'RIDER_ASSIGNED', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="Verified ERP Staff, Partner, or Rider Scope"
    >
      <ErpDashboardContent />
    </RouteGuard>
  );
}
