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
import { Tabs } from '@/components/ui/tabs';
import { Dialog } from '@/components/ui/dialog';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { apiRequest } from '@/lib/api/client';
import { IdempotencyIntentController } from '@/lib/api/idempotency';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { paginateRows } from '@/features/ops-supply/table-helpers';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface PartnerRow {
  id: string;
  partnerCode: string;
  organizationName?: string;
  dgdaPharmacyLicense?: string | null;
  tradeLicenseNo?: string | null;
  onboardingStatus: string;
}

interface AgreementRow {
  id: string;
  partnerId: string;
  partnerCode?: string | null;
  agreementNumber: string;
  fulfillmentMode: string;
  settlementCycleDays: number;
  effectiveFrom: string;
  effectiveTo?: string | null;
  status: string;
  termsSummary?: string | null;
}

interface CommissionRuleRow {
  id: string;
  partnerId: string;
  partnerCode?: string | null;
  fulfillmentMode: string;
  commissionRatePct: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  isActive: boolean;
}

interface SettlementRow {
  id: string;
  settlementNumber: string;
  partnerCode?: string;
  periodStart: string;
  periodEnd: string;
  grossSalesAmount: string;
  commissionAmount: string;
  netPayableAmount: string;
  status: string;
}

function ErpPartnersContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [tab, setTab] = React.useState('partners');
  const partnerPager = usePaginated({ initialLimit: 15 });
  const agreementPager = usePaginated({ initialLimit: 15 });
  const rulePager = usePaginated({ initialLimit: 15 });
  const settlementPager = usePaginated({ initialLimit: 15 });
  const settleIdem = React.useRef(new IdempotencyIntentController());

  // Onboard partner
  const [orgId, setOrgId] = React.useState('');
  const [partnerCode, setPartnerCode] = React.useState('');
  const [dgdaLicense, setDgdaLicense] = React.useState('');

  // Edit / Suspend partner
  const [editPartner, setEditPartner] = React.useState<PartnerRow | null>(null);
  const [editPartnerDgda, setEditPartnerDgda] = React.useState('');
  const [editPartnerTrade, setEditPartnerTrade] = React.useState('');
  const [editPartnerStatus, setEditPartnerStatus] = React.useState('UNDER_REVIEW');
  const [deactivatePartnerId, setDeactivatePartnerId] = React.useState<string | null>(null);

  // Create / Edit / Terminate agreement
  const [agrPartnerId, setAgrPartnerId] = React.useState('');
  const [agrMode, setAgrMode] = React.useState('PARTNER_DIRECT');
  const [agrCycleDays, setAgrCycleDays] = React.useState('15');
  const [agrEffectiveFrom, setAgrEffectiveFrom] = React.useState('');
  const [editAgreement, setEditAgreement] = React.useState<AgreementRow | null>(null);
  const [editAgrMode, setEditAgrMode] = React.useState('PARTNER_DIRECT');
  const [editAgrCycleDays, setEditAgrCycleDays] = React.useState('15');
  const [editAgrStatus, setEditAgrStatus] = React.useState('ACTIVE');
  const [editAgrTerms, setEditAgrTerms] = React.useState('');
  const [terminateAgreementId, setTerminateAgreementId] = React.useState<string | null>(null);

  // Create / Edit / Deactivate commission rule
  const [rulePartnerId, setRulePartnerId] = React.useState('');
  const [ruleMode, setRuleMode] = React.useState('PARTNER_DIRECT');
  const [ruleRatePct, setRuleRatePct] = React.useState('8.5000');
  const [ruleEffectiveFrom, setRuleEffectiveFrom] = React.useState('');
  const [editRule, setEditRule] = React.useState<CommissionRuleRow | null>(null);
  const [editRuleMode, setEditRuleMode] = React.useState('PARTNER_DIRECT');
  const [editRuleRatePct, setEditRuleRatePct] = React.useState('8.5000');
  const [editRuleActive, setEditRuleActive] = React.useState('true');
  const [deactivateRuleId, setDeactivateRuleId] = React.useState<string | null>(null);

  // Generate settlement
  const [settlePartnerId, setSettlePartnerId] = React.useState('');
  const [periodStart, setPeriodStart] = React.useState('');
  const [periodEnd, setPeriodEnd] = React.useState('');

  // Approve / Detail / Mark Paid settlement
  const [approveSettlementId, setApproveSettlementId] = React.useState<string | null>(null);
  const [detailSettlementId, setDetailSettlementId] = React.useState<string | null>(null);
  const [markPaidSettlementId, setMarkPaidSettlementId] = React.useState<string | null>(null);
  const [markPaidRef, setMarkPaidRef] = React.useState('');
  const [rejectPartnerId, setRejectPartnerId] = React.useState<string | null>(null);

  const canManagePartners = hasPermission(CAPABILITIES.PARTNERS_MANAGE);
  const canSettlePartners = hasPermission(CAPABILITIES.PARTNERS_SETTLE);
  const canApprovePartners = hasPermission(CAPABILITIES.PARTNERS_APPROVE);

  const partnersQuery = useQuery({
    queryKey: ['partners', 'list', activeScope] as const,
    queryFn: () => apiRequest<PartnerRow[]>('/partners', { scope: activeScope }),
    enabled: canManagePartners,
  });

  const agreementsQuery = useQuery({
    queryKey: ['partners', 'agreements', activeScope] as const,
    queryFn: () => apiRequest<AgreementRow[]>('/partners/agreements', { scope: activeScope }),
    enabled: canManagePartners,
  });

  const rulesQuery = useQuery({
    queryKey: ['partners', 'commission-rules', activeScope] as const,
    queryFn: () =>
      apiRequest<CommissionRuleRow[]>('/partners/commission-rules', { scope: activeScope }),
    enabled: canManagePartners,
  });

  const settlementsQuery = useQuery({
    queryKey: ['partners', 'settlements', activeScope] as const,
    queryFn: () => apiRequest<SettlementRow[]>('/partners/settlements', { scope: activeScope }),
    enabled: canSettlePartners,
  });

  const settlementDetailQuery = useQuery({
    queryKey: ['partners', 'settlement', detailSettlementId, activeScope] as const,
    queryFn: () =>
      apiRequest<
        SettlementRow & {
          lines?: Array<{
            id: string;
            fulfillmentNumber?: string | null;
            grossAmount: string;
            commissionRatePct: string;
            commissionAmount: string;
            collectedBy: string;
            netLineAmount: string;
          }>;
        }
      >(`/partners/settlements/${detailSettlementId}`, { scope: activeScope }),
    enabled: Boolean(detailSettlementId),
  });

  const onboardMutation = useMutation({
    mutationFn: () =>
      apiRequest('/partners', {
        method: 'POST',
        body: {
          organizationId: orgId.trim(),
          partnerCode: partnerCode.trim(),
          dgdaPharmacyLicense: dgdaLicense.trim() || undefined,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setPartnerCode('');
      setDgdaLicense('');
      void queryClient.invalidateQueries({ queryKey: ['partners', 'list'] });
      toast({ variant: 'success', title: 'Partner pharmacy onboarded (pending approval)' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Onboarding failed', description: e instanceof Error ? e.message : '' }),
  });

  const approvePartnerMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/partners/${id}/approve`, { method: 'POST', scope: activeScope }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['partners', 'list'] });
      toast({ variant: 'success', title: 'Partner approved' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Approval failed', description: e instanceof Error ? e.message : '' }),
  });

  const updatePartnerMutation = useMutation({
    mutationFn: () => {
      if (!editPartner) throw new Error('No partner selected');
      return apiRequest(`/partners/${editPartner.id}`, {
        method: 'PATCH',
        body: {
          dgdaPharmacyLicense: editPartnerDgda.trim() || undefined,
          tradeLicenseNo: editPartnerTrade.trim() || undefined,
          onboardingStatus: editPartnerStatus,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditPartner(null);
      void queryClient.invalidateQueries({ queryKey: ['partners', 'list'] });
      toast({ variant: 'success', title: 'Partner profile updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivatePartnerMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/partners/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setDeactivatePartnerId(null);
      void queryClient.invalidateQueries({ queryKey: ['partners', 'list'] });
      toast({ variant: 'success', title: 'Partner suspended' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Suspension failed', description: e instanceof Error ? e.message : '' }),
  });

  const createAgreementMutation = useMutation({
    mutationFn: () =>
      apiRequest('/partners/agreements', {
        method: 'POST',
        body: {
          partnerId: agrPartnerId.trim(),
          fulfillmentMode: agrMode,
          settlementCycleDays: Number(agrCycleDays) || 15,
          effectiveFrom: agrEffectiveFrom,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setAgrPartnerId('');
      setAgrEffectiveFrom('');
      void queryClient.invalidateQueries({ queryKey: ['partners', 'agreements'] });
      toast({ variant: 'success', title: 'Partner agreement created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Creation failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateAgreementMutation = useMutation({
    mutationFn: () => {
      if (!editAgreement) throw new Error('No agreement selected');
      return apiRequest(`/partners/agreements/${editAgreement.id}`, {
        method: 'PATCH',
        body: {
          fulfillmentMode: editAgrMode,
          settlementCycleDays: Number(editAgrCycleDays) || 15,
          status: editAgrStatus,
          termsSummary: editAgrTerms.trim() || undefined,
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditAgreement(null);
      void queryClient.invalidateQueries({ queryKey: ['partners', 'agreements'] });
      toast({ variant: 'success', title: 'Partner agreement updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const terminateAgreementMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/partners/agreements/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setTerminateAgreementId(null);
      void queryClient.invalidateQueries({ queryKey: ['partners', 'agreements'] });
      toast({ variant: 'success', title: 'Partner agreement terminated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Termination failed', description: e instanceof Error ? e.message : '' }),
  });

  const createRuleMutation = useMutation({
    mutationFn: () =>
      apiRequest('/partners/commission-rules', {
        method: 'POST',
        body: {
          partnerId: rulePartnerId.trim(),
          fulfillmentMode: ruleMode,
          commissionRatePct: ruleRatePct.trim(),
          effectiveFrom: ruleEffectiveFrom,
        },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRulePartnerId('');
      setRuleEffectiveFrom('');
      void queryClient.invalidateQueries({ queryKey: ['partners', 'commission-rules'] });
      toast({ variant: 'success', title: 'Commission rule created' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Creation failed', description: e instanceof Error ? e.message : '' }),
  });

  const updateRuleMutation = useMutation({
    mutationFn: () => {
      if (!editRule) throw new Error('No commission rule selected');
      return apiRequest(`/partners/commission-rules/${editRule.id}`, {
        method: 'PATCH',
        body: {
          fulfillmentMode: editRuleMode,
          commissionRatePct: editRuleRatePct.trim() || undefined,
          isActive: editRuleActive === 'true',
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setEditRule(null);
      void queryClient.invalidateQueries({ queryKey: ['partners', 'commission-rules'] });
      toast({ variant: 'success', title: 'Commission rule updated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Update failed', description: e instanceof Error ? e.message : '' }),
  });

  const deactivateRuleMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/partners/commission-rules/${id}`, { method: 'DELETE', scope: activeScope }),
    onSuccess: () => {
      setDeactivateRuleId(null);
      void queryClient.invalidateQueries({ queryKey: ['partners', 'commission-rules'] });
      toast({ variant: 'success', title: 'Commission rule deactivated' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Deactivation failed', description: e instanceof Error ? e.message : '' }),
  });

  const generateSettlementMutation = useMutation({
    mutationFn: () => {
      const payload = {
        partnerId: settlePartnerId.trim(),
        periodStart,
        periodEnd,
      };
      return apiRequest('/partners/settlements/generate', {
        method: 'POST',
        body: payload,
        idempotencyKey: settleIdem.current.getKeyForPayload(payload),
        scope: activeScope,
      });
    },
    onSuccess: () => {
      settleIdem.current.markSucceeded();
      void queryClient.invalidateQueries({ queryKey: ['partners', 'settlements'] });
      toast({ variant: 'success', title: 'Partner settlement generated from verified commission rules' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Settlement generation failed', description: e instanceof Error ? e.message : '' }),
  });

  const approveSettlementMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/partners/settlements/${id}/approve`, {
        method: 'POST',
        scope: activeScope,
      }),
    onSuccess: () => {
      setApproveSettlementId(null);
      void queryClient.invalidateQueries({ queryKey: ['partners', 'settlements'] });
      toast({ variant: 'success', title: 'Partner settlement approved and queued for finance posting' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Approval failed', description: e instanceof Error ? e.message : '' }),
  });

  const rejectPartnerMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      apiRequest(`/partners/${id}/reject`, {
        method: 'POST',
        body: { reason },
        scope: activeScope,
      }),
    onSuccess: () => {
      setRejectPartnerId(null);
      void queryClient.invalidateQueries({ queryKey: ['partners', 'list'] });
      toast({ variant: 'success', title: 'Partner application rejected' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Reject failed', description: e instanceof Error ? e.message : '' }),
  });

  const markPaidMutation = useMutation({
    mutationFn: () => {
      if (!markPaidSettlementId) throw new Error('No settlement selected');
      return apiRequest(`/partners/settlements/${markPaidSettlementId}/mark-paid`, {
        method: 'POST',
        body: { paymentReference: markPaidRef.trim() || undefined },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setMarkPaidSettlementId(null);
      setMarkPaidRef('');
      void queryClient.invalidateQueries({ queryKey: ['partners', 'settlements'] });
      toast({ variant: 'success', title: 'Settlement marked PAID and PartnerSettlementPaid event emitted' });
    },
    onError: (e) => toast({ variant: 'error', title: 'Mark paid failed', description: e instanceof Error ? e.message : '' }),
  });

  const partners = Array.isArray(partnersQuery.data?.data) ? partnersQuery.data.data : [];
  const agreements = Array.isArray(agreementsQuery.data?.data) ? agreementsQuery.data.data : [];
  const rules = Array.isArray(rulesQuery.data?.data) ? rulesQuery.data.data : [];
  const settlements = Array.isArray(settlementsQuery.data?.data) ? settlementsQuery.data.data : [];

  const partnerCols: DataTableColumn<PartnerRow>[] = [
    { id: 'code', header: 'Partner Code', accessor: (r) => <span className="font-mono text-xs">{r.partnerCode}</span> },
    { id: 'org', header: 'Organization', accessor: (r) => <span className="font-semibold text-[var(--text-primary)]">{r.organizationName || '—'}</span> },
    { id: 'dgda', header: 'DGDA License', accessor: (r) => <span className="font-mono text-xs">{r.dgdaPharmacyLicense || '—'}</span> },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge
          variant={
            r.onboardingStatus === 'APPROVED'
              ? 'positive'
              : r.onboardingStatus === 'SUSPENDED' || r.onboardingStatus === 'REJECTED'
                ? 'danger'
                : 'warning'
          }
        >
          {r.onboardingStatus}
        </Badge>
      ),
    },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex flex-wrap gap-1.5">
          {canApprovePartners && r.onboardingStatus !== 'APPROVED' ? (
            <>
              <Button variant="primary" size="sm" onClick={() => approvePartnerMutation.mutate(r.id)}>
                Approve
              </Button>
              {r.onboardingStatus !== 'REJECTED' ? (
                <Button variant="danger" size="sm" onClick={() => setRejectPartnerId(r.id)}>
                  Reject
                </Button>
              ) : null}
            </>
          ) : null}
          {canManagePartners ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setEditPartner(r);
                  setEditPartnerDgda(r.dgdaPharmacyLicense || '');
                  setEditPartnerTrade(r.tradeLicenseNo || '');
                  setEditPartnerStatus(r.onboardingStatus);
                }}
              >
                Edit
              </Button>
              {r.onboardingStatus !== 'SUSPENDED' ? (
                <Button variant="danger" size="sm" onClick={() => setDeactivatePartnerId(r.id)}>
                  Suspend
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ),
    },
  ];

  const agreementCols: DataTableColumn<AgreementRow>[] = [
    { id: 'num', header: 'Agreement #', accessor: (r) => <span className="font-mono text-xs">{r.agreementNumber}</span> },
    { id: 'ptr', header: 'Partner', accessor: (r) => <span className="font-mono text-xs">{r.partnerCode || r.partnerId.slice(0, 8)}</span> },
    { id: 'mode', header: 'Mode', accessor: (r) => <Badge variant="neutral">{r.fulfillmentMode}</Badge> },
    { id: 'cycle', header: 'Cycle', accessor: (r) => <span className="tabular-nums">{r.settlementCycleDays}d</span> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'ACTIVE' ? 'positive' : r.status === 'TERMINATED' ? 'danger' : 'warning'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) =>
        canManagePartners ? (
          <div className="flex flex-wrap gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditAgreement(r);
                setEditAgrMode(r.fulfillmentMode);
                setEditAgrCycleDays(String(r.settlementCycleDays));
                setEditAgrStatus(r.status);
                setEditAgrTerms(r.termsSummary || '');
              }}
            >
              Edit
            </Button>
            {r.status !== 'TERMINATED' ? (
              <Button variant="danger" size="sm" onClick={() => setTerminateAgreementId(r.id)}>
                Terminate
              </Button>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const ruleCols: DataTableColumn<CommissionRuleRow>[] = [
    { id: 'ptr', header: 'Partner', accessor: (r) => <span className="font-mono text-xs">{r.partnerCode || r.partnerId.slice(0, 8)}</span> },
    { id: 'mode', header: 'Fulfillment Mode', accessor: (r) => <Badge variant="neutral">{r.fulfillmentMode}</Badge> },
    { id: 'rate', header: 'Rate (%)', align: 'right', accessor: (r) => <span className="tabular-nums font-semibold">{r.commissionRatePct}%</span> },
    { id: 'eff', header: 'Effective From', accessor: (r) => <span className="tabular-nums">{r.effectiveFrom?.slice(0, 10)}</span> },
    { id: 'status', header: 'State', accessor: (r) => <Badge variant={r.isActive ? 'positive' : 'danger'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) =>
        canManagePartners ? (
          <div className="flex flex-wrap gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setEditRule(r);
                setEditRuleMode(r.fulfillmentMode);
                setEditRuleRatePct(r.commissionRatePct);
                setEditRuleActive(r.isActive ? 'true' : 'false');
              }}
            >
              Edit
            </Button>
            {r.isActive ? (
              <Button variant="danger" size="sm" onClick={() => setDeactivateRuleId(r.id)}>
                Deactivate
              </Button>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-[var(--text-secondary)]">—</span>
        ),
    },
  ];

  const settlementCols: DataTableColumn<SettlementRow>[] = [
    { id: 'num', header: 'Settlement #', accessor: (r) => <span className="font-mono text-xs">{r.settlementNumber}</span> },
    { id: 'ptr', header: 'Partner', accessor: (r) => <span className="font-mono text-xs">{r.partnerCode || '—'}</span> },
    { id: 'period', header: 'Period', accessor: (r) => <span className="tabular-nums">{r.periodStart} → {r.periodEnd}</span> },
    { id: 'net', header: 'Net Payable (BDT)', align: 'right', accessor: (r) => <MoneyDisplay amount={r.netPayableAmount} className="tabular-nums font-semibold" /> },
    { id: 'status', header: 'Status', accessor: (r) => <Badge variant={r.status === 'APPROVED' ? 'positive' : 'warning'}>{r.status}</Badge> },
    {
      id: 'act',
      header: 'Actions',
      accessor: (r) => (
        <div className="flex flex-wrap gap-1.5">
          <Button variant="outline" size="sm" onClick={() => setDetailSettlementId(r.id)}>
            Lines
          </Button>
          {canApprovePartners && (r.status === 'PENDING_APPROVAL' || r.status === 'DRAFT') ? (
            <Button variant="primary" size="sm" onClick={() => setApproveSettlementId(r.id)}>
              Approve
            </Button>
          ) : null}
          {canSettlePartners && (r.status === 'APPROVED' || r.status === 'POSTED') ? (
            <Button variant="primary" size="sm" onClick={() => setMarkPaidSettlementId(r.id)}>
              Mark Paid
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const totalNetPayablePoisha = settlements.reduce(
    (acc, s) => acc + (isValidDecimalString(s.netPayableAmount) ? parseBdtToPoisha(s.netPayableAmount) : 0n),
    0n,
  );
  const totalCommissionPoisha = settlements.reduce(
    (acc, s) => acc + (isValidDecimalString(s.commissionAmount) ? parseBdtToPoisha(s.commissionAmount) : 0n),
    0n,
  );

  const pagedPartners = paginateRows(
    partners,
    partnerPager.page,
    partnerPager.limit,
    partnerPager.search,
    (r) => `${r.partnerCode} ${r.organizationName ?? ''} ${r.onboardingStatus}`,
  );
  const pagedAgreements = paginateRows(
    agreements,
    agreementPager.page,
    agreementPager.limit,
    agreementPager.search,
    (r) => `${r.agreementNumber} ${r.partnerCode ?? ''} ${r.fulfillmentMode} ${r.status}`,
  );
  const pagedRules = paginateRows(
    rules,
    rulePager.page,
    rulePager.limit,
    rulePager.search,
    (r) => `${r.partnerCode ?? ''} ${r.fulfillmentMode} ${r.commissionRatePct}`,
  );
  const pagedSettlements = paginateRows(
    settlements,
    settlementPager.page,
    settlementPager.limit,
    settlementPager.search,
    (r) => `${r.settlementNumber} ${r.partnerCode ?? ''} ${r.status}`,
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Partner Pharmacy Management &amp; Settlements
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Strict tenant isolation ensures partners never see other partners&apos; records. All
            commissions and settlement totals are calculated strictly server-side.
          </p>
        </div>
        <Badge variant="brand" className="tabular-nums">
          {partners.length} Partners • {settlements.length} Settlements
        </Badge>
      </div>

      {canSettlePartners ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <MetricCard
            label="Active Partners"
            value={partners.filter((p) => p.onboardingStatus === 'APPROVED').length}
            helperText={`${partners.length} total profiles`}
            tone="info"
            isLoading={partnersQuery.isLoading}
          />
          <MetricCard
            label="Net Partner Payable"
            value={formatPoishaAsBdt(totalNetPayablePoisha)}
            helperText={`${settlements.length} settlement statements`}
            tone="warning"
            privacyMask
            isLoading={settlementsQuery.isLoading}
          />
          <MetricCard
            label="Platform Commission"
            value={formatPoishaAsBdt(totalCommissionPoisha)}
            helperText="Calculated server-side"
            tone="positive"
            privacyMask
            isLoading={settlementsQuery.isLoading}
          />
        </div>
      ) : null}

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'partners', label: 'Partners', badge: partners.length },
          ...(canManagePartners
            ? [
                { id: 'agreements', label: 'Agreements', badge: agreements.length },
                { id: 'rules', label: 'Commission Rules', badge: rules.length },
              ]
            : []),
          { id: 'settlements', label: 'Settlements', badge: settlements.length },
        ]}
      />

      {tab === 'partners' ? (
        <div className={canManagePartners ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canManagePartners ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={partnerCols}
              rows={pagedPartners.pageRows}
              getRowId={(r) => r.id}
              isLoading={partnersQuery.isLoading}
              searchValue={partnerPager.search}
              onSearchChange={partnerPager.setSearch}
              searchPlaceholder="Search partner code, org, status..."
              page={partnerPager.page}
              totalPages={pagedPartners.totalPages}
              totalItems={pagedPartners.totalItems}
              onPageChange={partnerPager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'partners.csv',
                      ['Partner Code', 'Organization', 'DGDA License', 'Status'],
                      partners.map((r) => [r.partnerCode, r.organizationName || '', r.dgdaPharmacyLicense || '', r.onboardingStatus]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No partner pharmacies onboarded yet"
            />
          </div>
          {canManagePartners ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Onboard Partner Pharmacy</CardTitle>
                <CardDescription className="font-mono">POST /api/v1/partners</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="pt-org" label="Partner Organization" required>
                  <EntitySelect
                    id="pt-org"
                    endpoint="/organizations"
                    value={orgId}
                    onChange={setOrgId}
                    placeholder="Select organization..."
                  />
                </FormField>
                <FormField id="pt-code" label="Partner Code" required>
                  <Input id="pt-code" className="font-mono" value={partnerCode} onChange={(e) => setPartnerCode(e.target.value)} placeholder="PTR-DHK-01" />
                </FormField>
                <FormField id="pt-dgda" label="DGDA Pharmacy License No">
                  <Input id="pt-dgda" className="font-mono" value={dgdaLicense} onChange={(e) => setDgdaLicense(e.target.value)} />
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!orgId || !partnerCode}
                  onClick={() => onboardMutation.mutate()}
                  isLoading={onboardMutation.isPending}
                >
                  Submit Partner Profile
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {tab === 'agreements' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DataTable
              columns={agreementCols}
              rows={pagedAgreements.pageRows}
              getRowId={(r) => r.id}
              isLoading={agreementsQuery.isLoading}
              searchValue={agreementPager.search}
              onSearchChange={agreementPager.setSearch}
              searchPlaceholder="Search agreement #, partner, status..."
              page={agreementPager.page}
              totalPages={pagedAgreements.totalPages}
              totalItems={pagedAgreements.totalItems}
              onPageChange={agreementPager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'partner-agreements.csv',
                      ['Agreement #', 'Partner', 'Mode', 'Cycle Days', 'Status'],
                      agreements.map((r) => [r.agreementNumber, r.partnerCode || r.partnerId, r.fulfillmentMode, r.settlementCycleDays, r.status]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No partner agreements yet"
            />
          </div>
          <Card className="h-fit lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle>Create Agreement</CardTitle>
              <CardDescription className="font-mono">POST /api/v1/partners/agreements</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <FormField id="ag-pid" label="Partner" required>
                <EntitySelect<PartnerRow>
                  id="ag-pid"
                  endpoint="/partners"
                  value={agrPartnerId}
                  onChange={setAgrPartnerId}
                  placeholder="Select partner..."
                  mapItem={(p) => ({ value: p.id, label: p.partnerCode, sublabel: p.organizationName })}
                />
              </FormField>
              <FormField id="ag-mode" label="Fulfillment Mode" required>
                <Select
                  id="ag-mode"
                  value={agrMode}
                  onChange={(e) => setAgrMode(e.target.value)}
                  options={[
                    { value: 'PARTNER_DIRECT', label: 'Partner Direct' },
                    { value: 'WAREHOUSE_CONSIGNMENT', label: 'Warehouse Consignment' },
                    { value: 'HYBRID', label: 'Hybrid' },
                  ]}
                />
              </FormField>
              <FormField id="ag-cycle" label="Settlement Cycle (Days)" required>
                <Input id="ag-cycle" type="number" min={1} value={agrCycleDays} onChange={(e) => setAgrCycleDays(e.target.value)} />
              </FormField>
              <FormField id="ag-eff" label="Effective From" required>
                <Input id="ag-eff" type="date" value={agrEffectiveFrom} onChange={(e) => setAgrEffectiveFrom(e.target.value)} />
              </FormField>
              <Button
                variant="primary"
                className="w-full"
                disabled={!agrPartnerId.trim() || !agrEffectiveFrom}
                onClick={() => createAgreementMutation.mutate()}
                isLoading={createAgreementMutation.isPending}
              >
                Create Agreement
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === 'rules' ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <DataTable
              columns={ruleCols}
              rows={pagedRules.pageRows}
              getRowId={(r) => r.id}
              isLoading={rulesQuery.isLoading}
              searchValue={rulePager.search}
              onSearchChange={rulePager.setSearch}
              searchPlaceholder="Search partner, mode, rate..."
              page={rulePager.page}
              totalPages={pagedRules.totalPages}
              totalItems={pagedRules.totalItems}
              onPageChange={rulePager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'partner-commission-rules.csv',
                      ['Partner', 'Fulfillment Mode', 'Rate (%)', 'Effective From', 'Active'],
                      rules.map((r) => [r.partnerCode || r.partnerId, r.fulfillmentMode, r.commissionRatePct, r.effectiveFrom, r.isActive ? 'ACTIVE' : 'INACTIVE']),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No commission rules defined yet"
            />
          </div>
          <Card className="h-fit lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle>Create Commission Rule</CardTitle>
              <CardDescription className="font-mono">POST /api/v1/partners/commission-rules</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <FormField id="cr-pid" label="Partner" required>
                <EntitySelect<PartnerRow>
                  id="cr-pid"
                  endpoint="/partners"
                  value={rulePartnerId}
                  onChange={setRulePartnerId}
                  placeholder="Select partner..."
                  mapItem={(p) => ({ value: p.id, label: p.partnerCode, sublabel: p.organizationName })}
                />
              </FormField>
              <FormField id="cr-mode" label="Fulfillment Mode" required>
                <Select
                  id="cr-mode"
                  value={ruleMode}
                  onChange={(e) => setRuleMode(e.target.value)}
                  options={[
                    { value: 'PARTNER_DIRECT', label: 'Partner Direct' },
                    { value: 'WAREHOUSE_CONSIGNMENT', label: 'Warehouse Consignment' },
                  ]}
                />
              </FormField>
              <FormField id="cr-rate" label="Commission Rate (%)" required>
                <Input id="cr-rate" className="tabular-nums" value={ruleRatePct} onChange={(e) => setRuleRatePct(e.target.value)} />
              </FormField>
              <FormField id="cr-eff" label="Effective From" required>
                <Input id="cr-eff" type="date" value={ruleEffectiveFrom} onChange={(e) => setRuleEffectiveFrom(e.target.value)} />
              </FormField>
              <Button
                variant="primary"
                className="w-full"
                disabled={!rulePartnerId.trim() || !ruleRatePct.trim() || !ruleEffectiveFrom}
                onClick={() => createRuleMutation.mutate()}
                isLoading={createRuleMutation.isPending}
              >
                Add Commission Rule
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {tab === 'settlements' ? (
        <div className={canSettlePartners ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
          <div className={canSettlePartners ? 'lg:col-span-2' : undefined}>
            <DataTable
              columns={settlementCols}
              rows={pagedSettlements.pageRows}
              getRowId={(r) => r.id}
              isLoading={settlementsQuery.isLoading}
              searchValue={settlementPager.search}
              onSearchChange={settlementPager.setSearch}
              searchPlaceholder="Search settlement #, partner, status..."
              page={settlementPager.page}
              totalPages={pagedSettlements.totalPages}
              totalItems={pagedSettlements.totalItems}
              onPageChange={settlementPager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'partner-settlements.csv',
                      ['Settlement #', 'Partner', 'Period Start', 'Period End', 'Net Payable (BDT)', 'Status'],
                      settlements.map((r) => [r.settlementNumber, r.partnerCode || '', r.periodStart, r.periodEnd, r.netPayableAmount, r.status]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="No partner settlements generated yet"
            />
          </div>
          {canSettlePartners ? (
            <Card className="h-fit lg:sticky lg:top-20">
              <CardHeader>
                <CardTitle>Generate Partner Settlement (Idempotent)</CardTitle>
                <CardDescription>
                  Uses effective-dated commission rules on the backend; never auto-retried blindly.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <FormField id="st-pid" label="Partner" required>
                  <EntitySelect<PartnerRow>
                    id="st-pid"
                    endpoint="/partners"
                    value={settlePartnerId}
                    onChange={setSettlePartnerId}
                    placeholder="Select partner..."
                    mapItem={(p) => ({ value: p.id, label: p.partnerCode, sublabel: p.organizationName })}
                  />
                </FormField>
                <FormField id="st-start" label="Period Start" required>
                  <Input id="st-start" type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
                </FormField>
                <FormField id="st-end" label="Period End" required>
                  <Input id="st-end" type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
                </FormField>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={!settlePartnerId || !periodStart || !periodEnd}
                  onClick={() => generateSettlementMutation.mutate()}
                  isLoading={generateSettlementMutation.isPending}
                >
                  Generate Settlement Statement
                </Button>
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      <Dialog
        open={Boolean(editPartner)}
        onClose={() => setEditPartner(null)}
        title={`Edit Partner — ${editPartner?.partnerCode ?? ''}`}
        description="Update partner regulatory licenses or onboarding status."
        footer={
          <>
            <Button variant="outline" onClick={() => setEditPartner(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => updatePartnerMutation.mutate()}
              isLoading={updatePartnerMutation.isPending}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="ep-dgda" label="DGDA Pharmacy License">
            <Input id="ep-dgda" className="font-mono" value={editPartnerDgda} onChange={(e) => setEditPartnerDgda(e.target.value)} />
          </FormField>
          <FormField id="ep-trade" label="Trade License No">
            <Input id="ep-trade" className="font-mono" value={editPartnerTrade} onChange={(e) => setEditPartnerTrade(e.target.value)} />
          </FormField>
          <FormField id="ep-status" label="Onboarding Status" required>
            <Select
              id="ep-status"
              value={editPartnerStatus}
              onChange={(e) => setEditPartnerStatus(e.target.value)}
              options={[
                { value: 'APPLIED', label: 'Applied' },
                { value: 'UNDER_REVIEW', label: 'Under Review' },
                { value: 'APPROVED', label: 'Approved' },
                { value: 'REJECTED', label: 'Rejected' },
                { value: 'SUSPENDED', label: 'Suspended' },
              ]}
            />
          </FormField>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deactivatePartnerId)}
        onClose={() => setDeactivatePartnerId(null)}
        title="Suspend Partner Pharmacy?"
        description="Suspending blocks new partner fulfillment. Blocked if pending settlements or active fulfillments exist."
        confirmLabel="Suspend Partner"
        destructive
        isSubmitting={deactivatePartnerMutation.isPending}
        onConfirm={() => {
          if (deactivatePartnerId) deactivatePartnerMutation.mutate(deactivatePartnerId);
        }}
      />

      <Dialog
        open={Boolean(editAgreement)}
        onClose={() => setEditAgreement(null)}
        title={`Edit Agreement — ${editAgreement?.agreementNumber ?? ''}`}
        description="Update fulfillment mode, settlement cycle, status, or summary."
        footer={
          <>
            <Button variant="outline" onClick={() => setEditAgreement(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => updateAgreementMutation.mutate()}
              isLoading={updateAgreementMutation.isPending}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="ea-mode" label="Fulfillment Mode" required>
            <Select
              id="ea-mode"
              value={editAgrMode}
              onChange={(e) => setEditAgrMode(e.target.value)}
              options={[
                { value: 'PARTNER_DIRECT', label: 'Partner Direct' },
                { value: 'WAREHOUSE_CONSIGNMENT', label: 'Warehouse Consignment' },
                { value: 'HYBRID', label: 'Hybrid' },
              ]}
            />
          </FormField>
          <FormField id="ea-cycle" label="Settlement Cycle (Days)" required>
            <Input id="ea-cycle" type="number" min={1} value={editAgrCycleDays} onChange={(e) => setEditAgrCycleDays(e.target.value)} />
          </FormField>
          <FormField id="ea-status" label="Status" required>
            <Select
              id="ea-status"
              value={editAgrStatus}
              onChange={(e) => setEditAgrStatus(e.target.value)}
              options={[
                { value: 'DRAFT', label: 'Draft' },
                { value: 'ACTIVE', label: 'Active' },
                { value: 'EXPIRED', label: 'Expired' },
                { value: 'TERMINATED', label: 'Terminated' },
              ]}
            />
          </FormField>
          <FormField id="ea-terms" label="Terms Summary">
            <Input id="ea-terms" value={editAgrTerms} onChange={(e) => setEditAgrTerms(e.target.value)} />
          </FormField>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(terminateAgreementId)}
        onClose={() => setTerminateAgreementId(null)}
        title="Terminate Partner Agreement?"
        description="Terminating sets the agreement status to TERMINATED and records an audit entry."
        confirmLabel="Terminate Agreement"
        destructive
        isSubmitting={terminateAgreementMutation.isPending}
        onConfirm={() => {
          if (terminateAgreementId) terminateAgreementMutation.mutate(terminateAgreementId);
        }}
      />

      <Dialog
        open={Boolean(editRule)}
        onClose={() => setEditRule(null)}
        title="Edit Commission Rule"
        description="Adjust fulfillment mode, commission percentage, or active state."
        footer={
          <>
            <Button variant="outline" onClick={() => setEditRule(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => updateRuleMutation.mutate()}
              isLoading={updateRuleMutation.isPending}
            >
              Save Changes
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <FormField id="ecr-mode" label="Fulfillment Mode" required>
            <Select
              id="ecr-mode"
              value={editRuleMode}
              onChange={(e) => setEditRuleMode(e.target.value)}
              options={[
                { value: 'PARTNER_DIRECT', label: 'Partner Direct' },
                { value: 'WAREHOUSE_CONSIGNMENT', label: 'Warehouse Consignment' },
              ]}
            />
          </FormField>
          <FormField id="ecr-rate" label="Commission Rate (%)" required>
            <Input id="ecr-rate" className="tabular-nums" value={editRuleRatePct} onChange={(e) => setEditRuleRatePct(e.target.value)} />
          </FormField>
          <FormField id="ecr-active" label="State" required>
            <Select
              id="ecr-active"
              value={editRuleActive}
              onChange={(e) => setEditRuleActive(e.target.value)}
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ]}
            />
          </FormField>
        </div>
      </Dialog>

      <ConfirmationDialog
        open={Boolean(deactivateRuleId)}
        onClose={() => setDeactivateRuleId(null)}
        title="Deactivate Commission Rule?"
        description="Deactivating sets isActive=false and stamps effectiveTo if unset."
        confirmLabel="Deactivate Rule"
        destructive
        isSubmitting={deactivateRuleMutation.isPending}
        onConfirm={() => {
          if (deactivateRuleId) deactivateRuleMutation.mutate(deactivateRuleId);
        }}
      />

      <ConfirmationDialog
        open={Boolean(approveSettlementId)}
        onClose={() => setApproveSettlementId(null)}
        title="Approve Partner Settlement?"
        description="Approving locks the settlement statement and triggers payable accounting entries."
        confirmLabel="Confirm Settlement Approval"
        isSubmitting={approveSettlementMutation.isPending}
        onConfirm={() => {
          if (approveSettlementId) approveSettlementMutation.mutate(approveSettlementId);
        }}
      />

      <ConfirmationDialog
        open={Boolean(rejectPartnerId)}
        onClose={() => setRejectPartnerId(null)}
        title="Reject Partner Application?"
        description="Marks the partner profile as REJECTED and logs an audit entry."
        confirmLabel="Reject Partner"
        destructive
        requireReason
        reasonLabel="Rejection reason"
        isSubmitting={rejectPartnerMutation.isPending}
        onConfirm={(reason) => {
          if (rejectPartnerId) rejectPartnerMutation.mutate({ id: rejectPartnerId, reason });
        }}
      />

      <Dialog
        open={Boolean(detailSettlementId)}
        onClose={() => setDetailSettlementId(null)}
        title={`Settlement Lines — ${settlementDetailQuery.data?.data?.settlementNumber ?? ''}`}
        description="Fulfillment-level gross sales, commission, and net payable breakdown."
        className="max-w-2xl"
      >
        {settlementDetailQuery.isLoading ? (
          <p className="text-xs text-[var(--text-secondary)]">Loading settlement lines...</p>
        ) : (
          <div className="max-h-[60vh] space-y-2 overflow-y-auto text-xs">
            {(settlementDetailQuery.data?.data?.lines ?? []).map((ln) => (
              <div
                key={ln.id}
                className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2"
              >
                <div>
                  <p className="font-mono font-semibold text-[var(--text-primary)]">
                    {ln.fulfillmentNumber || ln.id.slice(0, 8)}
                  </p>
                  <p className="text-[var(--text-secondary)]">
                    Gross: {ln.grossAmount} • Comm ({ln.commissionRatePct}%): {ln.commissionAmount} • By: {ln.collectedBy}
                  </p>
                </div>
                <MoneyDisplay amount={ln.netLineAmount} className="tabular-nums font-semibold" />
              </div>
            ))}
          </div>
        )}
      </Dialog>

      <Dialog
        open={Boolean(markPaidSettlementId)}
        onClose={() => setMarkPaidSettlementId(null)}
        title="Mark Settlement Paid"
        description="Transitions settlement to PAID and emits PartnerSettlementPaid for accounting."
        footer={
          <>
            <Button variant="outline" onClick={() => setMarkPaidSettlementId(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => markPaidMutation.mutate()}
              isLoading={markPaidMutation.isPending}
            >
              Confirm Paid
            </Button>
          </>
        }
      >
        <FormField id="mp-ref" label="Bank / EFT Payment Reference">
          <Input id="mp-ref" className="font-mono" value={markPaidRef} onChange={(e) => setMarkPaidRef(e.target.value)} placeholder="EFT-2026-0092" />
        </FormField>
      </Dialog>
    </div>
  );
}

export default function ErpPartnersPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          anyOf: [CAPABILITIES.PARTNERS_MANAGE, CAPABILITIES.PARTNERS_APPROVE, CAPABILITIES.PARTNERS_SETTLE],
        },
        allowedScopes: ['PARTNER', 'ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="partners:manage OR partners:approve OR partners:settle"
    >
      <ErpPartnersContent />
    </RouteGuard>
  );
}
