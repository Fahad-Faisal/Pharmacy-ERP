'use client';

import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, ExternalLink, FileLock2, Plus, Trash2 } from 'lucide-react';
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
import { apiRequest } from '@/lib/api/client';
import type { PrescriptionRecord } from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { usePaginated } from '@/lib/hooks/use-paginated';
import { downloadCsv } from '@/lib/utilities/csv-export';
import { extractMeta } from '@/features/ops-supply/table-helpers';
import { formatDateTime } from '@/lib/formatting/date';
import { useAuth } from '@/providers/auth-provider';
import { useToast } from '@/components/ui/toast';

interface VerifiedItemDraft {
  productId: string;
  prescribedName: string;
  dosageInstructions: string;
  prescribedQty: string;
}

interface PrescriptionDetail extends PrescriptionRecord {
  items?: Array<{
    id: string;
    productId?: string | null;
    prescribedName: string;
    dosageInstructions?: string | null;
    prescribedQty: string;
    dispensedQty?: string;
  }>;
}

function ErpPrescriptionsContent() {
  const { activeScope, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const scopeKey = { orgId: activeScope.organizationId, locId: activeScope.locationId };

  const [tab, setTab] = React.useState('queue');
  const queuePager = usePaginated({ initialLimit: 20 });
  const browsePager = usePaginated({ initialLimit: 20 });
  const [selectedRxId, setSelectedRxId] = React.useState<string>('');
  const [decision, setDecision] = React.useState<'APPROVED' | 'REJECTED' | 'CLARIFICATION_REQUESTED'>('APPROVED');
  const [validUntil, setValidUntil] = React.useState('');
  const [reviewNotes, setReviewNotes] = React.useState('');
  const [rejectionReason, setRejectionReason] = React.useState('');
  const [signedUrl, setSignedUrl] = React.useState<string | null>(null);
  const [draftsByRxId, setDraftsByRxId] = React.useState<Record<string, VerifiedItemDraft[]>>({});

  const queueQuery = useQuery({
    queryKey: queryKeys.prescriptions.queue(scopeKey, queuePager.queryParams),
    queryFn: () =>
      apiRequest<{ items?: PrescriptionRecord[]; meta?: { totalItems?: number; totalPages?: number } } | PrescriptionRecord[]>('/prescriptions/queue', {
        query: queuePager.queryParams,
        scope: activeScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const browseQuery = useQuery({
    queryKey: ['prescriptions', 'all', scopeKey, browsePager.queryParams] as const,
    queryFn: () =>
      apiRequest<{ items?: PrescriptionRecord[]; meta?: { totalItems?: number; totalPages?: number } } | PrescriptionRecord[]>('/prescriptions', {
        query: browsePager.queryParams,
        scope: activeScope,
      }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const detailQuery = useQuery({
    queryKey: queryKeys.prescriptions.detail(selectedRxId),
    queryFn: () => apiRequest<PrescriptionDetail>(`/prescriptions/${selectedRxId}`, { scope: activeScope }),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: Boolean(selectedRxId),
  });

  const activeRx = detailQuery.data?.data;

  const verifiedItems: VerifiedItemDraft[] = React.useMemo(() => {
    if (!activeRx) return [];
    if (draftsByRxId[activeRx.id]) return draftsByRxId[activeRx.id]!;
    return (activeRx.items ?? []).map((it) => ({
      productId: it.productId || '',
      prescribedName: it.prescribedName || '',
      dosageInstructions: it.dosageInstructions || '',
      prescribedQty: it.prescribedQty || '1',
    }));
  }, [activeRx, draftsByRxId]);

  const setVerifiedItems = (updater: (prev: VerifiedItemDraft[]) => VerifiedItemDraft[]) => {
    if (!activeRx) return;
    setDraftsByRxId((prev) => {
      const current =
        prev[activeRx.id] ??
        (activeRx.items ?? []).map((it) => ({
          productId: it.productId || '',
          prescribedName: it.prescribedName || '',
          dosageInstructions: it.dosageInstructions || '',
          prescribedQty: it.prescribedQty || '1',
        }));
      return { ...prev, [activeRx.id]: updater(current) };
    });
  };

  const signedUrlMutation = useMutation({
    mutationFn: (docId: string) =>
      apiRequest<{ signedUrl: string }>(`/prescriptions/${selectedRxId}/documents/${docId}/signed-url`, {
        scope: activeScope,
      }),
    onSuccess: (res) => setSignedUrl(res.data?.signedUrl ?? null),
    onError: (e) => toast({ variant: 'error', title: 'Document access failed', description: e instanceof Error ? e.message : '' }),
  });

  const reviewMutation = useMutation({
    mutationFn: () => {
      const cleanedItems = verifiedItems
        .filter((it) => it.prescribedName.trim() && it.prescribedQty.trim())
        .map((it) => ({
          productId: it.productId.trim() || undefined,
          prescribedName: it.prescribedName.trim(),
          dosageInstructions: it.dosageInstructions.trim() || undefined,
          prescribedQty: it.prescribedQty.trim(),
        }));
      return apiRequest(`/prescriptions/${selectedRxId}/review`, {
        method: 'POST',
        body: {
          decision,
          validUntil: validUntil || undefined,
          reviewNotes: reviewNotes.trim() || undefined,
          rejectionReason: decision !== 'APPROVED' ? rejectionReason.trim() || undefined : undefined,
          ...(cleanedItems.length > 0 ? { verifiedItems: cleanedItems } : {}),
        },
        scope: activeScope,
      });
    },
    onSuccess: () => {
      setSignedUrl(null);
      setReviewNotes('');
      setRejectionReason('');
      void queryClient.invalidateQueries({ queryKey: ['prescriptions'] });
      toast({ variant: 'success', title: `Prescription marked ${decision}` });
    },
    onError: (e) => toast({ variant: 'error', title: 'Review failed', description: e instanceof Error ? e.message : '' }),
  });

  const queue: PrescriptionRecord[] = Array.isArray(queueQuery.data?.data)
    ? queueQuery.data.data
    : (queueQuery.data?.data?.items ?? []);

  const allPrescriptions: PrescriptionRecord[] = Array.isArray(browseQuery.data?.data)
    ? browseQuery.data.data
    : (browseQuery.data?.data?.items ?? []);

  const columns: DataTableColumn<PrescriptionRecord>[] = [
    {
      id: 'num',
      header: 'Prescription',
      accessor: (r) => <span className="font-mono text-xs">{r.prescriptionNumber || r.id.slice(0, 8)}</span>,
    },
    { id: 'prescriber', header: 'Prescriber / Facility', accessor: (r) => r.prescriberName || r.facilityName || '—' },
    {
      id: 'status',
      header: 'Status',
      accessor: (r) => (
        <Badge
          variant={
            r.status === 'APPROVED' || r.status === 'DISPENSED'
              ? 'positive'
              : r.status === 'REJECTED' || r.status === 'EXPIRED'
                ? 'danger'
                : 'warning'
          }
        >
          {r.status}
        </Badge>
      ),
    },
    { id: 'created', header: 'Submitted', accessor: (r) => <span className="tabular-nums">{formatDateTime(r.createdAt)}</span> },
    {
      id: 'act',
      header: 'Action',
      accessor: (r) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setSelectedRxId(r.id);
            setSignedUrl(null);
          }}
        >
          Inspect
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
            Pharmacist Prescription Review Queue
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Strictly restricted to licensed pharmacists holding explicit{' '}
            <code className="font-mono">prescriptions:review AND prescriptions:read</code> capabilities. Zero caching of PHI
            or signed URLs.
          </p>
        </div>
        <Badge variant="warning" className="tabular-nums">
          {queue.length} Pending Review
        </Badge>
      </div>

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'queue', label: 'Review Queue', badge: queue.length },
          { id: 'all', label: 'All Prescriptions', badge: allPrescriptions.length },
        ]}
      />

      <div className={activeRx ? 'grid grid-cols-1 gap-5 lg:grid-cols-3' : 'space-y-4'}>
        <div className={activeRx ? 'lg:col-span-2' : undefined}>
          {tab === 'queue' ? (
            <DataTable
              columns={columns}
              rows={queue}
              getRowId={(r) => r.id}
              isLoading={queueQuery.isLoading}
              page={queuePager.page}
              totalPages={extractMeta(queueQuery.data?.data)?.totalPages ?? 1}
              totalItems={extractMeta(queueQuery.data?.data)?.totalItems ?? queue.length}
              onPageChange={queuePager.setPage}
              toolbarExtra={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    downloadCsv(
                      'prescriptions-queue.csv',
                      ['Prescription #', 'Prescriber', 'Status', 'Submitted'],
                      queue.map((r) => [r.prescriptionNumber || r.id, r.prescriberName || r.facilityName || '', r.status, r.createdAt]),
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                </Button>
              }
              emptyTitle="Review queue is empty"
              emptyDescription="Pending prescriptions requiring licensed pharmacist review appear here."
            />
          ) : (
            <DataTable
              columns={columns}
              rows={allPrescriptions}
              getRowId={(r) => r.id}
              isLoading={browseQuery.isLoading}
              searchValue={browsePager.search}
              onSearchChange={browsePager.setSearch}
              searchPlaceholder="Search RX #, prescriber, facility..."
              page={browsePager.page}
              totalPages={extractMeta(browseQuery.data?.data)?.totalPages ?? 1}
              totalItems={extractMeta(browseQuery.data?.data)?.totalItems ?? allPrescriptions.length}
              onPageChange={browsePager.setPage}
              toolbarExtra={
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-48">
                    <Select
                      aria-label="Filter prescription status"
                      value={browsePager.status}
                      onChange={(e) => browsePager.setStatus(e.target.value)}
                      options={[
                        { value: '', label: 'All Statuses' },
                        { value: 'UPLOADED', label: 'Uploaded' },
                        { value: 'IN_REVIEW', label: 'In Review' },
                        { value: 'CLARIFICATION_REQUESTED', label: 'Clarification Requested' },
                        { value: 'APPROVED', label: 'Approved' },
                        { value: 'DISPENSED', label: 'Dispensed' },
                        { value: 'REJECTED', label: 'Rejected' },
                        { value: 'EXPIRED', label: 'Expired / Withdrawn' },
                      ]}
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      downloadCsv(
                        'prescriptions.csv',
                        ['Prescription #', 'Prescriber', 'Status', 'Submitted'],
                        allPrescriptions.map((r) => [r.prescriptionNumber || r.id, r.prescriberName || r.facilityName || '', r.status, r.createdAt]),
                      )
                    }
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export CSV
                  </Button>
                </div>
              }
              emptyTitle="No prescriptions match current filters"
            />
          )}
        </div>

        {activeRx ? (
          <Card className="h-fit lg:sticky lg:top-20">
            <CardHeader>
              <CardTitle className="font-mono">
                Clinical Review — {activeRx.prescriptionNumber || activeRx.id.slice(0, 8)}
              </CardTitle>
              <CardDescription>
                Every document view and clinical decision is logged to the append-only audit trail.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <FileLock2 className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                  Private Prescription Documents
                </p>
                {(activeRx.documents ?? []).map((doc) => (
                  <div
                    key={doc.id}
                    className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5"
                  >
                    <span className="font-mono text-xs text-[var(--text-primary)]">{doc.mimeType}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => signedUrlMutation.mutate(doc.id)}
                      isLoading={signedUrlMutation.isPending}
                    >
                      Open Link (300s)
                    </Button>
                  </div>
                ))}
                {signedUrl ? (
                  <a
                    href={signedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-primary)] underline"
                  >
                    View Prescription Document <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null}
              </div>

              {hasPermission(CAPABILITIES.PRESCRIPTIONS_REVIEW) ? (
                <div className="space-y-3 border-t border-[var(--border-subtle)] pt-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                        Verified Prescribed Items ({verifiedItems.length})
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setVerifiedItems((prev) => [
                            ...prev,
                            { productId: '', prescribedName: '', dosageInstructions: '', prescribedQty: '1' },
                          ])
                        }
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add Item
                      </Button>
                    </div>
                    {verifiedItems.map((item, idx) => (
                      <div
                        key={idx}
                        className="space-y-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <Input
                            aria-label={`Item ${idx + 1} medicine name`}
                            placeholder="Prescribed medicine name"
                            value={item.prescribedName}
                            onChange={(e) =>
                              setVerifiedItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, prescribedName: e.target.value } : row,
                                ),
                              )
                            }
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label="Remove item"
                            onClick={() =>
                              setVerifiedItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            aria-label={`Item ${idx + 1} quantity`}
                            className="tabular-nums"
                            placeholder="Qty (e.g. 10)"
                            value={item.prescribedQty}
                            onChange={(e) =>
                              setVerifiedItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, prescribedQty: e.target.value } : row,
                                ),
                              )
                            }
                          />
                          <EntitySelect
                            aria-label={`Item ${idx + 1} product`}
                            endpoint="/catalog/products"
                            serverSearch
                            placeholder="Select catalog product"
                            value={item.productId}
                            onChange={(val) =>
                              setVerifiedItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, productId: val } : row,
                                ),
                              )
                            }
                          />
                        </div>
                        <Input
                          aria-label={`Item ${idx + 1} dosage`}
                          placeholder="Dosage instructions"
                          value={item.dosageInstructions}
                          onChange={(e) =>
                            setVerifiedItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, dosageInstructions: e.target.value } : row,
                              ),
                            )
                          }
                        />
                      </div>
                    ))}
                  </div>

                  <FormField id="rx-decision" label="Pharmacist Decision" required>
                    <Select
                      id="rx-decision"
                      value={decision}
                      onChange={(e) =>
                        setDecision(
                          e.target.value as 'APPROVED' | 'REJECTED' | 'CLARIFICATION_REQUESTED',
                        )
                      }
                      options={[
                        { value: 'APPROVED', label: 'Approve for Dispensing' },
                        { value: 'CLARIFICATION_REQUESTED', label: 'Request Clarification' },
                        { value: 'REJECTED', label: 'Reject Prescription' },
                      ]}
                    />
                  </FormField>
                  <FormField id="rx-valid" label="Valid Until Date">
                    <Input id="rx-valid" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
                  </FormField>
                  <FormField id="rx-notes" label="Clinical Review Notes">
                    <Input id="rx-notes" value={reviewNotes} onChange={(e) => setReviewNotes(e.target.value)} />
                  </FormField>
                  {decision !== 'APPROVED' ? (
                    <FormField id="rx-reject" label="Rejection / Clarification Reason" required>
                      <Input
                        id="rx-reject"
                        value={rejectionReason}
                        onChange={(e) => setRejectionReason(e.target.value)}
                      />
                    </FormField>
                  ) : null}
                  <Button
                    variant={decision === 'REJECTED' ? 'danger' : 'primary'}
                    className="w-full"
                    onClick={() => reviewMutation.mutate()}
                    isLoading={reviewMutation.isPending}
                  >
                    Record Pharmacist Decision
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

export default function ErpPrescriptionsPage() {
  return (
    <RouteGuard
      predicate={{
        capability: { allOf: [CAPABILITIES.PRESCRIPTIONS_REVIEW, CAPABILITIES.PRESCRIPTIONS_READ] },
        allowedScopes: ['ORGANIZATION', 'GLOBAL_ADMIN'],
        denyCustomerOnly: true,
      }}
      requiredLabel="prescriptions:review AND prescriptions:read (no admin bypass)"
    >
      <ErpPrescriptionsContent />
    </RouteGuard>
  );
}
