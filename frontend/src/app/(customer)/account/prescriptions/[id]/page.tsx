'use client';

import * as React from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ExternalLink, FileLock2, RefreshCw, Trash2 } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormField } from '@/components/ui/form-field';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/feedback/error-state';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { FileUpload } from '@/components/shared/file-upload';
import { apiRequest } from '@/lib/api/client';
import type { PrescriptionRecord } from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { formatDate } from '@/lib/formatting/date';
import { useToast } from '@/components/ui/toast';

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] || '' : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read prescription file.'));
    reader.readAsDataURL(file);
  });
}

function CustomerPrescriptionDetailContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const rxId = params.id;
  const { toast } = useToast();
  const [signedUrl, setSignedUrl] = React.useState<string | null>(null);
  const [withdrawOpen, setWithdrawOpen] = React.useState(false);
  const [resubmitFile, setResubmitFile] = React.useState<File | null>(null);
  const [resubmitNotes, setResubmitNotes] = React.useState('');

  const rxQuery = useQuery({
    queryKey: queryKeys.prescriptions.detail(rxId),
    queryFn: () => apiRequest<PrescriptionRecord>(`/prescriptions/${rxId}`),
    ...SENSITIVE_QUERY_OPTIONS,
    enabled: Boolean(rxId),
  });

  const signedUrlMutation = useMutation({
    mutationFn: (docId: string) =>
      apiRequest<{ signedUrl: string; expiresInSeconds?: number }>(
        `/prescriptions/${rxId}/documents/${docId}/signed-url`,
      ),
    onSuccess: (res) => {
      if (res.data?.signedUrl) {
        setSignedUrl(res.data.signedUrl);
      }
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Unable to fetch signed URL',
        description: err instanceof Error ? err.message : 'Access denied or expired.',
      });
    },
  });

  const withdrawMutation = useMutation({
    mutationFn: () => apiRequest(`/prescriptions/${rxId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setWithdrawOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['prescriptions'] });
      toast({ variant: 'success', title: 'Prescription withdrawn' });
      router.push('/account/prescriptions');
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Unable to withdraw prescription',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  const resubmitMutation = useMutation({
    mutationFn: async () => {
      const fileContentBase64 = resubmitFile ? await readFileAsBase64(resubmitFile) : undefined;
      return apiRequest(`/prescriptions/${rxId}/resubmit`, {
        method: 'POST',
        body: {
          notes: resubmitNotes.trim() || undefined,
          mimeType: resubmitFile?.type,
          fileContentBase64,
        },
      });
    },
    onSuccess: () => {
      setResubmitFile(null);
      setResubmitNotes('');
      void queryClient.invalidateQueries({ queryKey: queryKeys.prescriptions.detail(rxId) });
      toast({ variant: 'success', title: 'Prescription resubmitted for pharmacist review' });
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Resubmission failed',
        description: err instanceof Error ? err.message : 'Request failed.',
      });
    },
  });

  if (rxQuery.isLoading) {
    return <Skeleton className="h-56 w-full" />;
  }

  if (rxQuery.isError || !rxQuery.data?.data) {
    return (
      <ErrorState
        title="Prescription unavailable"
        description={rxQuery.error instanceof Error ? rxQuery.error.message : 'Unable to load.'}
        onRetry={() => void rxQuery.refetch()}
      />
    );
  }

  const rx = rxQuery.data.data;
  const canWithdraw =
    rx.status === 'SUBMITTED' ||
    rx.status === 'PENDING_REVIEW' ||
    rx.status === 'CLARIFICATION_REQUESTED';
  const needsClarification = rx.status === 'CLARIFICATION_REQUESTED';

  return (
    <div className="space-y-6">
      <Link
        href="/account/prescriptions"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--brand-primary)] hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to Prescriptions
      </Link>

      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="font-mono text-lg text-[var(--text-primary)]">
                Prescription {rx.prescriptionNumber || rx.id.slice(0, 8)}
              </CardTitle>
              <CardDescription className="text-xs text-[var(--text-secondary)]">
                Private clinical record — never cached publicly or exposed to delivery staff.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant={
                  rx.status === 'APPROVED'
                    ? 'success'
                    : rx.status === 'REJECTED'
                      ? 'danger'
                      : 'warning'
                }
                className="rounded-full"
              >
                {rx.status}
              </Badge>
              {canWithdraw ? (
                <Button variant="danger" size="sm" className="rounded-full" onClick={() => setWithdrawOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Withdraw
                </Button>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">Prescriber</dt>
              <dd className="font-semibold text-[var(--text-primary)]">{rx.prescriberName || '—'}</dd>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">Facility</dt>
              <dd className="font-semibold text-[var(--text-primary)]">{rx.facilityName || '—'}</dd>
            </div>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
              <dt className="text-xs text-[var(--text-secondary)]">Valid Until</dt>
              <dd className="font-semibold text-[var(--text-primary)]">{formatDate(rx.validUntil)}</dd>
            </div>
          </dl>

          {rx.rejectionReason ? (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              <strong>Pharmacist Rejection / Clarification Note:</strong> {rx.rejectionReason}
            </div>
          ) : null}

          {needsClarification ? (
            <div className="space-y-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                Resubmit Clarification to Pharmacist
              </h2>
              <FormField id="rx-resub-notes" label="Clarification Notes">
                <Input
                  id="rx-resub-notes"
                  className="text-xs"
                  value={resubmitNotes}
                  onChange={(e) => setResubmitNotes(e.target.value)}
                  placeholder="Provide dosage/doctor clarification or attach a clearer image..."
                />
              </FormField>
              <FileUpload
                id="rx-resub-file"
                label="Updated Prescription Document (optional)"
                onFileSelected={setResubmitFile}
                maxBytes={10 * 1024 * 1024}
              />
              <Button
                variant="primary"
                size="sm"
                className="rounded-full"
                disabled={!resubmitNotes.trim() && !resubmitFile}
                isLoading={resubmitMutation.isPending}
                onClick={() => resubmitMutation.mutate()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Resubmit for Pharmacist Review
              </Button>
            </div>
          ) : null}

          <div className="space-y-2 border-t border-[var(--border-subtle)] pt-4">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-[var(--text-primary)]">
              <FileLock2 className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
              Private Prescription Documents
            </h2>
            {(rx.documents ?? []).length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">No attached documents listed.</p>
            ) : (
              (rx.documents ?? []).map((doc) => (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
                >
                  <span className="font-mono text-xs text-[var(--text-primary)]">{doc.mimeType}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    onClick={() => signedUrlMutation.mutate(doc.id)}
                    isLoading={signedUrlMutation.isPending}
                  >
                    Generate Short-Lived View Link
                  </Button>
                </div>
              ))
            )}
            {signedUrl ? (
              <div className="rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/10 p-3 text-xs">
                <p className="font-semibold text-[var(--text-primary)]">
                  Short-lived signed URL ready (expires automatically):
                </p>
                <a
                  href={signedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex items-center gap-1 font-semibold text-[var(--brand-primary)] underline"
                >
                  Open Private Prescription Document
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <ConfirmationDialog
        open={withdrawOpen}
        onClose={() => setWithdrawOpen(false)}
        title="Withdraw pending prescription?"
        description="Withdraws this prescription from the pharmacist review queue."
        confirmLabel="Withdraw Prescription"
        destructive
        isSubmitting={withdrawMutation.isPending}
        onConfirm={() => withdrawMutation.mutate()}
      />
    </div>
  );
}

export default function CustomerPrescriptionDetailPage() {
  return (
    <RouteGuard
      predicate={{
        capability: {
          allOf: [CAPABILITIES.PRESCRIPTIONS_READ, CAPABILITIES.PRESCRIPTIONS_UPLOAD],
        },
        allowedScopes: ['SELF'],
      }}
      requiredLabel="prescriptions:read AND prescriptions:upload (SELF scope)"
    >
      <CustomerPrescriptionDetailContent />
    </RouteGuard>
  );
}
