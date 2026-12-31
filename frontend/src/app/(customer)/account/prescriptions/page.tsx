'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { RouteGuard } from '@/components/shared/route-guard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/feedback/empty-state';
import { FileUpload } from '@/components/shared/file-upload';
import { apiRequest } from '@/lib/api/client';
import type { PatientRecord, PrescriptionRecord } from '@/lib/api/contracts/types';
import { CAPABILITIES } from '@/lib/permissions/capabilities';
import { queryKeys, SENSITIVE_QUERY_OPTIONS } from '@/lib/query/query-client';
import { formatDateTime } from '@/lib/formatting/date';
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

function CustomerPrescriptionsContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [patientId, setPatientId] = React.useState('');
  const [prescriberName, setPrescriberName] = React.useState('');
  const [prescriberBmdcNo, setPrescriberBmdcNo] = React.useState('');
  const [facilityName, setFacilityName] = React.useState('');
  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);

  const patientsQuery = useQuery({
    queryKey: queryKeys.customers.patients(),
    queryFn: () => apiRequest<PatientRecord[]>('/customers/me/patients'),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const myPrescriptionsQuery = useQuery({
    queryKey: ['prescriptions', 'mine', { page: 1, limit: 20 }] as const,
    queryFn: () =>
      apiRequest<{ items?: PrescriptionRecord[] } | PrescriptionRecord[]>('/prescriptions', {
        query: { page: 1, limit: 20 },
      }),
    ...SENSITIVE_QUERY_OPTIONS,
  });

  const patients = Array.isArray(patientsQuery.data?.data) ? patientsQuery.data.data : [];
  const prescriptions: PrescriptionRecord[] = Array.isArray(myPrescriptionsQuery.data?.data)
    ? myPrescriptionsQuery.data.data
    : (myPrescriptionsQuery.data?.data?.items ?? []);

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!patientId) throw new Error('Select a patient profile first.');
      if (!selectedFile) throw new Error('Attach a prescription image or PDF (max 10 MB).');
      const fileContentBase64 = await readFileAsBase64(selectedFile);
      return apiRequest<PrescriptionRecord>('/prescriptions', {
        method: 'POST',
        body: {
          patientId,
          prescriberName: prescriberName.trim() || undefined,
          prescriberBmdcNo: prescriberBmdcNo.trim() || undefined,
          facilityName: facilityName.trim() || undefined,
          mimeType: selectedFile.type,
          fileContentBase64,
        },
      });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['prescriptions', 'mine'] });
      toast({
        variant: 'success',
        title: 'Prescription uploaded for pharmacist review',
        description: 'A licensed CareGrid pharmacist will review your prescription.',
      });
      if (res.data?.id) {
        router.push(`/account/prescriptions/${res.data.id}`);
      }
    },
    onError: (err) => {
      toast({
        variant: 'error',
        title: 'Prescription upload failed',
        description: err instanceof Error ? err.message : 'Unable to upload prescription.',
      });
    },
  });

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          My Prescriptions
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          Prescriptions are stored in private encrypted storage and accessed strictly via
          short-lived signed URLs by you and authorized licensed pharmacists.
        </p>
      </div>

      {/* Upload Form */}
      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <CardTitle className="flex items-center gap-2 text-[var(--text-primary)]">
            <ShieldCheck className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
            Upload New Prescription
          </CardTitle>
          <CardDescription className="text-xs text-[var(--text-secondary)]">
            Accepted formats: JPEG, PNG, WebP, or PDF up to 10 MB. No automated approval—human
            pharmacist verification is mandatory.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <FormField id="rx-patient" label="Patient Profile" required>
            <Select
              id="rx-patient"
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              options={[
                {
                  value: '',
                  label: patients.length
                    ? 'Select patient...'
                    : 'Add a patient profile in Account Overview first',
                },
                ...patients.map((p) => ({
                  value: p.id,
                  label: `${p.fullName} (${p.relationshipToCustomer})`,
                })),
              ]}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <FormField id="rx-doctor" label="Prescriber Name">
              <Input
                id="rx-doctor"
                className="text-xs"
                value={prescriberName}
                onChange={(e) => setPrescriberName(e.target.value)}
                placeholder="Dr. ..."
              />
            </FormField>
            <FormField id="rx-bmdc" label="BMDC Registration No">
              <Input
                id="rx-bmdc"
                className="font-mono text-xs"
                value={prescriberBmdcNo}
                onChange={(e) => setPrescriberBmdcNo(e.target.value)}
                placeholder="e.g. A-12345"
              />
            </FormField>
            <FormField id="rx-facility" label="Hospital / Clinic">
              <Input
                id="rx-facility"
                className="text-xs"
                value={facilityName}
                onChange={(e) => setFacilityName(e.target.value)}
                placeholder="e.g. Dhaka Medical College Hospital"
              />
            </FormField>
          </div>

          <FileUpload
            id="rx-doc-upload"
            label="Prescription Document (Private)"
            onFileSelected={setSelectedFile}
            maxBytes={10 * 1024 * 1024}
          />

          <Button
            variant="primary"
            className="rounded-full bg-[var(--brand-primary)] px-5 py-2 text-xs font-bold text-white hover:bg-[var(--brand-primary-dark)]"
            onClick={() => uploadMutation.mutate()}
            isLoading={uploadMutation.isPending}
            disabled={!patientId || !selectedFile}
          >
            Upload for Pharmacist Review
          </Button>
        </CardContent>
      </Card>

      {/* Live SELF-Scoped Customer Prescription History (GET /api/v1/prescriptions) */}
      <Card className="rounded-2xl border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <CardHeader className="border-[var(--border-subtle)]">
          <CardTitle className="text-[var(--text-primary)]">Submitted Prescriptions</CardTitle>
          <CardDescription className="text-xs text-[var(--text-secondary)]">
            Strictly scoped to your authenticated customer account (zero browser caching).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {myPrescriptionsQuery.isLoading ? (
            <Skeleton className="h-24 w-full rounded-xl" />
          ) : prescriptions.length === 0 ? (
            <EmptyState
              title="No prescriptions uploaded yet"
              description="Upload a prescription above to begin pharmacist verification."
            />
          ) : (
            prescriptions.map((rx) => (
              <div
                key={rx.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-[var(--text-primary)]">
                      {rx.prescriptionNumber || rx.id.slice(0, 8)}
                    </span>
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
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {[rx.prescriberName, rx.facilityName].filter(Boolean).join(' • ') ||
                      'Uploaded document'}{' '}
                    • {formatDateTime(rx.createdAt)}
                  </p>
                </div>
                <Link href={`/account/prescriptions/${rx.id}`}>
                  <Button variant="outline" size="sm" className="rounded-full">
                    View Details
                  </Button>
                </Link>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function CustomerPrescriptionsPage() {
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
      <CustomerPrescriptionsContent />
    </RouteGuard>
  );
}
